import { createLogger } from "@rallly/logger";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { handle } from "hono/vercel";
import { houseKeepingTasks } from "@/house-keeping/tasks";

const logger = createLogger("api/house-keeping");

const app = new Hono().basePath("/api/house-keeping");

app.use("*", async (c, next) => {
  if (process.env.CRON_SECRET) {
    return bearerAuth({ token: process.env.CRON_SECRET })(c, next);
  }

  logger.error("CRON_SECRET is not set in environment variables");

  return c.json(
    {
      error: "CRON_SECRET is not set in environment variables",
    },
    500,
  );
});

// A failed task rejects with its own error and Hono answers 500.
for (const task of houseKeepingTasks) {
  app.get(`/${task.name}`, async (c) => {
    const summary = await task.run();
    return c.json({ success: true, summary });
  });
}

// Removing a user makes external API calls, so give the function room
// beyond the serverless default.
export const maxDuration = 300;

export const GET = handle(app);
