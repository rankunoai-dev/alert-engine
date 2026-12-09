/**
 * Next.js calls register() once when the server starts. The scheduler is
 * Node-only, so it is imported inside a NEXT_RUNTIME check that Next resolves
 * at build time (keeping it out of the Edge bundle).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./instrumentation-node");
  }
}
