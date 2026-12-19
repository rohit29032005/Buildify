import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUser } from "@/modules/auth/actions";
import { isSafeRelativePath } from "@/modules/playground/lib/project-tree";
import { JsonReadError, readJsonBounded } from "@/lib/read-json";
import { withDeadline } from "@/lib/deadline";
import { admitAiGeneration, completeAiGeneration, releaseAiGeneration } from "@/lib/ai-budget";
import { configuredLimit, enforceUserRate, UsageLimitError } from "@/lib/usage-limits";
import { recordEvent } from "@/lib/telemetry";

const MAX_PROMPT_LENGTH = 4_000;
const MAX_FILES = 60;
const MAX_FILE_CONTENT_LENGTH = 80_000;
const MAX_TOTAL_CONTENT_LENGTH = 180_000;

interface ProjectFile {
  path: string;
  content: string;
}

interface GeneratedChange {
  path: string;
  content: string;
}

export async function POST(request: Request) {
  const started = Date.now();
  const response = await generate(request);
  if (response.status >= 500 || response.status === 429) recordEvent(response.status === 429 ? "ai_limited" : "ai_failed", { component: "ai", durationMs: Date.now() - started });
  return response;
}

async function generate(request: Request) {
  const user = await currentUser();
  if (!user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  const model = process.env.NVIDIA_MODEL?.trim();
  // Keep credentials scoped to their provider and require an explicit model.
  if (!apiKey?.startsWith("nvapi-") || /\s/.test(apiKey) || !model || model.length > 200 || !/^[a-z0-9_-]+\/[a-z0-9_.:-]+$/i.test(model) || (process.env.AI_GENERATION_ENABLED && process.env.AI_GENERATION_ENABLED !== "true")) {
    return NextResponse.json(
      { error: "AI generation is temporarily unavailable." },
      { status: 503 }
    );
  }
  try { await enforceUserRate(user.id, "ai-attempt", 30); }
  catch (error) { return usageFailure(error); }

  let body: Record<string, unknown> | null;
  try {
    const parsed = await readJsonBounded(request, 600_000);
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch (error) {
    return NextResponse.json({ error: "Invalid or incomplete request body." }, { status: error instanceof JsonReadError && error.kind === "too-large" ? 413 : error instanceof JsonReadError && error.kind === "timeout" ? 408 : 400 });
  }
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const files = Array.isArray(body?.files) ? body.files : [];
  const generationId = body?.generationId;

  if (body?.sharingConsent !== "nvidia-v1") {
    return NextResponse.json({ error: "Please reload the editor and confirm sharing with NVIDIA before generating." }, { status: 409 });
  }

  if (!projectId || projectId.length > 128 || !prompt || prompt.length > MAX_PROMPT_LENGTH || (generationId !== undefined && (typeof generationId !== "string" || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(generationId)))) {
    return NextResponse.json({ error: "Invalid project or prompt." }, { status: 400 });
  }

  const normalizedFiles = normalizeFiles(files);
  if (!normalizedFiles) return NextResponse.json({ error: "Invalid project files." }, { status: 400 });
  let playground;
  try {
    playground = await withDeadline(db.playground.findFirst({ where: { id: projectId, userId: user.id }, select: { template: true } }), 10_000);
  } catch {
    return NextResponse.json({ error: "Projects are temporarily unavailable. Please try again." }, { status: 503, headers: { "Retry-After": "5" } });
  }

  if (!playground) {
    return NextResponse.json({ error: "Playground not found." }, { status: 404 });
  }

  const allowedPaths = new Set(normalizedFiles.map((file) => file.path));
  if (request.signal.aborted) return NextResponse.json({ error: "AI generation was cancelled. Your files have not changed." }, { status: 504 });
  let admission: Awaited<ReturnType<typeof admitAiGeneration>>;
  let maxCompletionTokens: number;
  try {
    maxCompletionTokens = configuredLimit("AI_MAX_COMPLETION_TOKENS", 12_000, 12_000);
    admission = await admitAiGeneration(user.id, projectId, "nvidia:" + model, prompt, normalizedFiles, generationId as string | undefined);
  }
  catch (error) { return usageFailure(error); }
  if ("cached" in admission) {
    const cached = parseGeneratedResponse(JSON.stringify(admission.cached), allowedPaths);
    return cached ? NextResponse.json(cached, { headers: { "Cache-Control": "private, no-store" } }) : NextResponse.json({ error: "The previous result could not be recovered. Please start a new generation." }, { status: 503 });
  }
  try {
  const timeout = AbortSignal.timeout(45_000);
  const signal = AbortSignal.any([request.signal, timeout]);
  let providerResponse: Response;
  let providerBody: { error?: unknown; choices?: { finish_reason?: string | null; message?: { content?: unknown } }[] } | null;
  try {
    providerResponse = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    signal,
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.2,
      max_tokens: maxCompletionTokens,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "playground_file_changes",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              summary: { type: "string" },
              changes: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    path: { type: "string" },
                    content: { type: "string" },
                  },
                  required: ["path", "content"],
                },
              },
            },
            required: ["summary", "changes"],
          },
        },
      },
      messages: [
        {
          role: "system",
          content:
            "You are an expert frontend engineer editing a browser playground. Return complete replacement contents for existing files only. Do not use markdown. Do not create new files, delete files, change package.json, or include shell commands. Prefer editing src/App.jsx and src/style.css for React UI requests. Keep the result runnable.",
        },
        {
          role: "user",
          content: JSON.stringify({
            request: prompt,
            template: playground.template,
            files: normalizedFiles,
          }),
        },
      ],
    }),
    });
    // Do not return raw provider errors: they may contain request details.
    if (!providerResponse.ok) {
      void providerResponse.body?.cancel().catch(() => {});
      return NextResponse.json({ error: "AI generation is temporarily unavailable. Please try again." }, { status: providerResponse.status === 429 ? 503 : 502, headers: { "Retry-After": "5" } });
    }
    providerBody = await readJsonBounded(providerResponse, 800_000) as typeof providerBody;
  } catch {
    return NextResponse.json({ error: signal.aborted ? "AI generation was cancelled or timed out. Your files have not changed." : "AI generation could not be completed. Please try again." }, { status: signal.aborted ? 504 : 502 });
  }

  const choice = providerBody?.choices?.[0];
  if (providerBody?.error != null || ["length", "content_filter", "error"].includes(choice?.finish_reason ?? "")) {
    return NextResponse.json({ error: "AI generation did not complete. Your files have not changed." }, { status: 502 });
  }
  const content = choice?.message?.content;
  if (typeof content !== "string") {
    return NextResponse.json({ error: "AI generation returned an empty response." }, { status: 502 });
  }

  const generated = parseGeneratedResponse(content, allowedPaths);
  if (!generated) {
    return NextResponse.json({ error: "AI generation returned invalid file changes." }, { status: 502 });
  }

  await withDeadline(completeAiGeneration(admission.ticket, generated), 3000).catch(() => {});
  return NextResponse.json(generated, { headers: { "Cache-Control": "private, no-store" } });
  } finally {
    await withDeadline(releaseAiGeneration(admission.ticket), 3000).catch(() => {});
  }
}

function usageFailure(error: unknown) {
  if (error instanceof UsageLimitError) return NextResponse.json({ error: error.message }, { status: 429, headers: { "Retry-After": String(error.retryAfter), "Cache-Control": "private, no-store" } });
  return NextResponse.json({ error: "AI usage controls are temporarily unavailable. Please try again later." }, { status: 503, headers: { "Retry-After": "5" } });
}

function normalizeFiles(files: unknown[]): ProjectFile[] | null {
  if (files.length === 0 || files.length > MAX_FILES) return null;

  let totalLength = 0;
  const normalized: ProjectFile[] = [];
  const paths = new Set<string>();

  for (const file of files) {
    if (!file || typeof file !== "object") return null;
    const path = "path" in file && typeof file.path === "string" ? file.path : "";
    const content = "content" in file && typeof file.content === "string" ? file.content : "";

    if (!("content" in file) || typeof file.content !== "string" || !isSafePath(path) || content.length > MAX_FILE_CONTENT_LENGTH || paths.has(path)) return null;
    paths.add(path);
    totalLength += content.length;
    if (totalLength > MAX_TOTAL_CONTENT_LENGTH) return null;
    normalized.push({ path, content });
  }

  return normalized;
}

function parseGeneratedResponse(
  content: string,
  allowedPaths: Set<string>
): { summary: string; changes: GeneratedChange[] } | null {
  try {
    const parsed = JSON.parse(content);
    if (typeof parsed?.summary !== "string" || parsed.summary.length > 2000 || !Array.isArray(parsed?.changes) || parsed.changes.length > MAX_FILES) return null;

    const changes = parsed.changes.filter(
      (change: unknown): change is GeneratedChange =>
        !!change &&
        typeof change === "object" &&
        "path" in change &&
        typeof change.path === "string" &&
        isSafePath(change.path) &&
        change.path !== "package.json" &&
        allowedPaths.has(change.path) &&
        "content" in change &&
        typeof change.content === "string" &&
        change.content.length <= MAX_FILE_CONTENT_LENGTH
    );

    if (changes.length === 0 || changes.length !== parsed.changes.length) return null;
    if (new Set(changes.map((change: GeneratedChange) => change.path)).size !== changes.length || changes.reduce((total: number, change: GeneratedChange) => total + change.content.length, 0) > MAX_TOTAL_CONTENT_LENGTH) return null;
    return { summary: parsed.summary, changes };
  } catch {
    return null;
  }
}

function isSafePath(path: string) {
  return path.length <= 240 && isSafeRelativePath(path);
}
