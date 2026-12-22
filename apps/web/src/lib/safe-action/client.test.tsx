import { act, renderHook, waitFor } from "@testing-library/react";
import type { SingleInputActionFn } from "next-safe-action/hooks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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

function renderAction(
  action: Action,
  options?: Parameters<
    typeof useSafeAction<string, undefined, { _errors: string[] }, string>
  >[1],
) {
  return renderHook(() => useSafeAction(action, options));
}

// Every rejection nobody handled during a test. A failed request must reach
// the caller only through the hook's state, onError and executeAsync.
const unhandledRejections: unknown[] = [];
const recordUnhandledRejection = (reason: unknown) => {
  unhandledRejections.push(reason);
};

beforeEach(() => {
  toastError.mockClear();
  invalidateBrowserQueries.mockClear();
  unhandledRejections.length = 0;
  process.on("unhandledRejection", recordUnhandledRejection);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandledRejection);
});

// Unhandled rejections are reported after the microtask queue drains.
const flushUnhandledRejections = () =>
  new Promise((resolve) => setTimeout(resolve));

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

test("reports a rejected execute through onError, not an unhandled rejection", async () => {
  const failure = new TypeError("Failed to fetch");
  const onError = vi.fn();
  const { result } = renderAction(() => Promise.reject(failure), { onError });
  act(() => result.current.execute());
  await waitFor(() => expect(onError).toHaveBeenCalledOnce());
  await flushUnhandledRejections();

  expect(onError).toHaveBeenCalledWith(
    expect.objectContaining({
      error: expect.objectContaining({ thrownError: failure }),
    }),
  );
  expect(result.current.hasErrored).toBe(true);
  expect(toastError).toHaveBeenCalledWith(
    "Unable to reach the server. Please check your connection and try again.",
    { id: "network-error" },
  );
  expect(unhandledRejections).toEqual([]);
});

test("rejects executeOrThrow with the thrown error, and nothing else", async () => {
  const failure = new TypeError("Failed to fetch");
  const onError = vi.fn();
  const { result } = renderAction(() => Promise.reject(failure), { onError });
  await act(() =>
    expect(result.current.executeOrThrow()).rejects.toBe(failure),
  );
  await waitFor(() => expect(onError).toHaveBeenCalledOnce());
  await flushUnhandledRejections();

  expect(toastError).toHaveBeenCalledOnce();
  expect(toastError).toHaveBeenCalledWith(
    "Unable to reach the server. Please check your connection and try again.",
    { id: "network-error" },
  );
  expect(unhandledRejections).toEqual([]);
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
