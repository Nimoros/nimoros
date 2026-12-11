export function Icon({ name, line = false, className = "" }: {
  name: string;
  line?: boolean;
  className?: string;
}) {
  const classes = ["icon", line && "line-icon", className].filter(Boolean).join(" ");
  return (
    <svg className={classes} aria-hidden="true">
      <use href={`#flowmead-${name}`} />
    </svg>
  );
}

export function FlowmeadSymbols() {
  return (
    <svg className="symbols" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <symbol id="flowmead-layers" viewBox="0 0 24 24"><path d="m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></symbol>
      <symbol id="flowmead-play" viewBox="0 0 24 24"><path d="m7 4 13 8-13 8V4Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /></symbol>
      <symbol id="flowmead-panel" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M9 5v14m7-10-3 3 3 3" /></symbol>
      <symbol id="flowmead-search" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.1" /><path d="m16 16 4.3 4.3" /></symbol>
      <symbol id="flowmead-home" viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10H3V10Zm6 10v-6h6v6" /></symbol>
      <symbol id="flowmead-workflow" viewBox="0 0 24 24"><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="15" y="15" width="6" height="6" rx="1" /><path d="M6 9v6a3 3 0 0 0 3 3h6M9 6h6a3 3 0 0 1 3 3v6" /></symbol>
      <symbol id="flowmead-key" viewBox="0 0 24 24"><path d="M14 15a6 6 0 1 0-5-9 6 6 0 0 0-.6 5.2L3 17v4h4l1.5-1.5V17H11l1.9-2.1L14 15Z" /><circle cx="16" cy="8" r="1" /></symbol>
      <symbol id="flowmead-template" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 10h16m-9 0v10" /></symbol>
      <symbol id="flowmead-chat" viewBox="0 0 24 24"><path d="M20 11.6a7.8 7.8 0 0 1-8 7.7 8.8 8.8 0 0 1-3.2-.6L4 20l1.4-4.3A7.3 7.3 0 0 1 4 11.6a8 8 0 0 1 16 0Z" /><path d="M8 12h8" /></symbol>
      <symbol id="flowmead-bell" viewBox="0 0 24 24"><path d="M5 17h14l-2-3v-4a5 5 0 0 0-10 0v4l-2 3Zm5 3a2 2 0 0 0 4 0" /></symbol>
      <symbol id="flowmead-sparkle" viewBox="0 0 24 24"><path d="M12 2c.8 6.5 3.5 9.2 10 10-6.5.8-9.2 3.5-10 10-.8-6.5-3.5-9.2-10-10 6.5-.8 9.2-3.5 10-10Z" /></symbol>
      <symbol id="flowmead-back" viewBox="0 0 24 24"><path d="m12 5-7 7 7 7m-7-7h14" /></symbol>
      <symbol id="flowmead-refresh" viewBox="0 0 24 24"><path d="M20 10a8 8 0 1 0-1 6m1-11v5h-5" /></symbol>
      <symbol id="flowmead-undo" viewBox="0 0 24 24"><path d="M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 5 5v3" /></symbol>
      <symbol id="flowmead-redo" viewBox="0 0 24 24"><path d="m15 5 5 5-5 5m5-5H10a5 5 0 0 0-5 5v3" /></symbol>
      <symbol id="flowmead-plus" viewBox="0 0 24 24"><path d="M5 12h14m-7-7v14" /></symbol>
      <symbol id="flowmead-minus" viewBox="0 0 24 24"><path d="M5 12h14" /></symbol>
      <symbol id="flowmead-move" viewBox="0 0 24 24"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3" /></symbol>
      <symbol id="flowmead-dots" viewBox="0 0 24 24"><path d="M12 5h.01M12 12h.01M12 19h.01" strokeWidth="3" /></symbol>
      <symbol id="flowmead-check" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></symbol>
      <symbol id="flowmead-cross" viewBox="0 0 24 24"><path d="m6 6 12 12m0-12L6 18" /></symbol>
      <symbol id="flowmead-pencil" viewBox="0 0 24 24"><path d="m4 16-1 5 5-1L20 8l-4-4L4 16Zm9-9 4 4" /></symbol>
      <symbol id="flowmead-down" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></symbol>
      <symbol id="flowmead-bolt" viewBox="0 0 24 24"><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z" /></symbol>
      <symbol id="flowmead-scan" viewBox="0 0 24 24"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m5-3 2 2 4-4" /></symbol>
      <symbol id="flowmead-extract" viewBox="0 0 24 24"><path d="M7 3h8l4 4v14H7V3Zm8 0v5h4m-8 4h4m-4 4h4" /></symbol>
      <symbol id="flowmead-pointer" viewBox="0 0 24 24"><path d="M3 2.5 22 11l-8.6 2.6L10 22 3 2.5Z" fill="#fff" stroke="#0b0b0f" strokeWidth="1.2" strokeLinejoin="round" /></symbol>
      <symbol id="flowmead-briefcase" viewBox="0 0 48 48"><path d="M18 14v-3a2.5 2.5 0 0 1 2.5-2.5h7A2.5 2.5 0 0 1 30 11v3" fill="none" stroke="#0b0b0f" strokeWidth="3.2" /><rect x="5.5" y="14" width="37" height="25" rx="4" fill="#0b0b0f" /><path d="M6 23.5c9.5 5 26.5 5 36 0" fill="none" stroke="#fff" strokeWidth="1.5" /><rect x="21" y="24.6" width="6" height="4.5" rx="1" fill="#fff" /></symbol>
      <symbol id="flowmead-coins" viewBox="0 0 52 52"><circle cx="19" cy="21" r="13.6" fill="#0b0b0f" /><path d="M19 13.5v15m3.5-12.1c-4-3.2-8.1 1.2-3.5 4 5.3 2.5 2 7.3-3.6 4.4" fill="none" stroke="#fff" strokeWidth="1.35" strokeLinecap="round" /><circle cx="33.2" cy="31" r="13.6" fill="#0b0b0f" stroke="#fff" strokeWidth="1.5" /><path d="M33.3 23.5v15m3.4-12.1c-4-3.2-8.1 1.2-3.4 4 5.2 2.5 1.9 7.3-3.7 4.4" fill="none" stroke="#fff" strokeWidth="1.35" strokeLinecap="round" /></symbol>
      <symbol id="flowmead-zentiq" viewBox="0 0 28 28"><path fill="currentColor" d="M3 4h22L15 14h8L13 24H3l10-10H5L15 4H3Z" /></symbol>
      <symbol id="flowmead-pagewell" viewBox="0 0 28 28"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" d="M3 5c5-1 8 0 11 3 3-3 6-4 11-3v16c-5-1-8 0-11 3-3-3-6-4-11-3V5Zm11 3v16M6.5 10c2.4-.1 4 .4 5.3 1.4m4.4 0c1.4-1 3-1.5 5.3-1.4" /></symbol>
      <symbol id="flowmead-clovr" viewBox="0 0 28 28"><path fill="currentColor" d="M14 14C6 14 3.2 11 5.2 7.5 7 4.6 10 5.6 14 14Zm0 0c0-8 3-10.8 6.5-8.8C23.4 7 22.4 10 14 14Zm0 0c8 0 10.8 3 8.8 6.5-1.8 2.9-4.8 1.9-8.8-6.5Zm0 0c0 8-3 10.8-6.5 8.8C4.6 21 5.6 18 14 14Z" /><circle cx="14" cy="14" r="2.1" fill="currentColor" /></symbol>
      <symbol id="flowmead-unibit" viewBox="0 0 28 28"><path fill="currentColor" d="m14 2 11 6.2-11 6.3L3 8.2 14 2Zm-11 9.1 9.6 5.5v9.2L3 20.3v-9.2Zm22 0v9.2l-9.6 5.5v-9.2l9.6-5.5Z" /></symbol>
      <symbol id="flowmead-cronda" viewBox="0 0 28 28"><path fill="currentColor" d="M22.6 7a10.8 10.8 0 1 0 0 14l-2.7-2.5a7.1 7.1 0 1 1 0-9L22.6 7Z" /><circle cx="22.7" cy="14" r="2.1" fill="currentColor" /></symbol>
      <symbol id="flowmead-orbyn" viewBox="0 0 28 28"><g fill="none" stroke="currentColor" strokeWidth="1.85"><circle cx="14" cy="14" r="9.6" /><ellipse cx="14" cy="14" rx="5" ry="13" transform="rotate(48 14 14)" /></g><circle cx="14" cy="14" r="2.35" fill="currentColor" /></symbol>
    </svg>
  );
}
