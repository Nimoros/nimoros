import localFont from "next/font/local";

const interTight = localFont({
  src: "./inter-tight-latin.woff2",
  variable: "--nimoros-sans",
  weight: "400 600",
  display: "swap",
  adjustFontFallback: false,
});

const newsreader = localFont({
  src: "./newsreader-latin.woff2",
  variable: "--nimoros-serif",
  weight: "300 500",
  display: "swap",
  adjustFontFallback: false,
});

export const marketingFontClassName = `${interTight.variable} ${newsreader.variable}`;
