import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { currentUser } from "@/modules/auth/actions";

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
  const user = await currentUser();
  if (!user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!process.env.CEREBRAS_API_KEY) {
    return NextResponse.json(
      { error: "CEREBRAS_API_KEY is not configured on the server." },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const projectId = typeof body?.projectId === "string" ? body.projectId : "";
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const files = Array.isArray(body?.files) ? body.files : [];

  if (!projectId || !prompt || prompt.length > MAX_PROMPT_LENGTH) {
    return NextResponse.json({ error: "Invalid project or prompt." }, { status: 400 });
  }

  const playground = await db.playground.findFirst({
    where: { id: projectId, userId: user.id },
    select: { template: true },
  });

  if (!playground) {
    return NextResponse.json({ error: "Playground not found." }, { status: 404 });
  }

  const normalizedFiles = normalizeFiles(files);
  if (!normalizedFiles) {
    return NextResponse.json({ error: "Invalid project files." }, { status: 400 });
  }

  const allowedPaths = new Set(normalizedFiles.map((file) => file.path));
  const cerebrasResponse = await fetch("https://api.cerebras.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CEREBRAS_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.CEREBRAS_MODEL || "llama3.1-70b",
      temperature: 0.2,
      max_completion_tokens: 12_000,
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

  const cerebrasBody = await cerebrasResponse.json().catch(() => null);
  if (!cerebrasResponse.ok) {
    const message =
      typeof cerebrasBody?.error?.message === "string"
        ? cerebrasBody.error.message
        : "Cerebras could not generate changes.";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  const content = cerebrasBody?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    return NextResponse.json({ error: "Cerebras returned an empty response." }, { status: 502 });
  }

  const generated = parseGeneratedResponse(content, allowedPaths);
  if (!generated) {
    return NextResponse.json({ error: "Cerebras returned invalid file changes." }, { status: 502 });
  }

  return NextResponse.json(generated);
}

function normalizeFiles(files: unknown[]): ProjectFile[] | null {
  if (files.length === 0 || files.length > MAX_FILES) return null;

  let totalLength = 0;
  const normalized: ProjectFile[] = [];

  for (const file of files) {
    if (!file || typeof file !== "object") return null;
    const path = "path" in file && typeof file.path === "string" ? file.path : "";
    const content = "content" in file && typeof file.content === "string" ? file.content : "";

    if (!isSafePath(path) || content.length > MAX_FILE_CONTENT_LENGTH) return null;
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
    if (typeof parsed?.summary !== "string" || !Array.isArray(parsed?.changes)) return null;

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
    return { summary: parsed.summary, changes };
  } catch {
    return null;
  }
}

function isSafePath(path: string) {
  return (
    path.length > 0 &&
    path.length <= 240 &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.split("/").includes("..")
  );
}
