"use client";
import { isNavigationError } from "next-safe-action";
import type {
  HookBaseOptions,
  SingleInputActionFn,
} from "next-safe-action/hooks";
import { useAction } from "next-safe-action/hooks";
import React from "react";
import { useErrorToast } from "@/lib/errors/error-toast";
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
 * Reporting happens when the request settles, not in a callback, so the
 * toast shows even when the component unmounted meanwhile (a dialog that
 * closed). After a successful action the tRPC queries of the space routes,
 * if mounted, are refetched, since the action may have changed what they
 * show.
 *
 * Besides what `useAction` returns, `executeOrThrow` resolves with the
 * action's data and rejects with `ActionFailedError` (or the thrown error),
 * for callers that sequence steps with `await`.
 *
 * A thrown error also surfaces as an unhandled rejection: `useAction`
 * (8.6) rethrows it from its transition, and nothing here can catch that
 * chain. Kept on purpose. Stopping it means returning the error as a value,
 * which `useAction` counts as a success (`onSuccess`, `hasSucceeded`), or
 * replacing `useAction`. Sentry's `ignoreErrors` drops the network errors;
 * what remains (an unexpected response from the server) is worth a report.
 */
export function useSafeAction<
  ServerError,
  Schema extends ActionSchema,
  ShapedErrors,
  Data,
>(
  action: SingleInputActionFn<ServerError, Schema, ShapedErrors, Data>,
  options?: HookBaseOptions<ServerError, Schema, ShapedErrors, Data>,
) {
  const { showErrorToast, showNetworkErrorToast } = useErrorToast();

  const reportedAction = React.useCallback<typeof action>(
    async (input) => {
      let result: Awaited<ReturnType<typeof action>>;
      try {
        result = await action(input);
      } catch (error) {
        if (!isNavigationError(error)) {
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
        invalidateBrowserQueries();
      }
      return result;
    },
    [action, showErrorToast, showNetworkErrorToast],
  );

  const handle = useAction(reportedAction, options);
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
