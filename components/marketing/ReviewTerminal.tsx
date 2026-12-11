"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUpRight, CornerDownLeft, Eraser } from "lucide-react";
import { marketV11 } from "@/lib/fixtures";
import type { Finding, Report } from "@/lib/model";
import { TerminalOutput } from "./TerminalOutput";
import { commandGuide, defaultFinding, evaluateCommand, samples, type TerminalResult } from "./terminal-commands";

const shortcuts = ["inspect", "trace", "compare", "help"];
const initialCommand = "inspect market-reader";
const historyLimit = 24;

type Entry = { id: number; command: string; result: TerminalResult };
type Selection = { report: Report; finding?: Finding };

function complete(input: string, report: Report) {
  const parts = input.trimStart().split(/\s+/);
  const prefix = parts.pop()?.toLowerCase() ?? "";
  const [command] = parts.map(part => part.toLowerCase());
  let candidates: readonly string[] = [];
  if (parts.length === 0) candidates = commandGuide.map(entry => entry.name);
  if (parts.length === 1 && command === "inspect") candidates = samples.map(sample => sample.projectId);
  if (parts.length === 1 && command === "evidence") candidates = report.findings.map(finding => finding.id);
  if (parts.length === 1 && command === "trace") candidates = report.findings.flatMap(finding => finding.credential ?? []);
  if (parts.length <= 2 && command === "compare") candidates = ["v1.0", "v1.1"];
  const matches = [...new Set(candidates)].filter(candidate => candidate.toLowerCase().startsWith(prefix));
  if (matches.length !== 1 || matches[0].toLowerCase() === prefix) return null;
  return [...parts, matches[0]].join(" ") + " ";
}

export function ReviewTerminal() {
  const [selection, setSelection] = useState<Selection>({ report: marketV11, finding: defaultFinding(marketV11) });
  const [entries, setEntries] = useState<Entry[]>([{ id: 0, command: initialCommand, result: { kind: "inspect", report: marketV11 } }]);
  const [input, setInput] = useState("");
  const output = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const history = useRef([initialCommand]);
  const historyIndex = useRef<number | null>(null);
  const draft = useRef("");

  useEffect(() => {
    const log = output.current;
    const first = log?.firstElementChild;
    const latest = log?.lastElementChild;
    if (log && first instanceof HTMLElement && latest instanceof HTMLElement) log.scrollTop = latest.offsetTop - first.offsetTop;
  }, [entries]);

  function run(value: string, context = selection) {
    const command = value.trim();
    if (!command) return;
    const result = evaluateCommand(command, context.report, context.finding);
    history.current = [...history.current.slice(1 - historyLimit), command];
    historyIndex.current = null;
    draft.current = "";
    setInput("");

    if (result.kind === "clear") {
      setEntries([]);
      return;
    }
    if (result.kind === "inspect") setSelection({ report: result.report, finding: defaultFinding(result.report) });
    if (result.kind === "compare") setSelection({ report: result.after, finding: defaultFinding(result.after) });
    if (result.kind === "evidence") setSelection({ report: result.report, finding: result.finding });
    if (result.kind === "trace" && result.findings.length && !result.findings.some(finding => finding.id === context.finding?.id)) {
      setSelection({ report: result.report, finding: result.findings[0] });
    }

    const entry = { id: nextId.current++, command, result };
    setEntries(previous => [...previous.slice(1 - historyLimit), entry]);
  }

  function showSource(report: Report, finding: Finding) {
    run(`evidence ${finding.id}`, { report, finding });
    output.current?.focus({ preventScroll: true });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run(input);
  }

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Tab" && !event.shiftKey) {
      const completion = complete(input, selection.report);
      if (completion) {
        event.preventDefault();
        setInput(completion);
      }
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const commands = history.current;
      if (historyIndex.current === null) draft.current = input;
      const previous = historyIndex.current ?? commands.length;
      const index = Math.max(0, Math.min(commands.length, previous + (event.key === "ArrowUp" ? -1 : 1)));
      historyIndex.current = index === commands.length ? null : index;
      setInput(commands[index] ?? draft.current);
    }
  }

  return (
    <div className="terminal-session">
      <div className="terminal-tools">
        <div className="terminal-shortcuts" role="group" aria-label="Command shortcuts">
          {shortcuts.map(command => (
            <button type="button" key={command} onClick={() => run(command)}><span className="terminal-sr">Run </span>{command}</button>
          ))}
        </div>
        <div className="terminal-tools-end">
          <label className="terminal-sample-picker">
            <span className="terminal-sr">Sample skill</span>
            <select value={selection.report.projectId} onChange={event => run(`inspect ${event.target.value}`)}>
              {samples.map(sample => <option key={sample.id} value={sample.projectId}>{sample.name}</option>)}
            </select>
          </label>
          <button className="terminal-clear" type="button" onClick={() => run("clear")} aria-label="Clear output" title="Clear output">
            <Eraser size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div ref={output} className="terminal-log" role="log" aria-label="Command output" aria-relevant="additions" tabIndex={0}>
        {entries.length ? entries.map(entry => (
          <div className="terminal-entry" key={entry.id}>
            <p className="terminal-command"><span aria-hidden="true">$</span> <code>{entry.command}</code></p>
            <TerminalOutput result={entry.result} selection={selection} select={showSource} run={run} />
          </div>
        )) : <div className="terminal-entry"><p className="terminal-output-note">Type <code>help</code> to list commands.</p></div>}
      </div>
      <form className="terminal-form" onSubmit={submit}>
        <span aria-hidden="true">$</span>
        <label className="terminal-sr" htmlFor="review-command">Terminal command</label>
        <input
          id="review-command" value={input} onChange={event => setInput(event.target.value)}
          onKeyDown={onInputKey} placeholder="Type a command…" maxLength={160}
          autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="go"
        />
        <button type="submit" aria-label="Run command">Run <CornerDownLeft size={15} aria-hidden="true" /></button>
      </form>
      <div className="terminal-bottom">
        <p><kbd>↑ / ↓</kbd> history <kbd>Tab</kbd> complete</p>
        <Link href={`/app/reports/${selection.report.id}`}>Open report <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </div>
    </div>
  );
}
