"use client";

import { useState } from "react";
import { Bot, Check, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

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
  files: AIProjectFile[];
  onApply: (changes: AIFileChange[]) => Promise<void>;
}

export default function AIBuilderPanel({
  projectId,
  files,
  onApply,
}: AIBuilderPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [summary, setSummary] = useState("");
  const [changes, setChanges] = useState<AIFileChange[]>([]);
  const [error, setError] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const generate = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    setError("");
    setChanges([]);

    try {
      const response = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, prompt, files }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to generate changes.");

      setSummary(data.summary);
      setChanges(data.changes);
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : "Unable to generate changes.");
    } finally {
      setIsGenerating(false);
    }
  };

  const apply = async () => {
    setIsApplying(true);
    setError("");
    try {
      await onApply(changes);
      setChanges([]);
      setSummary("");
      setPrompt("");
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "Unable to apply changes.");
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l bg-background">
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
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="Build a modern portfolio with a dark hero, project cards, and a contact section..."
          className="min-h-36 resize-none"
          maxLength={4_000}
        />
        <Button onClick={generate} disabled={isGenerating || !prompt.trim()}>
          {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {isGenerating ? "Generating..." : "Generate design"}
        </Button>

        {error && <p className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}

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
