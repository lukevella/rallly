"use client";
import { isNavigationError } from "next-safe-action";
import type { SingleInputActionFn } from "next-safe-action/hooks";
import { useAction } from "next-safe-action/hooks";
import React from "react";
import { useErrorToast } from "@/lib/errors/error-toast";
import type { ClientQuery } from "@/lib/query-client";
import { invalidateBrowserQueries } from "@/lib/query-client";

// next-safe-action does not export its schema type; this is the bound of
// useAction's Schema parameter.
type ActionSchema =
  Parameters<typeof useAction>[0] extends SingleInputActionFn<
    unknown,
    infer Schema,
    unknown,
    unknown
  >
    ? Schema
    : never;

/**
 * Rejection of `executeOrThrow` when the action returned a server error or
 * validation errors. The server error has already been reported in a toast.
 */
export class ActionFailedError extends Error {
  serverError: unknown;
  validationErrors: unknown;
  constructor({
    serverError,
    validationErrors,
  }: {
    serverError?: unknown;
    validationErrors?: unknown;
  }) {
    super(
      serverError !== undefined
        ? "Action failed with a server error"
        : "Action failed with validation errors",
    );
    this.name = "ActionFailedError";
    this.serverError = serverError;
    this.validationErrors = validationErrors;
  }
}

export function isActionFailedError(
  error: unknown,
): error is ActionFailedError {
  return error instanceof ActionFailedError;
}

/**
 * `useAction` from next-safe-action with the app's error reporting:
 *
 * - a server error code shows its toast (`useErrorToast`);
 * - an action that throws shows the network error toast: it never got a
 *   usable response;
 * - validation errors and navigation (`redirect()`, `notFound()`) are
 *   silent: the form that sent the input reports the first, Next.js
 *   handles the second.
 *
 * Reporting happens when the request settles, so the toast shows even when
 * the component unmounted meanwhile (a dialog that closed).
 * `invalidates` names the client queries that show data the action writes.
 * They are refetched after it succeeds, also when it ends in a redirect.
 * Nothing else is: server rendered data updates through `refresh()` in the
 * action. Leave out queries for a resource the action removes, since they
 * would fail with NOT_FOUND. The list is read once, on mount.
 *
 * The rule for call sites: react to an action in the event handler that
 * starts it, after `await executeOrThrow(...)` (or `executeAsync`). The hook
 * takes no callbacks on purpose. `useAction` runs callbacks from an effect,
 * so they never run once the component has unmounted, and an action's
 * refresh often unmounts the component that started it. Use `execute` only
 * when nothing reacts to the result.
 *
 * `executeOrThrow` resolves with the action's data and rejects with
 * `ActionFailedError` (a server error or validation errors) or the thrown
 * error. The error toast has already shown by then. Catch the rejection in
 * every handler: an uncaught one is an unhandled rejection. A dialog that
 * closes itself after its action ignores close requests while the action
 * is pending (`DialogPending`), so the result cannot close or clear a later
 * opening. An `AlertDialog` closes at once instead and shows progress
 * with `toast.promise(executeOrThrow(...), { loading, success })`. Leave out
 * `error` there: the loading toast then goes away on a rejection, whose error
 * toast this hook has already shown. Disable its confirm button while the
 * action is pending, so a second click or a later opening can't repeat it.
 */
export function useSafeAction<
  ServerError,
  Schema extends ActionSchema,
  ShapedErrors,
  Data,
>(
  action: SingleInputActionFn<ServerError, Schema, ShapedErrors, Data>,
  { invalidates = [] }: { invalidates?: readonly ClientQuery[] } = {},
) {
  const { showErrorToast, showNetworkErrorToast } = useErrorToast();

  // Kept from the first render, so an inline array does not give `execute` a
  // new identity on every render.
  const [queries] = React.useState(invalidates);

  const reportedAction = React.useCallback<typeof action>(
    async (input) => {
      let result: Awaited<ReturnType<typeof action>>;
      try {
        result = await action(input);
      } catch (error) {
        if (isNavigationError(error)) {
          invalidateBrowserQueries(queries);
        } else {
          showNetworkErrorToast();
        }
        throw error;
      }
      if (result?.serverError !== undefined) {
        showErrorToast(
          typeof result.serverError === "string"
            ? result.serverError
            : undefined,
        );
      } else if (result?.validationErrors === undefined) {
        invalidateBrowserQueries(queries);
      }
      return result;
    },
    [action, queries, showErrorToast, showNetworkErrorToast],
  );

  const handle = useAction(reportedAction);
  const { executeAsync } = handle;

  const executeOrThrow = React.useCallback(
    async (input: Parameters<typeof executeAsync>[0]) => {
      const result = await executeAsync(input);
      if (
        result?.serverError !== undefined ||
        result?.validationErrors !== undefined
      ) {
        throw new ActionFailedError({
          serverError: result.serverError,
          validationErrors: result.validationErrors,
        });
      }
      return result?.data as Data;
    },
    [executeAsync],
  );

  return { ...handle, executeOrThrow };
}
