import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Database driver stays a plain Node.js dependency on the server.
  serverExternalPackages: ["mysql2"],
};

export default nextConfig;
