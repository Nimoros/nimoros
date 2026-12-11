import { ImageResponse } from "next/og";
import { readBrandLogo } from "@/lib/server/brand-logo";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default async function Icon() {
  const logo = await readBrandLogo();
  return new ImageResponse(
    <img src={logo} width={size.width} height={size.height} alt="" />,
    size,
  );
}
