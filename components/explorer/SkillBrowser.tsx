"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronDown, Download, GitFork, SearchX, Star, X } from "lucide-react";
import type { DirectorySkill } from "@/lib/explorer-directory";
import type { SkillRating } from "@/lib/server/skill-ratings";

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
    {skill.author ? `By ${skill.author}` : `Publisher · ${skill.publisher}`}
  </a>;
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

function RatingDialog({ skill, rating, onClose, onSave }: {
  skill: DirectorySkill; rating?: SkillRating; onClose: () => void; onSave: (rating: SkillRating) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selected = choice ?? rating?.mine;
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
    onCancel={event => { if (pending) event.preventDefault(); }}>
    <div className="xp-dialog-top">
      <Attribution skill={skill}/>
      <button type="button" disabled={pending} onClick={() => ref.current?.close()} aria-label="Close skill details">
        <X size={20} aria-hidden="true"/>
      </button>
    </div>
    <h2 id="xp-dialog-name">{skill.name}</h2>
    <p>{skill.description || "This skill has no published description."}</p>
    <a className="xp-revision" href={skill.sourceUrl}>{skill.slug} · <code>{skill.commit.slice(0, 12)}</code> <ArrowUpRight size={14} aria-hidden="true"/></a>
    <Popularity skill={skill} exact/>
    <p className="xp-checked">{skill.savedRevision ? "Saved GitHub revision" : "GitHub revision checked"} {new Date(skill.checkedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}. Installs come from skills.sh and forks apply to the whole repository.</p>
    <div className="xp-vote">
      <h3>Rate this skill</h3>
      <p>{!rating ? "Ratings are currently unavailable." : rating.average === null ? "No ratings yet." :
        `${rating.average.toFixed(1)} out of 5 from ${rating.count} ${rating.count === 1 ? "vote" : "votes"}.`}</p>
      {rating && <>
        <div className="xp-stars" role="group" aria-label="Your rating">
          {[1,2,3,4,5].map(value => <button type="button" key={value} disabled={pending}
            aria-label={`${value} ${value === 1 ? "star" : "stars"}`} aria-pressed={selected === value}
            onClick={() => setChoice(value)}>
            <Star size={28} fill={value <= (selected ?? 0) ? "currentColor" : "none"} aria-hidden="true"/>
          </button>)}
        </div>
        <p>One vote per workspace. Only the average and total are public.</p>
        <div className="xp-actions">
          <button type="button" className="xp-primary" disabled={!selected || pending || selected === rating.mine}
            onClick={() => void save(selected ?? null)}>{pending ? "Saving…" : "Save rating"}</button>
          {rating.mine !== null && <button type="button" disabled={pending} onClick={() => void save(null)}>Remove rating</button>}
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </dialog>;
}

function SkillCard({ skill, rating, open }: { skill: DirectorySkill; rating?: SkillRating; open: () => void }) {
  return <li data-skill={skill.key}>
    <div className="xp-card-head">
      <Attribution skill={skill}/>
      <button type="button" className="xp-rate" onClick={open} disabled={!rating}
        title={rating?.count ? `${rating.count} workspace votes` : "Rate this skill"}
        aria-label={`Rate ${skill.name}${rating?.count ? `, ${rating.average?.toFixed(1)} of 5 from ${rating.count} votes` : ""}`}>
        <Star size={15} fill={rating?.count ? "currentColor" : "none"} aria-hidden="true"/>
        {!rating ? "—" : rating.average === null ? "Rate" : `${rating.average.toFixed(1)} (${rating.count})`}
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
  const matches = skills.filter(s => (!publisher || s.publisher === publisher) && scores.get(s.key)! >= 0);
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
    {search && <div className="xp-query">
      <p role="status">{matches.length ? "Results for" : "No skills match"} “{search}”</p>
      <Link prefetch={false} href={clearHref}>Clear search <X size={14} aria-hidden="true"/></Link>
    </div>}
    {matches.length ? <ul className="xp-skills">
      {matches.slice(0, limit).map(skill =>
        <SkillCard key={skill.key} skill={skill} rating={ratings?.[skill.key]} open={() => setOpened(skill)}/>
      )}
    </ul> : <div className="xp-empty">
      <span className="xp-icon"><SearchX aria-hidden="true"/></span>
      <p>Try a different search or <Link href="/analyze">analyze a GitHub repository</Link>.</p>
      {publisher && <button type="button" onClick={() => setPublisher("")}>Show all publishers</button>}
    </div>}
    {matches.length > pageSize && <div className="xp-more">
      <span>Showing {Math.min(matches.length, limit)} of {matches.length}</span>
      {matches.length > limit && <button type="button" onClick={() => setLimit(limit + pageSize)}>
        Show more skills <ChevronDown size={15} aria-hidden="true"/>
      </button>}
    </div>}
    {opened && <RatingDialog skill={opened} rating={ratings?.[opened.key]} onClose={() => setOpened(null)}
      onSave={rating => setRatings(existing => ({ ...existing, [opened.key]: rating }))}/>}
  </section>;
}
