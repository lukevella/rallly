import { useQuery } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { beforeEach, expect, test, vi } from "vitest";
import { QueryProvider } from "./query-provider";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("@rallly/ui/sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/lib/auth-client", () => ({ signOut: vi.fn() }));
vi.mock("@/i18n/client", () => ({
  useTranslation: () => ({
    t: (_key: string, options: { defaultValue: string }) =>
      options.defaultValue,
  }),
}));

function FailingQuery({ error }: { error: Error }) {
  const { isError } = useQuery({
    queryKey: ["failing"],
    queryFn: () => Promise.reject(error),
  });
  return isError ? "failed" : null;
}

async function failWith(error: Error) {
  const { findByText } = render(
    <QueryProvider>
      <FailingQuery error={error} />
    </QueryProvider>,
  );
  await findByText("failed");
}

beforeEach(() => {
  toastError.mockClear();
});

// The provider matches tRPC errors by name to keep the tRPC client out of
// public pages, so these use the real class.
test("reports a tRPC error by its code", async () => {
  await failWith(
    TRPCClientError.from({
      error: {
        message: "",
        code: -32003,
        data: { code: "FORBIDDEN", appError: null },
      },
    }),
  );
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledWith(
      "You are not allowed to perform this action",
    ),
  );
});

test("reports a tRPC request that never reached the server", async () => {
  await failWith(TRPCClientError.from(new TypeError("Failed to fetch")));
  expect(toastError).toHaveBeenCalledWith(
    "Unable to reach the server. Please check your connection and try again.",
    { id: "network-error" },
  );
});

test("stays quiet for a cancelled tRPC request", async () => {
  await failWith(
    TRPCClientError.from(new DOMException("Aborted", "AbortError")),
  );
  expect(toastError).not.toHaveBeenCalled();
});

test("stays quiet for a query error that is not from tRPC", async () => {
  await failWith(new Error("Other"));
  expect(toastError).not.toHaveBeenCalled();
});
