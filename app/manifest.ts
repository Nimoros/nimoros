import type { MetadataRoute } from "next";
import { brand } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return { name: brand.name, short_name: brand.name, description: brand.description, lang: "en", start_url: "/", display: "standalone",
    background_color: brand.paper, theme_color: brand.ink, icons: [{ src: brand.logo, sizes: "1254x1254", type: "image/png" }] };
}
