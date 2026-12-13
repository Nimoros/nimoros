"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, Bookmark, ChevronDown, Download, Flag, GitFork, SearchX, Star, X } from "lucide-react";
import type { DirectorySkill } from "@/lib/explorer-directory";
import type { SkillRating } from "@/lib/server/skill-ratings";
import { reportReasons, type ReportReason, type SkillPreferences, type SkillUpdate } from "@/lib/skill-community";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");
const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, "");
const pageSize = 9;
type Ratings = Record<string, SkillRating>;

function formatSize(bytes: number) {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function Attribution({ skill }: { skill: DirectorySkill }) {
  return <a className="xp-attribution" href={skill.repository}>
    <span className="xp-monogram" data-owner={skill.publisher} aria-hidden="true">{skill.publisher[0].toUpperCase()}</span>
    <span className="xp-credit">
      <span>Owner · {skill.publisher} {skill.publisherVerified && <span title="GitHub verified this organization">
        <BadgeCheck size={15} aria-label="GitHub verified organization" role="img" />
      </span>}</span>
      {skill.author && <small title="Unverified author listed in SKILL.md">Listed author · {skill.author}</small>}
    </span>
  </a>;
}

function useSkillCommunity() {
  const [preferences, setPreferences] = useState<SkillPreferences | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/explore/community", { cache: "no-store", signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => { if (!controller.signal.aborted) setPreferences(data.preferences); })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  async function update(skill: string, change: SkillUpdate) {
    if (!preferences || saving) return;
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/explore/community", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skill, ...change }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Your change couldn’t be saved. Try again.");
        return;
      }
      setPreferences(data.preferences);
    } catch {
      setError("Your change couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
  return { preferences, saving, update, error, clearError: () => setError(""),
    loadFailed, retry: () => { setLoadFailed(false); setAttempt(attempt + 1); } };
}

type Community = ReturnType<typeof useSkillCommunity>;

function SkillReport({ skill, community, disabled }: { skill: DirectorySkill; community: Community; disabled: boolean }) {
  const reported = community.preferences?.[skill.key]?.reason;
  const [reason, setReason] = useState<ReportReason | "">(reported ?? "");
  return <details className="xp-flag">
    <summary><Flag size={15} aria-hidden="true" />{reported ? "Manage report" : "Report this skill"}
      <ChevronDown size={15} aria-hidden="true" /></summary>
    <p>The site operator receives your reason and the skill identifier. Reports stay private.</p>
    <label>Reason
      <select value={reason} onChange={event => setReason(event.target.value as ReportReason | "")} disabled={disabled}>
        <option value="">Choose a reason</option>
        {Object.entries(reportReasons).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select>
    </label>
    <div className="xp-actions">
      <button type="button" disabled={disabled || !reason || reported === reason}
        onClick={() => { if (reason) void community.update(skill.key, { action: "report", value: reason }); }}>
        {reported ? "Update report" : "Submit report"}
      </button>
      {reported && <button type="button" disabled={disabled}
        onClick={() => void community.update(skill.key, { action: "report", value: null })}>Withdraw report</button>}
    </div>
    <p role="status">{reported && `Reported · ${reportReasons[reported]}`}</p>
    {community.error && <p role="alert">{community.error}</p>}
  </details>;
}

function Popularity({ skill, exact = false }: { skill: DirectorySkill; exact?: boolean }) {
  const numbers = exact ? full : compact;
  return <div className="xp-popularity">
    {skill.installs === null ? <span>Installs unavailable</span> :
      <a href={`https://skills.sh/${skill.slug}/${encodeURIComponent(skill.name)}`}
        title={`${full.format(skill.installs)} installs on skills.sh`}>
        <Download size={15} aria-hidden="true"/>{numbers.format(skill.installs)} installs
      </a>}
    {skill.forks === null ? <span>Forks unavailable</span> :
      <a href={skill.repository + "/forks"} title={`${full.format(skill.forks)} forks of ${skill.slug}`}>
        <GitFork size={15} aria-hidden="true"/>{numbers.format(skill.forks)} repo forks
      </a>}
  </div>;
}

function RatingDialog({ skill, rating, onClose, onSave, community }: {
  skill: DirectorySkill; rating?: SkillRating; onClose: () => void; onSave: (rating: SkillRating) => void;
  community: Community;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selected = choice ?? rating?.mine;
  const busy = pending || community.saving;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function save(value: number | null) {
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/explore/ratings", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skill: skill.key, rating: value }),
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      onSave(result.rating);
      ref.current?.close();
    } catch {
      setError("Your rating couldn’t be saved. Try again.");
    } finally {
      setPending(false);
    }
  }

  return <dialog className="xp-dialog" ref={ref} aria-labelledby="xp-dialog-name"
    onClose={event => { if (!event.currentTarget.open) onClose(); }}
    onCancel={event => { if (busy) event.preventDefault(); }}>
    <div className="xp-dialog-top">
      <Attribution skill={skill}/>
      <button type="button" disabled={busy} onClick={() => ref.current?.close()} aria-label="Close skill details">
        <X size={20} aria-hidden="true"/>
      </button>
    </div>
    <h2 id="xp-dialog-name">{skill.name}</h2>
    <p>{skill.description || "This skill has no published description."}</p>
    {skill.author && <p className="xp-author">SKILL.md lists {skill.author} as the author. This attribution is unverified.</p>}
    <a className="xp-revision" href={skill.sourceUrl}>{skill.slug} · <code>{skill.commit.slice(0, 12)}</code> <ArrowUpRight size={14} aria-hidden="true"/></a>
    <Popularity skill={skill} exact/>
    <p className="xp-checked">{skill.savedRevision ? "Saved GitHub revision" : "GitHub revision checked"} {new Date(skill.checkedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}. Installs come from skills.sh and forks apply to the whole repository.</p>
    <div className="xp-vote">
      <h3>Rate this skill</h3>
      <p>{!rating ? "Ratings are currently unavailable." : rating.average === null ? "No ratings yet." :
        `${rating.average.toFixed(1)} out of 5 from ${rating.count} ${rating.count === 1 ? "vote" : "votes"}.`}</p>
      {rating && <>
        <div className="xp-stars" role="group" aria-label="Your rating">
          {[1,2,3,4,5].map(value => <button type="button" key={value} disabled={busy}
            aria-label={`${value} ${value === 1 ? "star" : "stars"}`} aria-pressed={selected === value}
            onClick={() => setChoice(value)}>
            <Star size={28} fill={value <= (selected ?? 0) ? "currentColor" : "none"} aria-hidden="true"/>
          </button>)}
        </div>
        <p>One vote per workspace. Only the average and total are public.</p>
        <div className="xp-actions">
          <button type="button" className="xp-primary" disabled={!selected || busy || selected === rating.mine}
            onClick={() => void save(selected ?? null)}>{pending ? "Saving…" : "Save rating"}</button>
          {rating.mine !== null && <button type="button" disabled={busy} onClick={() => void save(null)}>Remove rating</button>}
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
    {community.preferences && <SkillReport skill={skill} community={community} disabled={busy}/>}
  </dialog>;
}

function SkillCard({ skill, rating, open, community }: { skill: DirectorySkill; rating?: SkillRating; open: () => void; community: Community }) {
  const bookmarked = Boolean(community.preferences?.[skill.key]?.bookmarked);
  return <li data-skill={skill.key}>
    <div className="xp-card-head">
      <Attribution skill={skill}/>
      <button type="button" className="xp-rate" onClick={open} disabled={!rating || community.saving}
        title={rating?.count ? `${rating.count} workspace votes` : "Rate this skill"}
        aria-label={`Rate ${skill.name}${rating?.count ? `, ${rating.average?.toFixed(1)} of 5 from ${rating.count} votes` : ""}`}>
        <Star size={15} fill={rating?.count ? "currentColor" : "none"} aria-hidden="true"/>
        {!rating ? "—" : rating.average === null ? "Rate" : `${rating.average.toFixed(1)} (${rating.count})`}
      </button>
      <button type="button" className="xp-bookmark" disabled={!community.preferences || community.saving}
        aria-label={`Bookmark ${skill.name}`} aria-pressed={bookmarked} title={bookmarked ? "Remove bookmark" : "Bookmark skill"}
        onClick={() => void community.update(skill.key, { action: "bookmark", value: !bookmarked })}>
        <Bookmark size={17} fill={bookmarked ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </div>
    <a className="xp-skill-name" href={skill.sourceUrl} aria-label={`Read ${skill.name} on GitHub`}>
      {skill.name} <ArrowUpRight size={15} aria-hidden="true"/>
    </a>
    <button className="xp-description" type="button" onClick={open} aria-label={`Details for ${skill.name}`}>
      <span>{skill.description || "This skill has no published description."}</span>
    </button>
    <Popularity skill={skill}/>
    <div className="xp-card-foot">
      <span className="xp-skill-meta">{skill.fileCount} {skill.fileCount === 1 ? "file" : "files"}
        {skill.totalBytes !== null && <> · {formatSize(skill.totalBytes)}</>}
      </span>
      <button type="button" className="xp-details" onClick={open}>Details</button>
      <Link className="xp-inspect" href={skill.inspectHref} prefetch={false} aria-label={`Inspect ${skill.name}`}>
        Inspect <ArrowRight size={15} aria-hidden="true"/>
      </Link>
    </div>
  </li>;
}

export function SkillBrowser({ skills, saved, search, clearHref }: {
  skills: DirectorySkill[]; saved: string[]; search: string; clearHref: string;
}) {
  const [publisher, setPublisher] = useState("");
  const [sort, setSort] = useState("installs");
  const [limit, setLimit] = useState(pageSize);
  const [ratings, setRatings] = useState<Ratings | null>(null);
  const [loadingError, setLoadingError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [opened, setOpened] = useState<DirectorySkill | null>(null);
  const [bookmarksOnly, setBookmarksOnly] = useState(false);
  const community = useSkillCommunity();

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/explore/ratings", { signal: controller.signal, cache: "no-store" })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(data => { if (!controller.signal.aborted) setRatings(data.ratings); })
      .catch(() => { if (!controller.signal.aborted) setLoadingError(true); });
    return () => controller.abort();
  }, [attempt]);

  const publishers = [...new Set(skills.map(s => s.publisher))].sort();
  const term = normalize(search);
  const relevance = (s: DirectorySkill) => {
    if (!term || normalize(s.name).includes(term)) return 2;
    if (normalize(s.slug + "/" + s.scope).includes(term) || normalize(s.author ?? "").includes(term)) return 1;
    return normalize(s.description ?? "").includes(term) ? 0 : -1;
  };
  const scores = new Map(skills.map(s => [s.key, relevance(s)]));
  const matches = skills.filter(s => (!publisher || s.publisher === publisher) && scores.get(s.key)! >= 0 &&
    (!bookmarksOnly || community.preferences?.[s.key]?.bookmarked));
  matches.sort((a, b) => {
    const priority = scores.get(b.key)! - scores.get(a.key)!;
    if (priority) return priority;
    if (sort === "name") return a.name.localeCompare(b.name, "en");
    if (sort === "rating") {
      const left = ratings?.[a.key], right = ratings?.[b.key];
      const difference = (right?.average ?? 0) - (left?.average ?? 0) || (right?.count ?? 0) - (left?.count ?? 0);
      if (difference) return difference;
    }
    if (sort === "forks" && a.forks !== b.forks) return (b.forks ?? -1) - (a.forks ?? -1);
    return (b.installs ?? -1) - (a.installs ?? -1);
  });

  return <section id="skill-directory" className="xp-directory" aria-labelledby="directory-heading">
    <div className="xp-toolbar">
      <h2 id="directory-heading">Global skills <span className="xp-count" aria-live="polite">{matches.length}</span></h2>
      <div className="xp-selectors">
        <button type="button" className="xp-bookmarks" aria-label="Show bookmarks only" aria-pressed={bookmarksOnly}
          title="Show bookmarks only" disabled={!community.preferences}
          onClick={() => { setBookmarksOnly(!bookmarksOnly); setLimit(pageSize); }}>
          <Bookmark size={16} aria-hidden="true" fill={bookmarksOnly ? "currentColor" : "none"}/><span>Bookmarks</span>
        </button>
        <select aria-label="Filter by publisher" value={publisher} onChange={event => { setPublisher(event.target.value); setLimit(pageSize); }}>
          <option value="">All publishers</option>
          {publishers.map(owner => <option key={owner} value={owner}>{owner}</option>)}
        </select>
        <select aria-label="Sort skills" value={sort} onChange={event => { setSort(event.target.value); setLimit(pageSize); }}>
          <option value="installs">Most installed</option>
          <option value="rating" disabled={!ratings}>Top rated</option>
          <option value="forks">Most repo forks</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>
      <a className="xp-jump" href="#published-snapshots">Published snapshots <ArrowDown size={15} aria-hidden="true"/></a>
    </div>
    {saved.length > 0 && <details className="xp-saved">
      <summary>Showing saved GitHub revisions for {saved.length} {saved.length === 1 ? "collection" : "collections"}
        <ChevronDown size={15} aria-hidden="true"/></summary>
      <p>GitHub couldn’t refresh {saved.join(", ")}. Open Details to check the revision date. Counts may include saved values.</p>
    </details>}
    {loadingError && <div className="xp-actions" role="status">
      Ratings are unavailable.
      <button type="button" onClick={() => { setLoadingError(false); setAttempt(attempt + 1); }}>Retry ratings</button>
    </div>}
    {community.loadFailed && <div className="xp-actions" role="status">
      Bookmarks and reports are unavailable.
      <button type="button" onClick={community.retry}>Retry</button>
    </div>}
    {!opened && community.error && <p role="alert">{community.error}</p>}
    {search && <div className="xp-query">
      <p role="status">{matches.length ? "Results for" : "No skills match"} “{search}”</p>
      <Link prefetch={false} href={clearHref}>Clear search <X size={14} aria-hidden="true"/></Link>
    </div>}
    {matches.length ? <ul className="xp-skills">
      {matches.slice(0, limit).map(skill =>
        <SkillCard key={skill.key} skill={skill} rating={ratings?.[skill.key]} community={community}
          open={() => { community.clearError(); setOpened(skill); }}/>
      )}
    </ul> : <div className="xp-empty">
      <span className="xp-icon"><SearchX aria-hidden="true"/></span>
      {bookmarksOnly ? <>
        <p>No bookmarks match. Select the bookmark icon on a skill to save it here.</p>
        <button type="button" onClick={() => setBookmarksOnly(false)}>Browse all skills</button>
      </> : <p>Try a different search or <Link href="/analyze">analyze a GitHub repository</Link>.</p>}
      {publisher && <button type="button" onClick={() => setPublisher("")}>Show all publishers</button>}
    </div>}
    {matches.length > pageSize && <div className="xp-more">
      <span>Showing {Math.min(matches.length, limit)} of {matches.length}</span>
      {matches.length > limit && <button type="button" onClick={() => setLimit(limit + pageSize)}>
        Show more skills <ChevronDown size={15} aria-hidden="true"/>
      </button>}
    </div>}
    {opened && <RatingDialog skill={opened} rating={ratings?.[opened.key]} community={community}
      onClose={() => { community.clearError(); setOpened(null); }}
      onSave={rating => setRatings(existing => ({ ...existing, [opened.key]: rating }))}/>}
  </section>;
}
