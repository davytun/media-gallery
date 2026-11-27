import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["192.168.1.177"],
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // R2 serves pre-optimized thumbnail, preview, and high-quality variants directly.
    unoptimized: true,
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
