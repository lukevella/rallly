import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { runAction } from "./action";
import { DatabaseError } from "./db";

describe("runAction", () => {
  it("resolves to the effect's value", async () => {
    await expect(runAction(Effect.succeed({ ok: true }))).resolves.toEqual({
      ok: true,
    });
  });

  it("rejects with an AppError as itself, for the safe-action handler", async () => {
    const error = new AppError({ code: "NOT_FOUND", message: "gone" });
    await expect(runAction(Effect.fail(error))).rejects.toBe(error);
  });

  it("rejects with a DatabaseError's driver error, as the Promise code threw", async () => {
    const cause = new Error("connection refused");
    await expect(
      runAction(Effect.fail(new DatabaseError({ cause }))),
    ).rejects.toBe(cause);
  });

  it("rejects with a defect as thrown", async () => {
    const defect = new Error("bug");
    await expect(runAction(Effect.die(defect))).rejects.toBe(defect);
  });
});
