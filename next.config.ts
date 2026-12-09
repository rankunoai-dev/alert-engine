import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Node-only packages used by the runner and scheduler: load them from
  // node_modules at runtime instead of bundling them.
  serverExternalPackages: ["nodemailer", "node-cron", "@prisma/client", "prisma"],
};

export default nextConfig;
