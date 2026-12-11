import { ImageResponse } from "next/og";
import { brand } from "@/lib/brand";
import { readBrandLogo } from "@/lib/server/brand-logo";

export const alt = `${brand.name}. ${brand.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function SocialImage() {
  const logo = await readBrandLogo();
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: "100%", height: "100%", padding: 78,
      color: brand.paper, background: `linear-gradient(125deg, ${brand.dark}, ${brand.ink} 58%, #303030)`, gap: 24 }}>
      <div style={{ display: "flex", gap: 18, alignItems: "center", fontSize: 34 }}>
        <img src={logo} width={56} height={56} alt="" />
        {brand.name}
      </div>
      <strong style={{ fontSize: 81, letterSpacing: -5 }}>{brand.tagline}</strong>
      <div style={{ display: "flex", width: 730, fontSize: 30, color: brand.darkMuted }}>{brand.description}</div>
    </div>, size,
  );
}
