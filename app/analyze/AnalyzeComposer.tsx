"use client";

import Link from "next/link";
import { ArrowRight, CircleAlert, CloudUpload, FileArchive, Github, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { JobStatus } from "@/lib/model";
import { parseRepositoryInput } from "@/lib/repository";
import { refreshWorkspace, reviewService, reviewState } from "@/lib/store";
import { activeJob } from "@/lib/workspace";
import styles from "./composer.module.css";

const zipLimit = 16 * 1024 * 1024;
const jobMessages: Partial<Record<JobStatus, string>> = {
  queued: "Inspection queued…",
  fetching: "Reading the repository…",
  parsing: "Analyzing source files…",
  evaluating: "Checking project policy…",
  generating: "Preparing your report…",
};

async function analyzeArchive(file: File, signal: AbortSignal) {
  const body = new FormData();
  body.set("file", file);
  const response = await fetch("/api/inspections/zip", { method: "POST", body, signal });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.reportId !== "string" || !result.reportId) {
    throw new Error(typeof result?.error === "string" ? result.error : "The ZIP could not be analyzed. Try again.");
  }
  return result.reportId as string;
}

export function AnalyzeComposer({ onComplete }: { onComplete: (id: string) => void }) {
  const urlInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachmentButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const jobKey = useRef("");
  const dragDepth = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [invalidArchive, setInvalidArchive] = useState(false);
  const [error, setError] = useState("");
  const [invalidSource, setInvalidSource] = useState(false);
  const [progress, setProgress] = useState("");
  const [jobId, setJobId] = useState("");
  const [dragging, setDragging] = useState(false);
  const busy = Boolean(progress);

  useEffect(() => () => request.current?.abort(), []);

  function clearFeedback() {
    setError("");
    setInvalidSource(false);
    setInvalidArchive(false);
    setJobId("");
  }

  function attach(archive: File | null, count: number) {
    if (busy || request.current) return;
    clearFeedback();
    jobKey.current = "";
    if (urlInput.current) urlInput.current.value = "";
    if (!archive || count !== 1 || !/\.zip$/i.test(archive.name) || !archive.size || archive.size > zipLimit) {
      setFile(null);
      setInvalidArchive(true);
      setError("Choose one non-empty ZIP file up to 16 MB or enter a repository URL.");
      return;
    }
    setFile(archive);
  }

  async function submit(fields: FormData) {
    if (busy || request.current || invalidArchive) return;
    setError("");
    setInvalidSource(false);
    const archive = file;
    let source = "";
    if (!archive) {
      const field = fields.get("repository");
      const value = typeof field === "string" ? field.trim() : "";
      try {
        const parsed = parseRepositoryInput(value, "");
        source = `https://github.com/${parsed.owner}/${parsed.repository}`;
      } catch (cause) {
        setError(value && cause instanceof Error ? cause.message : "Enter a public GitHub repository URL or attach a ZIP file.");
        setInvalidSource(true);
        urlInput.current?.focus();
        return;
      }
    }
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;

    try {
      setProgress("Connecting to your workspace…");
      await refreshWorkspace();
      signal.throwIfAborted();
      const workspace = reviewState.getSnapshot();
      if (workspace.status !== "ready") throw new Error(workspace.error || "Could not open the workspace. Try again.");

      let reportId: string;
      if (archive) {
        setProgress("Analyzing the ZIP archive…");
        reportId = await analyzeArchive(archive, signal);
      } else {
        setProgress("Starting inspection…");
        jobKey.current ||= crypto.randomUUID();
        let job = await reviewService.queueInspection({ repository: source, ref: "", scope: "" }, jobKey.current);
        signal.throwIfAborted();
        setJobId(job.id);
        while (activeJob(job.status)) {
          setProgress(jobMessages[job.status] ?? "Analyzing the repository…");
          await new Promise(resolve => setTimeout(resolve, 750));
          signal.throwIfAborted();
          job = await reviewService.getJob(job.id);
          signal.throwIfAborted();
        }
        if (job.status !== "completed" || !job.reportId) {
          jobKey.current = "";
          throw new Error(job.error || "The inspection ended before a report was saved.");
        }
        reportId = job.reportId;
      }
      signal.throwIfAborted();
      jobKey.current = "";
      onComplete(reportId);
    } catch (cause) {
      if (signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "The inspection could not finish. Try again.");
    } finally {
      request.current = null;
      setProgress("");
    }
  }

  return (
    <form className={styles.composer} noValidate aria-labelledby="analyze-title"
      action={submit} onReset={event => event.preventDefault()}
      onDragEnter={event => {
        if (busy || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy ? "none" : "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        attach(event.dataTransfer.files.item(0), event.dataTransfer.files.length);
      }}>
      <div className={styles.entry}>
        <label className={styles.sourceField} hidden={Boolean(file)}>
          Public GitHub repository URL
          <span className={styles.url}>
            <Github size={19} aria-hidden="true" />
            <input ref={urlInput} type="url" name="repository"
              placeholder="https://github.com/owner/repo"
              disabled={busy || Boolean(file)} maxLength={512}
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-invalid={invalidSource || undefined} aria-describedby={invalidSource ? "source-error" : undefined}
              onChange={() => {
                clearFeedback();
                jobKey.current = "";
              }} />
          </span>
        </label>
        <div className={styles.attachment} data-attached={Boolean(file)}>
          <button type="button" className={styles.attach} ref={attachmentButton} disabled={busy}
            aria-labelledby="archive-action" aria-describedby={invalidArchive ? "archive-details source-error" : "archive-details"}
            onClick={() => fileInput.current?.click()}>
            {file ? <FileArchive size={22} aria-hidden="true" /> : <CloudUpload size={23} aria-hidden="true" />}
            <span id="archive-details" className={styles.fileDetails}>
              <strong title={file?.name}>{file ? file.name : "Or drop a ZIP file here"}</strong>
              <small>{file ? `${Math.max(1, Math.ceil(file.size / 1024)).toLocaleString("en")} KB` : "Up to 16 MB"}</small>
            </span>
            <span id="archive-action" className={styles.browse}>{file ? "Replace ZIP" : "Attach ZIP"}</span>
          </button>
          {file && <button type="button" className={styles.remove} aria-label="Remove ZIP" disabled={busy} onClick={() => {
            setFile(null);
            clearFeedback();
            attachmentButton.current?.focus();
          }}><X size={16} aria-hidden="true" /></button>}
        </div>
        <input type="file" ref={fileInput} name="file" accept=".zip,application/zip" hidden disabled={busy} onChange={event => {
          const files = event.currentTarget.files;
          attach(files?.item(0) ?? null, files?.length ?? 0);
          event.currentTarget.value = "";
        }} />
      </div>
      <div className={styles.actions}>
        <p id="inspection-disclosure"><ShieldCheck size={16} aria-hidden="true" /><span>
          Our server reads your {file ? "ZIP" : "source"} without running it. Your workspace keeps the report until expiry or deletion.{" "}
          <Link href="/privacy">Data retention</Link> · <Link href="/app/inspect?mode=cli">Scan locally</Link>
        </span></p>
        <button type="submit" className={styles.send} disabled={busy || invalidArchive} aria-busy={busy} aria-describedby="inspection-disclosure">
          {busy ? "Analyzing" : "Analyze"}
          {busy ? <LoaderCircle size={17} className={styles.spinner} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
        </button>
      </div>
      {busy && <p className={styles.feedback} role="status">{progress}</p>}
      {error && <p className={styles.feedback} role="alert" id="source-error">
        <CircleAlert size={17} aria-hidden="true" />
        <span>{error}{jobId && <> <Link href={"/app/inspect?job=" + encodeURIComponent(jobId)}>View inspection</Link></>}</span>
      </p>}
      {dragging && <div className={styles.dropOverlay} aria-hidden="true"><CloudUpload size={25} />Drop your ZIP archive</div>}
    </form>
  );
}
