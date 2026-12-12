import { brand } from "@/lib/brand";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg className={`brand-mark ${className}`} width="32" height="32" viewBox="235 235 782 782"
      aria-hidden="true" fill="currentColor">
      <path d="M368 900A378 390 0 0 1 869 334L824 379A314 323 0 0 0 412 855Z
               M908 372A378 390 0 0 1 408 938L452 891A314 323 0 0 0 862 417Z"/>
      <path d="M390 736A264 270 0 0 1 833 467L752 548A149 154 0 0 1 572 768L612 711
               A85 87 0 1 0 568 688L499 779A200 204 0 0 0 813 560L862 513
               A264 270 0 0 1 417 783L497 694A148 153 0 0 1 712 502L746 465
               A201 205 0 0 0 435 692Z"/>
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="brand-wordmark">
      <BrandMark />
      {brand.name}
    </span>
  );
}
