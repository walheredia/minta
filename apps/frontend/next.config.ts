import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    // Preserves a same-origin appearance from the browser in local dev, matching
    // production where frontend and backend share one origin (ADR 0003). This
    // lets the backend set httpOnly cookies without needing CORS configuration.
    return [
      {
        source: "/api/:path*",
        // API_PROXY_TARGET lets several dev setups (e.g. parallel worktrees) run side by side.
        destination: `${process.env.API_PROXY_TARGET ?? "http://localhost:3001"}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
