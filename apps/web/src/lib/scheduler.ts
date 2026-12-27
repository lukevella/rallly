import "server-only";

import { createLogger } from "@rallly/logger";

const logger = createLogger("scheduler");

const STARTUP_DELAY_MS = 60_000;

const state = globalThis as typeof globalThis & {
  schedulers?: Map<string, ReturnType<typeof setTimeout>>;
};

/**
 * Runs a task every `intervalMs` inside this server process, the same run the
 * house-keeping cron triggers on Vercel. For long-lived servers only: `next
 * dev` and the self-hosted image. The first run is a minute after startup
 * whatever the interval, so a daily task still runs on a server that restarts
 * every day. A tick that finds the previous run still
 * going is skipped, and the timer is kept on `globalThis` so a dev reload
 * cannot start a second one. Several processes can each run one, so the task
 * must claim its work.
 */
export function startScheduler({
  name,
  intervalMs,
  run,
}: {
  name: string;
  intervalMs: number;
  run: () => Promise<unknown>;
}) {
  state.schedulers ??= new Map();
  if (state.schedulers.has(name)) {
    return;
  }

  let running = false;
  const tick = async () => {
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
  };

  const timer = setTimeout(() => {
    void tick();
    setInterval(tick, intervalMs).unref();
  }, STARTUP_DELAY_MS);
  timer.unref();
  state.schedulers.set(name, timer);
}
