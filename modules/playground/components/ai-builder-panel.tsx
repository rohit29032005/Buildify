"use client";

import { useState, useEffect, useRef, useCallback, memo } from "react";
import { Bot, Check, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";

export interface AIProjectFile {
  path: string;
  content: string;
}

export interface AIFileChange {
  path: string;
  content: string;
}

interface AIBuilderPanelProps {
  projectId: string;
  files?: AIProjectFile[];
  getFiles?: () => AIProjectFile[];
  onApply: (changes: AIFileChange[], baseFiles: AIProjectFile[]) => Promise<void>;
}

function AIBuilderPanel({
  projectId,
  files = [],
  getFiles,
  onApply,
}: AIBuilderPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [summary, setSummary] = useState("");
  const [changes, setChanges] = useState<AIFileChange[]>([]);
  const [baseFiles, setBaseFiles] = useState<AIProjectFile[]>([]);
  const [error, setError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [sharingAccepted, setSharingAccepted] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const pendingGeneration = useRef<{ signature: string; id: string } | null>(null);
  const cancelPending = useCallback(() => { generation.current++; activeRequest.current?.abort(); }, []);
  useEffect(() => cancelPending, [cancelPending]);

  const generate = async () => {
    if (!sharingAccepted) { setError("Acknowledge AI data sharing before generating."); return; }
    if (!prompt.trim()) return;
    const run = ++generation.current;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setIsGenerating(true);
    setError("");
    setChanges([]);
    const snapshot = structuredClone(getFiles ? getFiles() : files);
    if (!snapshot.length) {
      setError("No eligible text files fit in the AI context. Select a smaller source file or continue editing without AI.");
      setIsGenerating(false); activeRequest.current = null; return;
    }
    const signature = JSON.stringify({ projectId, prompt, files: snapshot });
    if (pendingGeneration.current?.signature !== signature) pendingGeneration.current = { signature, id: crypto.randomUUID() };

    try {
      const response = await fetch("/api/ai/generate", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, prompt, files: snapshot, generationId: pendingGeneration.current.id, sharingConsent: "nvidia-v1" }),
      });
      const data = await response.json();
      if (generation.current !== run) return;
      if (!response.ok) throw new Error(data.error || "Unable to generate changes.");

      setSummary(data.summary);
      setBaseFiles(snapshot);
      setChanges(data.changes);
      pendingGeneration.current = null;
    } catch (generateError) {
      if (generation.current !== run) return;
      setError(generateError instanceof Error ? generateError.message : "Unable to generate changes.");
    } finally {
      if (generation.current === run) { setIsGenerating(false); activeRequest.current = null; }
    }
  };

  const apply = async () => {
    const run = generation.current;
    setIsApplying(true);
    setError("");
    try {
      await onApply(changes, baseFiles);
      if (generation.current !== run) return;
      setChanges([]);
      setSummary("");
      setPrompt("");
    } catch (applyError) {
      if (generation.current !== run) return;
      setError(applyError instanceof Error ? applyError.message : "Unable to apply changes.");
    } finally {
      if (generation.current === run) setIsApplying(false);
    }
  };

  return (
    <aside aria-label="AI builder" className="flex h-full min-h-0 w-full shrink-0 flex-col border-l bg-background xl:w-80">
      <div className="border-b p-4">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5" />
          <h2 className="font-semibold">AI Builder</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Describe the website you want. Review the proposed files before applying them.
        </p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <Textarea
          aria-label="Describe the AI change"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Build a modern portfolio with a dark hero, project cards, and a contact section..."
          className="min-h-36 resize-none"
          maxLength={4_000}
        />
        <p className="text-xs text-muted-foreground">AI uses a bounded selection of text files, prioritizing the active file when it fits.</p>
        <label className="flex items-start gap-2 text-xs leading-relaxed"><input type="checkbox" className="mt-1" checked={sharingAccepted} onChange={(event) => setSharingAccepted(event.target.checked)} disabled={isGenerating || isApplying} />
          <span>I understand my prompt and selected code will be sent to NVIDIA. Avoid secrets and sensitive personal data. <Link href="/privacy#ai" className="underline">AI data handling</Link></span>
        </label>
        <Button onClick={generate} disabled={isGenerating || isApplying || !prompt.trim() || !sharingAccepted}>
          {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {isGenerating ? "Generating..." : "Generate design"}
        </Button>
        {isGenerating && <Button variant="outline" onClick={() => activeRequest.current?.abort()}>Cancel generation</Button>}

        {isGenerating && <p role="status" className="text-xs">Generating proposed changes...</p>}
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}

        {changes.length > 0 && (
          <div className="space-y-3 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Proposed changes</p>
              <p className="mt-1 text-xs text-muted-foreground">{summary}</p>
            </div>
            <div className="space-y-2">
              {changes.map((change) => (
                <div key={change.path} className="flex items-center gap-2 rounded bg-muted px-2 py-1.5 text-xs">
                  <Check className="h-3 w-3 text-green-600" />
                  <span className="truncate">{change.path}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={apply} disabled={isApplying}>
                {isApplying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                Apply
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  setChanges([]);
                  setSummary("");
                }}
                aria-label="Discard changes"
                disabled={isApplying}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

export default memo(AIBuilderPanel);
