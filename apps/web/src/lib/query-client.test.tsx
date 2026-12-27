import { useQuery } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { SingleInputActionFn } from "next-safe-action/hooks";
import { beforeEach, expect, test, vi } from "vitest";
import { useSafeAction } from "@/lib/safe-action/client";
import { trpc } from "@/trpc/client";
import type { ClientQuery } from "./query-client";
import { invalidateBrowserQueries } from "./query-client";
import { QueryProvider } from "./query-provider";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("@rallly/ui/sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/lib/auth-client", () => ({ signOut: vi.fn() }));
vi.mock("@/i18n/client", () => {
  const t = (_key: string, options: { defaultValue: string }) =>
    options.defaultValue;
  return { useTranslation: () => ({ t }) };
});

const invitesKey = getQueryKey(
  trpc.polls.invites.list,
  { pollId: "poll" },
  "query",
);
const searchKey = getQueryKey(trpc.search.index, { spaceId: "space" }, "query");

const fetchInvites = vi.fn();
const fetchSearch = vi.fn();
let deletePoll: () => Promise<unknown>;

const deletePollAction: SingleInputActionFn<
  string,
  undefined,
  { _errors: string[] },
  string
> = async () => ({ data: "deleted" });

// Stands in for a page of a poll that stays mounted after the poll is deleted
function PollPage() {
  const invites = useQuery({ queryKey: invitesKey, queryFn: fetchInvites });
  const search = useQuery({ queryKey: searchKey, queryFn: fetchSearch });
  const action = useSafeAction(deletePollAction, { invalidates: ["search"] });
  deletePoll = () => action.executeOrThrow();
  return invites.isSuccess && search.isSuccess ? "loaded" : null;
}

beforeEach(async () => {
  toastError.mockClear();
  fetchInvites.mockReset().mockResolvedValue([]);
  fetchSearch.mockReset().mockResolvedValue([]);
  const { findByText } = render(
    <QueryProvider>
      <PollPage />
    </QueryProvider>,
  );
  await findByText("loaded");
});

test("matches the query keys tRPC generates", () => {
  const keys: Record<ClientQuery, readonly unknown[]> = {
    eventTypes: getQueryKey(trpc.eventTypes),
    "polls.invites": getQueryKey(trpc.polls.invites),
    "polls.invites.suggestions": getQueryKey(trpc.polls.invites.suggestions),
    search: getQueryKey(trpc.search),
  };
  for (const [query, key] of Object.entries(keys)) {
    expect(key).toEqual([query.split(".")]);
  }
});

test("a router path refetches the queries under it and no others", async () => {
  await act(async () => invalidateBrowserQueries(["polls.invites"]));
  await waitFor(() => expect(fetchInvites).toHaveBeenCalledTimes(2));
  expect(fetchSearch).toHaveBeenCalledOnce();
});

test("deleting the resource on screen without a redirect raises no toast", async () => {
  fetchInvites.mockRejectedValue(
    TRPCClientError.from({
      error: {
        message: "",
        code: -32004,
        data: { code: "NOT_FOUND", appError: null },
      },
    }),
  );
  await act(() => deletePoll());
  await waitFor(() => expect(fetchSearch).toHaveBeenCalledTimes(2));
  expect(fetchInvites).toHaveBeenCalledOnce();
  expect(toastError).not.toHaveBeenCalled();
});
