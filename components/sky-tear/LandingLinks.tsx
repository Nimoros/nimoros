import { Github } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { brand } from "@/lib/brand";

export function LandingBrand() {
  return (
    <a href="#main-content" className="sky-brand" aria-label={`${brand.name} home`}>
      <BrandMark />
      {brand.name}
    </a>
  );
}

export function GitHubLink({ className }: { className?: string }) {
  return (
    <a className={className} href="https://github.com/Nimoros/nimoros" target="_blank" rel="noopener noreferrer"
      aria-label={`${brand.name} on GitHub (opens in a new tab)`}>
      <Github size={18} aria-hidden="true" />
      <span>GitHub</span>
    </a>
  );
}
