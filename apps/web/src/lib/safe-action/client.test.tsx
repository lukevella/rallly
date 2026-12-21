import { act, renderHook } from "@testing-library/react";
import type { SingleInputActionFn } from "next-safe-action/hooks";
import { beforeEach, expect, test, vi } from "vitest";
import { ActionFailedError, useSafeAction } from "./client";

const { toastError, invalidateBrowserQueries } = vi.hoisted(() => ({
  toastError: vi.fn(),
  invalidateBrowserQueries: vi.fn(),
}));

vi.mock("@rallly/ui/sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/lib/auth-client", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/query-client", () => ({ invalidateBrowserQueries }));
vi.mock("@/i18n/client", () => {
  const t = (_key: string, options: { defaultValue: string }) =>
    options.defaultValue;
  return { useTranslation: () => ({ t }) };
});

type Action = SingleInputActionFn<
  string,
  undefined,
  { _errors: string[] },
  string
>;

function renderAction(action: Action) {
  return renderHook(() => useSafeAction(action));
}

beforeEach(() => {
  toastError.mockClear();
  invalidateBrowserQueries.mockClear();
});

test("reports a server error by its code", async () => {
  const { result } = renderAction(async () => ({ serverError: "FORBIDDEN" }));
  await act(() => result.current.executeAsync());
  expect(toastError).toHaveBeenCalledWith(
    "You are not allowed to perform this action",
  );
  expect(invalidateBrowserQueries).not.toHaveBeenCalled();
});

test("offers to sign out on an invalid session", async () => {
  const { result } = renderAction(async () => ({
    serverError: "INVALID_SESSION",
  }));
  await act(() => result.current.executeAsync());
  expect(toastError).toHaveBeenCalledWith(
    "Your session is no longer valid",
    expect.objectContaining({
      id: "invalid-session",
      action: expect.objectContaining({ label: "Sign out" }),
    }),
  );
});

test("reports an action that throws as a network error", async () => {
  // useAction rethrows a thrown error from its transition on purpose, so it
  // also surfaces as an unhandled rejection.
  const ignore = () => {};
  process.on("unhandledRejection", ignore);
  const { result } = renderAction(() =>
    Promise.reject(new TypeError("Failed to fetch")),
  );
  await act(() => result.current.executeOrThrow().catch(() => {}));
  await new Promise((resolve) => setTimeout(resolve));
  process.off("unhandledRejection", ignore);
  expect(toastError).toHaveBeenCalledWith(
    "Unable to reach the server. Please check your connection and try again.",
    { id: "network-error" },
  );
});

test("stays quiet for validation errors", async () => {
  const { result } = renderAction(async () => ({
    validationErrors: { _errors: ["Invalid"] },
  }));
  await act(() =>
    expect(result.current.executeOrThrow()).rejects.toBeInstanceOf(
      ActionFailedError,
    ),
  );
  expect(toastError).not.toHaveBeenCalled();
  expect(invalidateBrowserQueries).not.toHaveBeenCalled();
});

test("stays quiet for a redirect", async () => {
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
    digest: "NEXT_REDIRECT;replace;/login;307;",
  });
  const { result } = renderAction(() => Promise.reject(redirect));
  await act(() => result.current.executeAsync().catch(() => {}));
  expect(toastError).not.toHaveBeenCalled();
});

test("refetches the tRPC queries after a success", async () => {
  const { result } = renderAction(async () => ({ data: "ok" }));
  await act(async () => {
    await expect(result.current.executeOrThrow()).resolves.toBe("ok");
  });
  expect(invalidateBrowserQueries).toHaveBeenCalledOnce();
  expect(toastError).not.toHaveBeenCalled();
});
