import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/std_supabase",
  images: {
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
