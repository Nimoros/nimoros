"use client";

export default function ExplorerError({retry}: {retry: () => void}) {
  return <section className="xp-section"><h1>Explorer unavailable</h1>
    <p>The public catalog could not be loaded.</p><button type="button" className="xp-button" onClick={retry}>Try again</button></section>;
}
