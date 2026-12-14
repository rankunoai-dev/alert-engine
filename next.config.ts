import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The pre-push build writes to its own folder so it never disturbs a running `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Node-only packages used by the runner and scheduler: load them from
  // node_modules at runtime instead of bundling them.
  serverExternalPackages: ["nodemailer", "node-cron", "@prisma/client", "prisma"],
};

export default nextConfig;
