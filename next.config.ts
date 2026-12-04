import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page reads a local SQLite file at request time; nothing benefits from prerendering.
  cacheComponents: false,
  partialPrefetching: false,
  // Keep a visited page in the client cache briefly, so Back shows it instantly (and at the same scroll spot).
  experimental: { staleTimes: { dynamic: 30 } },
  // PGlite ships WASM + data files; keep both DB drivers as plain Node requires.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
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
