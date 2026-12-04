import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "pg-boss"],
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
