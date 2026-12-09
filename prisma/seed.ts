/**
 * Seeds one sample GEP monitor (paused, so it never emails anyone by accident).
 * Usage: npm run db:seed            (recipient defaults to alerts@example.com)
 *        SEED_RECIPIENT=you@x.com SEED_PASSWORD=secret123 npm run db:seed
 * Without SEED_PASSWORD the monitor has no password; its first edit sets one.
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/core/monitors/password";

const db = new PrismaClient();

async function main() {
  const existing = await db.monitor.findFirst({ where: { clientName: "GEP", engineSlug: "serp-pollution" } });
  if (existing) {
    console.log(`Sample GEP monitor already exists: ${existing.id}`);
    return;
  }
  const monitor = await db.monitor.create({
    data: {
      engineSlug: "serp-pollution",
      clientName: "GEP",
      label: "Brand SERP (sample)",
      cronExpr: "0 9 * * 1-5",
      timezone: "Asia/Kolkata",
      recipientEmails: JSON.stringify([process.env.SEED_RECIPIENT || "alerts@example.com"]),
      isEnabled: false,
      passwordHash: process.env.SEED_PASSWORD ? await hashPassword(process.env.SEED_PASSWORD) : null,
      configJson: JSON.stringify({
        brandTerms: ["GEP", "GEP SMART"],
        brandDescription: "GEP is a procurement and supply-chain software and consulting company. Its platform is GEP SMART.",
        queries: [],
        gl: "us",
        hl: "en",
        maxPages: 4,
        primaryDomain: "gep.com",
        allowedSubdomains: [],
        allowAllSubdomains: false,
        sisterDomains: ["smartbygep.com"],
        approvedThirdPartyDomains: ["linkedin.com", "wikipedia.org", "g2.com", "youtube.com"],
      }),
    },
  });
  console.log(`Created paused sample monitor ${monitor.id}. Review it in the dashboard, then enable it.`);
}

main().finally(() => db.$disconnect());
