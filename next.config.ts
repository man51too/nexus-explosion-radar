import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Sandbox memory guard: cap Turbopack's dev cache so the 3.9GB host
  // does not OOM-kill next-server after all lazy views are compiled.
  experimental: {
    turbopackMemoryLimit: 1600 * 1024 * 1024,
  },
};

export default nextConfig;
