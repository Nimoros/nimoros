import localFont from "next/font/local";

export const titleItalic = localFont({
  src: "./instrument-serif-italic.woff2",
  style: "italic",
  weight: "400",
  variable: "--nimoros-title-italic",
  display: "swap",
});
