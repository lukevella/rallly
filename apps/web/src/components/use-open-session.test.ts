import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useOpenSession } from "./use-open-session";

test("a session stays current while the dialog stays open", () => {
  const { result } = renderHook(({ open }) => useOpenSession(open), {
    initialProps: { open: true },
  });
  const session = result.current();
  expect(session.isCurrent()).toBe(true);
});

test("a session stays current when the dialog only closes", () => {
  const { result, rerender } = renderHook(({ open }) => useOpenSession(open), {
    initialProps: { open: true },
  });
  const session = result.current();
  act(() => rerender({ open: false }));
  expect(session.isCurrent()).toBe(true);
});

test("a session ends when the dialog closes and opens again", () => {
  const { result, rerender } = renderHook(({ open }) => useOpenSession(open), {
    initialProps: { open: true },
  });
  const session = result.current();
  act(() => rerender({ open: false }));
  act(() => rerender({ open: true }));
  expect(session.isCurrent()).toBe(false);
  expect(result.current().isCurrent()).toBe(true);
});
