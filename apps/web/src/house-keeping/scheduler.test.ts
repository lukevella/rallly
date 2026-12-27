import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import vercelConfig from "../../vercel.json";

const state = vi.hoisted(() => ({
  isSelfHosted: true,
  env: { MAINTENANCE_MODE: "false", EMAIL_QUEUE_SCHEDULER_ENABLED: "true" },
}));

vi.mock("@/env", () => ({ env: state.env }));
vi.mock("@/lib/constants", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get isSelfHosted() {
    return state.isSelfHosted;
  },
}));

import { startHouseKeeping } from "./scheduler";
import { houseKeepingTasks } from "./tasks";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let runs: string[];

const countRuns = (name: string) => runs.filter((run) => run === name).length;

beforeEach(() => {
  vi.useFakeTimers();
  runs = [];
  for (const task of houseKeepingTasks) {
    vi.spyOn(task, "run").mockImplementation(async () => {
      runs.push(task.name);
      return {} as never;
    });
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as { schedulers?: unknown }).schedulers;
  state.isSelfHosted = true;
  state.env.MAINTENANCE_MODE = "false";
  state.env.EMAIL_QUEUE_SCHEDULER_ENABLED = "true";
});

describe("startHouseKeeping", () => {
  it("runs every task shortly after startup on a self-hosted instance", async () => {
    startHouseKeeping();
    expect(runs).toEqual([]);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(runs).toEqual(houseKeepingTasks.map((task) => task.name));
  });

  it("repeats each task on its own interval", async () => {
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(MINUTE + 24 * HOUR);
    expect(countRuns("delete-inactive-polls")).toBe(2);
    expect(countRuns("auto-close-polls")).toBe(25);
    expect(countRuns("send-queued-emails")).toBe(24 * 60 + 1);
  });

  it("runs only the development tasks when not self-hosted", async () => {
    state.isSelfHosted = false;
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(runs).toEqual(["send-queued-emails", "sync-calendar-entries"]);
  });

  it("leaves the email queue out when its scheduler is disabled", async () => {
    state.env.EMAIL_QUEUE_SCHEDULER_ENABLED = "false";
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(runs).toHaveLength(houseKeepingTasks.length - 1);
    expect(runs).not.toContain("send-queued-emails");
  });

  it("runs nothing in maintenance mode", async () => {
    state.env.MAINTENANCE_MODE = "true";
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(runs).toEqual([]);
  });

  it("starts once", async () => {
    startHouseKeeping();
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(countRuns("auto-close-polls")).toBe(1);
  });

  it("skips a tick while the previous run is going and survives a failure", async () => {
    const task = houseKeepingTasks.find((t) => t.name === "deliver-webhooks");
    if (!task) {
      throw new Error("Task not found");
    }
    let fail = (_error: Error) => {};
    const run = vi.spyOn(task, "run").mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    startHouseKeeping();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(run).toHaveBeenCalledTimes(1);
    fail(new Error("boom"));
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

it("has a Vercel cron for every task", () => {
  expect(vercelConfig.crons.map((cron) => cron.path).sort()).toEqual(
    houseKeepingTasks.map((t) => `/api/house-keeping/${t.name}`).sort(),
  );
});
