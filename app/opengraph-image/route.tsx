import { ImageResponse } from "next/og";
import { brand } from "@/lib/brand";
import { readBrandLogo } from "@/lib/server/brand-logo";

const size = { width: 1200, height: 630 };

export async function GET() {
  const logo = await readBrandLogo();
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: "100%", height: "100%", padding: 78,
      color: brand.paper, background: `linear-gradient(125deg, ${brand.dark}, ${brand.ink} 58%, #303030)`, gap: 24 }}>
      <div style={{ display: "flex", gap: 18, alignItems: "center", fontSize: 34 }}>
        <img src={logo} width={56} height={56} alt="" style={{ borderRadius: 28 }} />
        {brand.name}
      </div>
      <strong style={{ fontSize: 60, letterSpacing: -2 }}>{brand.category}</strong>
      <div style={{ display: "flex", width: 860, fontSize: 30, color: brand.darkMuted }}>{brand.description}</div>
    </div>, size,
  );
}
