import "server-only";

import { env } from "@/env";
import { isSelfHosted } from "@/lib/constants";
import { startScheduler } from "@/lib/scheduler";
import { houseKeepingTasks } from "./tasks";

/**
 * Runs the house-keeping tasks inside this server process where no cron does.
 *
 * The self-hosted image runs every task. Any other server (`next dev`) runs
 * only the ones marked `runsInDevelopment`: the rest close and delete polls
 * and users, which nobody expects of a development database.
 */
export function startHouseKeeping() {
  // The database may be unreachable during maintenance.
  if (env.MAINTENANCE_MODE === "true") {
    return;
  }

  for (const task of houseKeepingTasks) {
    if (!isSelfHosted && !task.runsInDevelopment) {
      continue;
    }
    if (
      task.name === "send-queued-emails" &&
      env.EMAIL_QUEUE_SCHEDULER_ENABLED === "false"
    ) {
      continue;
    }
    startScheduler({
      name: task.name,
      intervalMs: task.intervalMs,
      run: () => task.run(),
    });
  }
}
