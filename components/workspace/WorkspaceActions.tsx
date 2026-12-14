"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import {
  ArrowRight, Bell, BellOff, Check, CornerDownLeft, FileArchive, FileJson2, FileText, FolderClosed,
  HardDrive, ScanLine, Search, SquareTerminal, X, type LucideIcon,
} from "lucide-react";
import type { InventoryState } from "@/lib/installed/inventory";
import { alertHref } from "@/lib/monitoring";
import { markAlertRead, useMonitoringSnapshot } from "@/lib/use-monitoring";
import { useWorkspace } from "@/lib/use-review";
import { isDemoReport } from "@/lib/workspace";
import { projectHref, reportHref, versionLabel } from "./WorkspaceUI";
import styles from "./WorkspaceActions.module.css";

type Destination = { label: string; icon: LucideIcon; href: string };
type Command = Destination & { kind: string; detail?: string };

const actions: Command[] = [
  { label: "New inspection", detail: "GitHub repository", icon: ScanLine, href: "/app/inspect", kind: "Action" },
  { label: "Analyze a ZIP", icon: FileArchive, href: "/analyze", kind: "Action" },
  { label: "Import a report", icon: FileJson2, href: "/app/inspect?mode=local", kind: "Action" },
  { label: "Inspect with the local CLI", icon: SquareTerminal, href: "/app/inspect?mode=cli", kind: "Action" },
];

function useInstalledCommands(ready: boolean) {
  const [skills, setSkills] = useState<Command[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Load device observations only while the search dialog is in use.
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    fetch("/api/installed", { cache: "no-store", signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<InventoryState>;
      })
      .then(({ observations }) => {
        const results = observations.flatMap(({ deviceId, inventory }) =>
          inventory.skills.map(skill => ({
            label: skill.name, kind: "Installed", icon: HardDrive,
            detail: deviceId === "import" ? "File import" : "Device " + deviceId.slice(-8),
            href: "/app/installed?" + new URLSearchParams({ device: deviceId, skill: skill.id, observed: skill.observedAt }),
          })));
        setSkills(results);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [ready]);
  return { skills, failed };
}

function SearchResults({ navigation, close }: { navigation: Destination[]; close: () => void }) {
  const router = useRouter();
  const { workspace, status } = useWorkspace();
  const { skills, failed } = useInstalledCommands(status === "ready");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const search = query.trim().toLowerCase();
  const matches = (...fields: (string | undefined)[]) => fields.some(value => value?.toLowerCase().includes(search));
  const { reports, projects } = useMemo(() => {
    const reports = workspace.reports.filter(report => !isDemoReport(report));
    const demoProjects = new Set(workspace.reports.filter(isDemoReport).map(report => report.projectId));
    for (const report of reports) demoProjects.delete(report.projectId);
    return { reports, projects: workspace.projects.filter(item => !item.archived && !demoProjects.has(item.id)) };
  }, [workspace]);
  const commands: Command[] = [
    ...actions.filter(item => matches(item.label, item.detail)),
    ...reports.filter(item => matches(item.name, item.source, item.version, item.id, item.scope, item.revision))
      .slice(0, search ? 6 : 3).map(item => ({
        label: item.name, href: reportHref(item), icon: FileText, kind: "Report",
        detail: [item.scope, versionLabel(item.version)].filter(Boolean).join(" · "),
      })),
    ...(skills ?? []).filter(item => matches(item.label, item.detail)).slice(0, search ? 6 : 3),
    ...projects.filter(item => matches(item.name, item.repository))
      .slice(0, search ? 5 : 2).map(item => ({
        label: item.name, href: projectHref(item.id), icon: FolderClosed, kind: "Project",
      })),
    ...navigation.filter(item => matches(item.label) && item.href !== "/app/inspect")
      .map(item => ({ ...item, kind: "Page" })),
  ];
  if (search) commands.push({
    href: "/app/reports?" + new URLSearchParams({ q: query.trim() }), icon: Search, kind: "Search",
    label: "Search all reports for “" + query.trim() + "”",
  });
  const index = Math.max(0, commands.findIndex(item => item.href === selected));
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, search]);

  function open(command: Command) {
    close();
    router.push(command.href);
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      open(commands[index]);
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setSelected(commands[(index + direction + commands.length) % commands.length].href);
    }
  }

  return <div className={styles.search}>
    <div className={styles.field}>
      <Search size={20} aria-hidden="true" />
      <input autoFocus autoComplete="off" spellCheck={false} role="combobox" aria-label="Search workspace"
        aria-controls="workspace-commands" aria-expanded="true" aria-autocomplete="list"
        aria-activedescendant={"command-" + index} placeholder="Find skills, reports, or actions…"
        value={query} onKeyDown={navigate} onChange={event => { setQuery(event.target.value); setSelected(""); }} />
      <button className={styles.icon} type="button" aria-label="Close search" onClick={close}><X size={18} /></button>
    </div>
    <div className={styles.results} ref={list} role="listbox" id="workspace-commands" aria-label="Workspace results">
      {commands.map(({ icon: Icon, label, detail, href, kind }, i) => (
        <button type="button" role="option" tabIndex={-1} key={href} id={"command-" + i} aria-selected={index === i}
          onMouseDown={event => event.preventDefault()} onClick={() => open(commands[i])}>
          <Icon size={17} aria-hidden="true" />
          <span>{label}{detail && <small>{detail}</small>}</span>
          <small>{kind}</small>
          <CornerDownLeft size={14} aria-hidden="true" />
        </button>
      ))}
    </div>
    <div className={styles.hints}>
      <span role="status">{status === "error" ? "Workspace data unavailable" : failed ? "Inventory unavailable"
        : !skills || status === "loading" ? "Loading skills…" : search && commands.length === 1 ? "No direct matches" :
          search ? "Search results" : "Quick actions and pages"}</span>
      <span><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>↵</kbd> Open <kbd>Esc</kbd> Close</span>
    </div>
  </div>;
}

const subscribe = () => () => {};
const shortcut = () => /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘ K" : "Ctrl K";

export function CommandPalette({ navigation }: { navigation: Destination[] }) {
  const key = useSyncExternalStore(subscribe, shortcut, () => "Ctrl K");
  const panel = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  function show() {
    panel.current?.showModal();
    setOpen(true);
  }
  function close() {
    panel.current?.close();
    setOpen(false);
  }
  useEffect(() => {
    function toggle(event: globalThis.KeyboardEvent) {
      if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      if (!panel.current?.open && document.querySelector("dialog:modal")) return;
      event.preventDefault();
      if (event.repeat) return;
      if (panel.current?.open) close();
      else show();
    }
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, []);
  return <>
    <button type="button" className={styles.trigger} aria-label="Search workspace" title="Search workspace"
      aria-keyshortcuts="Control+k Meta+k" aria-haspopup="dialog" aria-expanded={open} aria-controls="workspace-search" onClick={show}>
      <Search size={17} aria-hidden="true" /><span>Search workspace</span><kbd>{key}</kbd>
    </button>
    <dialog ref={panel} className={styles.palette} id="workspace-search" aria-label="Search workspace"
      onCancel={() => setOpen(false)} onClose={event => { if (!event.currentTarget.open) setOpen(false); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}>
      {open && <SearchResults navigation={navigation} close={close} />}
    </dialog>
  </>;
}

export function NotificationCenter() {
  const { data, error, refresh } = useMonitoringSnapshot();
  const { status } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const unread = data?.alerts.filter(item => item.status === "unread") ?? [];
  const recent = open ? unread.concat(data?.alerts.filter(item => item.status === "read") ?? []).slice(0, 5) : [];

  useEffect(() => {
    if (!open) return;
    trigger.current?.focus();
    function dismiss(event: Event) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  async function markRead(id: string) {
    if (saving) return;
    setSaving(true);
    setFailure("");
    try {
      await markAlertRead(id);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Could not mark the alert as read.");
    } finally {
      setSaving(false);
    }
  }

  return <div ref={container} onKeyDown={event => {
    if (open && event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
  }}>
    <button type="button" ref={trigger} className={styles.icon} title="Notifications" aria-label="Notifications"
      aria-controls="workspace-notifications" aria-expanded={open} aria-describedby="notification-count"
      onClick={() => { if (!open) { refresh(); setFailure(""); } setOpen(!open); }}>
      <Bell size={18} aria-hidden="true" />
      {!error && unread.length > 0 && <span aria-hidden="true" className={styles.badge}>{unread.length > 99 ? "99+" : unread.length}</span>}
    </button>
    <span className="ws-sr" id="notification-count" role="status">{error ? "Notifications unavailable" : data && unread.length + " unread"}</span>
    {open && <section className={styles.notifications} id="workspace-notifications" aria-label="Notifications">
      <header><h2>Notifications</h2>{data && !error && <span>{unread.length} unread</span>}</header>
      {status === "error" ? <p role="alert">Workspace unavailable.</p>
        : error ? <p role="alert">{error} <button type="button" className="ws-inline-button" onClick={refresh}>Retry</button></p>
        : !data ? <p role="status">Loading notifications…</p>
        : !recent.length ? <p><BellOff size={21} aria-hidden="true" />No new notifications.</p>
        : recent.map(item => (
          <article key={item.id} data-unread={item.status === "unread"}>
            <Link href={alertHref(item)} onClick={() => setOpen(false)}>
              {item.title}
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("en")}</time>
            </Link>
            {item.status === "unread" && <button type="button" className={styles.icon} title="Mark as read"
              aria-label={"Mark as read · " + item.title} disabled={saving} onClick={() => {
                trigger.current?.focus();
                void markRead(item.id);
              }}>
              <Check size={17} aria-hidden="true" />
            </button>}
          </article>
        ))}
      {failure && <p role="alert">{failure}</p>}
      <Link className={styles.all} href="/app/alerts" onClick={() => setOpen(false)}>View all alerts <ArrowRight size={15} /></Link>
    </section>}
  </div>;
}
