import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { DatabaseError, fromPrisma } from "./db";
import { runEffect } from "./run";

describe("runEffect", () => {
  it("resolves to the effect's value", async () => {
    await expect(runEffect(Effect.succeed({ ok: true }))).resolves.toEqual({
      ok: true,
    });
  });

  it("rejects with an AppError as itself, for the caller's error handler", async () => {
    const error = new AppError({ code: "NOT_FOUND", message: "gone" });
    await expect(runEffect(Effect.fail(error))).rejects.toBe(error);
  });

  it("rejects with a DatabaseError's driver error, as the Promise code threw", async () => {
    const cause = new Error("connection refused");
    await expect(
      runEffect(Effect.fail(new DatabaseError({ cause }))),
    ).rejects.toBe(cause);
  });

  it("rejects a failed fromPrisma call with the rejection it lifted", async () => {
    const cause = new Error("unique constraint");
    await expect(
      runEffect(fromPrisma(() => Promise.reject(cause))),
    ).rejects.toBe(cause);
  });

  it("rejects with a defect as thrown", async () => {
    const defect = new Error("bug");
    await expect(runEffect(Effect.die(defect))).rejects.toBe(defect);
  });
});
