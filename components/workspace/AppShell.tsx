"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Bell, BookOpen, ChevronRight, FileArchive, Files, FolderClosed, Globe, HardDrive, History, LayoutDashboard, Menu, MessageSquareText, Network, PanelLeftClose, PanelLeftOpen, Plug, Plus, Radio, ScanLine, Settings, SquareTerminal, X } from "lucide-react";
import { Wordmark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";
import { refreshWorkspace } from "@/lib/store";
import { useWorkspace } from "@/lib/use-review";
import { activeJob } from "@/lib/workspace";
import { CommandPalette, NotificationCenter } from "./WorkspaceActions";
import "./workspace.css";
import styles from "./WorkspaceActions.module.css";

const navigation = [
  { label: "Overview", href: "/app", icon: LayoutDashboard, group: "Workspace" },
  { label: "Inspect", href: "/app/inspect", icon: ScanLine },
  { label: "Installed skills", href: "/app/installed", icon: HardDrive },
  { label: "Reports", href: "/app/reports", icon: Files },
  { label: "Projects", href: "/app/projects", icon: FolderClosed },
  { label: "Monitoring", href: "/app/monitoring", icon: Radio, group: "Security" },
  { label: "Alerts", href: "/app/alerts", icon: Bell },
  { label: "Access map", href: "/app/access-map", icon: Network },
  { label: "Analyst", href: "/app/analyst", icon: MessageSquareText },
  { label: "Runtime activity", href: "/app/runtime", icon: SquareTerminal },
  { label: "Integrations", href: "/app/integrations", icon: Plug, group: "Manage" },
  { label: "Activity", href: "/app/activity", icon: History },
  { label: "Settings", href: "/app/settings", icon: Settings },
];

function Navigation({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  return (
    <>
      <div className="ws-side-top">
        <Link href="/" aria-label={`${brand.name} home`} onClick={onNavigate}><Wordmark /></Link>
        {onNavigate && <button type="button" className="ws-close-nav" onClick={onNavigate} aria-label="Close navigation"><X size={20} /></button>}
      </div>
      <nav className="ws-nav" aria-label="Workspace navigation">
        {navigation.map(({ href, label, group, icon: Icon }) => {
          const active = href === "/app" ? path === href : path.startsWith(href) || (href === "/app/reports" && path.startsWith("/app/compare"));
          return <Fragment key={href}>
            {group && <span className="ws-nav-group">{group}</span>}
            <Link href={href} aria-label={label} title={label} className={active ? "is-active" : ""} aria-current={active ? "page" : undefined} onClick={onNavigate}>
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
            </Link>
          </Fragment>;
        })}
      </nav>
      <nav className="ws-side-foot" aria-label="Resources">
        <Link href="/explore" onClick={onNavigate} aria-label="Public explorer" title="Public explorer"><Globe size={17} /><span>Public explorer</span><ArrowUpRight size={14} /></Link>
        <Link href="/docs" onClick={onNavigate} aria-label="Documentation" title="Documentation"><BookOpen size={17} /><span>Documentation</span><ArrowUpRight size={14} /></Link>
      </nav>
    </>
  );
}

function CurrentNavigation({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return <Navigation path={path} onNavigate={onNavigate} />;
}

function Breadcrumb() {
  const path = usePathname();
  const parts = path.split("/").filter(Boolean);
  const section = parts[1] === "compare" ? "reports" : parts[1];
  const parent = navigation.find((item) => item.href === "/app/" + section);
  const label = parts[1] === "team" ? "Team access" : parts[1] === "compare" ? "Comparison" : parts[3] === "policy" ? "Project policy" : parts[2] ? (parts[1] === "reports" ? "Report detail" : "Project history") : parent?.label || "Overview";
  return <nav className={`ws-breadcrumb ${styles.breadcrumb}`} aria-label="Breadcrumb">
    <Link href="/app">Workspace</Link><ChevronRight size={12} aria-hidden="true" />
    {parts[2] && parent && <><Link href={parent.href}>{parent.label}</Link><ChevronRight size={12} aria-hidden="true" /></>}
    <span aria-current="page">{label}</span>
  </nav>;
}

// The inspection form polls its own job. Keep the shared index current after
// navigation, only while a job is active and the workspace is visible.
function InspectionRefresh() {
  const path = usePathname();
  const { workspace } = useWorkspace();
  const pending = path !== "/app/inspect" && workspace.jobs.some(job => activeJob(job.status));
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshWorkspace();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [pending]);
  return null;
}

function Toolbar() {
  const path = usePathname();
  const zip = path === "/app/inspect";
  const action = zip ? "Analyze a ZIP" : "New inspection";
  return <div className={`ws-tools ${styles.tools}`}>
    <CommandPalette navigation={navigation} />
    <NotificationCenter key={path} />
    <Link className="ws-button ws-primary ws-top-action" aria-label={action} title={action} href={zip ? "/analyze" : "/app/inspect"}>
      {zip ? <FileArchive size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}<span>{action}</span>
    </Link>
  </div>;
}

export default function AppShell({ children, fontClassName }: { children: ReactNode; fontClassName: string }) {
  const { scope, workspace: { settings } } = useWorkspace();
  const menu = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  function closeMenu() {
    menu.current?.close();
  }
  useEffect(() => {
    const desktop = window.matchMedia("(width > 900px)");
    function closeOnDesktop() { if (desktop.matches) menu.current?.close(); }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  return (
    <div className={`ws-shell ${fontClassName}`} data-theme={settings.theme} data-density={settings.density} data-motion={settings.motion} data-collapsed={collapsed}>
      <aside className={`ws-sidebar ${styles.sidebar}`} id="workspace-sidebar"><Suspense fallback={<Navigation path="" />}><CurrentNavigation /></Suspense></aside>
      <div className="ws-canvas">
        <header className="ws-topbar">
          <div className="ws-topbar-inner">
            <button className="ws-menu-button" ref={toggle} type="button" aria-label="Open workspace navigation" aria-expanded={open} aria-controls="workspace-nav-dialog" onClick={() => { menu.current?.showModal(); setOpen(true); }}><Menu size={19} /></button>
            <button className="ws-collapse" type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed} aria-controls="workspace-sidebar" onClick={() => setCollapsed(!collapsed)}>
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <Suspense fallback={<span className="ws-breadcrumb">Workspace</span>}><Breadcrumb /></Suspense>
            <Suspense><InspectionRefresh /><Toolbar key={scope} /></Suspense>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="ws-main">{children}</main>
      </div>
      <dialog className={`ws-menu-dialog ${styles.drawer}`} ref={menu} id="workspace-nav-dialog" aria-label="Workspace navigation" onClick={(event) => { if (event.target === event.currentTarget) closeMenu(); }} onClose={() => { setOpen(false); toggle.current?.focus(); }}>
        <div className="ws-dialog-inner"><Suspense fallback={<Navigation path="" onNavigate={closeMenu} />}><CurrentNavigation onNavigate={closeMenu} /></Suspense></div>
      </dialog>
    </div>
  );
}
