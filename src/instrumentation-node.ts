import { createLogger } from "@/core/logger";
import { startScheduler } from "@/core/scheduler";

/** Node.js-only startup: start the cron scheduler. */
startScheduler().catch((err) => {
  createLogger("instrumentation").error("scheduler failed to start", { error: err });
});
