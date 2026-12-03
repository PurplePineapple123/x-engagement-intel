import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page reads a local SQLite file at request time; nothing benefits from prerendering.
  cacheComponents: false,
  partialPrefetching: false,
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
