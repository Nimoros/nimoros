"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { preconnect } from "react-dom";
import { mountFlowmead } from "./interactions";

export function Flowmead({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null);

  preconnect("https://fonts.gstatic.com", { crossOrigin: "anonymous" });
  preconnect("https://images.higgs.ai", { crossOrigin: "anonymous" });
  preconnect("https://d8j0ntlcm91z4.cloudfront.net", { crossOrigin: "anonymous" });

  useEffect(() => {
    const root = main.current;
    if (!root) return;
    root.setAttribute("data-flowmead-active", "");
    const effects = new AbortController();
    mountFlowmead(root, effects.signal);
    return () => {
      effects.abort();
      root.removeAttribute("data-flowmead-active");
    };
  }, []);

  return <main ref={main} className="flowmead" id="main-content" tabIndex={-1} data-flowmead-active="">{children}</main>;
}
