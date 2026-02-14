import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // Silence “workspace root inferred” warning in monorepo-like workspace
    root: __dirname,
  },
};

export default nextConfig;
