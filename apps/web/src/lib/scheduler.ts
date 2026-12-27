import "server-only";

import { createLogger } from "@rallly/logger";

const logger = createLogger("scheduler");

const INTERVAL_MS = 60_000;

const state = globalThis as typeof globalThis & {
  schedulers?: Map<string, ReturnType<typeof setInterval>>;
};

/**
 * Runs a task every minute inside this server process, the same run the
 * house-keeping cron triggers on Vercel. For long-lived servers only: `next
 * dev` and the self-hosted image. A tick that finds the previous run still
 * going is skipped, and the timer is kept on `globalThis` so a dev reload
 * cannot start a second one. Several processes can each run one, so the task
 * must claim its work.
 */
export function startScheduler({
  name,
  run,
}: {
  name: string;
  run: () => Promise<void>;
}) {
  state.schedulers ??= new Map();
  if (state.schedulers.has(name)) {
    return;
  }

  let running = false;
  const timer = setInterval(async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      await run();
    } catch (error) {
      logger.error({ err: error, name }, "Scheduled run failed");
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  timer.unref();
  state.schedulers.set(name, timer);
}
