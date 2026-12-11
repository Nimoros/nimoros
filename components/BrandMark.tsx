import Image from "next/image";
import { brand } from "@/lib/brand";

export function BrandMark({ className }: { className?: string }) {
  return (
    <Image src={brand.logo} alt="" width={32} height={32} className={className} />
  );
}

export function Wordmark() {
  return (
    <span className="brand-wordmark">
      <span className="brand-wordmark-disc"><BrandMark /></span>
      {brand.name}
    </span>
  );
}
