"use client";
import { useCallback, useEffect, useState, useRef } from "react";
import dynamic from "next/dynamic";
import type { WebContainer } from "@webcontainer/api";
import type { TemplateFolder } from "@/modules/playground/lib/path-to-json";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { TerminalRef } from "./terminal";
import { startPreviewSetup } from "../lib/preview-setup";

const TerminalComponent = dynamic(() => import("./terminal"), { ssr: false, loading: () => <p className="p-3 text-sm">Loading terminal...</p> });

interface Props {
  templateData: TemplateFolder;
  serverUrl: string | null;
  isLoading: boolean;
  error: string | null;
  instance: WebContainer | null;
  writeFileSync: (path: string, content: string) => Promise<void>;
  mountProject: (tree: TemplateFolder) => Promise<void>;
  restart: () => void;
  pause: () => void;
  enabled: boolean;
}

export default function WebContainerPreview({ templateData, instance, isLoading, error, mountProject, restart, pause, enabled }: Props) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [step, setStep] = useState(0);
  const [setupError, setSetupError] = useState<string | null>(null);
  const terminal = useRef<TerminalRef>(null);
  const pendingOutput = useRef("");
  const bindTerminal = useCallback((value: TerminalRef | null) => {
    terminal.current = value;
    if (value && pendingOutput.current) { value.writeToTerminal(pendingOutput.current); pendingOutput.current = ""; }
  }, []);
  const latestTree = useRef(templateData);
  latestTree.current = templateData;
  useEffect(() => {
    setPreviewUrl(""); setSetupError(null); setStep(0); pendingOutput.current = "";
    if (!instance) return;
    const setup = startPreviewSetup({ instance, mount: () => mountProject(latestTree.current),
      onStep: setStep, onReady: setPreviewUrl,
      onOutput: (text) => {
        if (terminal.current) terminal.current.writeToTerminal(text);
        else pendingOutput.current = (pendingOutput.current + text).slice(-65_536);
      }, onError: setSetupError });
    return () => setup.dispose();
  }, [instance, mountProject]);

  return <div className="flex h-full w-full flex-col">
    <div className="flex items-center justify-between border-b px-3 py-2 text-sm">
      <span>Preview</span><div className="flex gap-2">
        {enabled && <Button size="sm" variant="outline" onClick={pause}>Pause preview</Button>}
        <Button size="sm" variant="outline" onClick={restart}>{enabled ? "Restart preview" : "Start preview"}</Button>
      </div>
    </div>
    {!enabled ? <p className="flex-1 p-4 text-sm">Preview is paused. You can continue editing and saving.</p> : error || setupError ? <div role="alert" className="p-4 text-sm text-destructive">{error || setupError} Your project files are still in the editor.</div> :
      previewUrl ? <iframe src={previewUrl} className="min-h-0 w-full flex-1 border-none" title="WebContainer Preview" /> :
        <div role="status" className="flex min-h-24 flex-1 flex-col justify-center gap-3 p-6">
          <Progress value={step * 100 / 3} />
          <p>{isLoading ? "Initializing preview..." : ["Preparing preview...", "Mounting project files...", "Installing dependencies...", "Starting development server..."][step]}</p>
        </div>}
    {enabled && <div className="h-64 shrink-0 border-t">
      <TerminalComponent ref={bindTerminal} webContainerInstance={instance ?? undefined} theme="dark" className="h-full" />
    </div>}
  </div>;
}
