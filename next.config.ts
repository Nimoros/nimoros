import type { NextConfig } from "next";

// The worker loads these files with jiti at runtime, outside the route module graph.
const inspectionWorkerFiles = [
  "./lib/server/inspection-worker.mjs", "./lib/server/scan.ts", "./lib/analysis/metadata.ts",
  "./lib/analysis/instructions.ts", "./lib/analysis/engine.ts", "./lib/capabilities.ts",
  "./lib/analysis/polyglot.ts", "./lib/analysis/polyglot-lexer.ts",
  "./lib/analysis/report.ts", "./lib/analysis/source.ts", "./lib/evaluation.ts", "./lib/model.ts",
  "./node_modules/jiti/package.json", "./node_modules/jiti/lib/*", "./node_modules/jiti/dist/*",
  "./node_modules/typescript/package.json", "./node_modules/typescript/lib/typescript.js",
];

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingIncludes: {
    "/api/**/*": ["./lib/server/supabase-root-2021.crt"],
    "/api/inspections/zip": [...inspectionWorkerFiles, "./lib/server/supabase-root-2021.crt"],
    "/api/publications": [...inspectionWorkerFiles, "./lib/server/supabase-root-2021.crt"],
    "/api/workspace": [...inspectionWorkerFiles, "./samples/**/*", "./lib/server/supabase-root-2021.crt"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
