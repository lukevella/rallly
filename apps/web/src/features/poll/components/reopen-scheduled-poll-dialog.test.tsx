import { useDialog } from "@rallly/ui/dialog";
import { Toaster } from "@rallly/ui/sonner";
import { act, render as renderBare } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import { reopenPollAction } from "@/features/poll/actions";
import { I18nProvider } from "@/i18n/client";
import { getOptions } from "@/i18n/settings";
import { render, screen, waitFor } from "@/test/test-utils";
import { ReopenScheduledPollDialog } from "./reopen-scheduled-poll-dialog";

vi.mock("@/features/poll/actions", () => ({ reopenPollAction: vi.fn() }));

const space = vi.hoisted(() => ({ sendsParticipantEmails: true }));
vi.mock("@/features/space/client", () => ({
  useSpace: () => ({ data: space }),
}));

// Sonner reads the color scheme, which jsdom has no answer for.
vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
}));

afterEach(() => {
  vi.unstubAllEnvs();
  space.sendsParticipantEmails = true;
});

function Page({ eventId = "event-1" }: { eventId?: string | null }) {
  const dialog = useDialog();
  return (
    <>
      <button type="button" {...dialog.triggerProps}>
        Open
      </button>
      <ReopenScheduledPollDialog
        pollId="poll-1"
        eventId={eventId}
        {...dialog.dialogProps}
      />
    </>
  );
}

async function reopenTwice(result: object) {
  let settle: (result: object) => void = () => {};
  vi.mocked(reopenPollAction).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve as typeof settle;
      }),
  );
  render(
    <>
      <Page />
      <Toaster />
    </>,
  );
  const open = () =>
    userEvent.click(screen.getByRole("button", { name: "Open" }));
  const expectClosed = () =>
    waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );

  await open();
  await userEvent.click(screen.getByRole("button", { name: "Reopen poll" }));
  await expectClosed();

  await open();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  await act(async () => settle(result));
  await expectClosed();
}

it("says that the guests are notified", async () => {
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(screen.getByText(/its guests will be notified/)).toBeInTheDocument();
});

it("doesn't mention an event when the poll's event was already canceled", async () => {
  render(<Page eventId={null} />);
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(
    screen.getByText(
      "Participants will be able to change their responses again.",
    ),
  ).toBeInTheDocument();
});

it("says that Rallly emails nobody in a space that sends its own emails", async () => {
  space.sendsParticipantEmails = false;
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(screen.getByText(/Rallly won't email its guests/)).toBeInTheDocument();
  expect(screen.queryByText(/will be notified/)).not.toBeInTheDocument();
});

it("closes a confirmation opened again while the poll was reopening", async () => {
  await reopenTwice({ data: { ok: true } });

  expect(await screen.findByText("Poll reopened")).toBeInTheDocument();
  expect(reopenPollAction).toHaveBeenCalledWith(
    expect.objectContaining({ eventId: "event-1" }),
  );
});

it("closes it and reports the change when the poll was changed", async () => {
  await reopenTwice({ serverError: "POLL_CHANGED" });

  expect(
    await screen.findByText(/This poll was changed since you opened it/),
  ).toBeInTheDocument();
});

// The root layout mounts the toaster outside the translation providers, where
// react-i18next falls back to whichever instance was created last.
it.each([
  "development",
  "production",
])("translates its toasts when the global instance lacks the app namespace (%s)", async (env) => {
  vi.stubEnv("NODE_ENV", env);
  let settle: (result: object) => void = () => {};
  vi.mocked(reopenPollAction).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve as typeof settle;
      }),
  );
  const resources = {
    de: {
      app: {
        reopenPoll: "Umfrage wieder öffnen",
        loading: "Wird geladen...",
        pollReopened: "Umfrage wieder geöffnet",
      },
      invite: {},
    },
  };
  renderBare(
    <>
      <Toaster />
      <I18nProvider locale="de" resources={resources}>
        <Page />
      </I18nProvider>
    </>,
  );
  createInstance()
    .use(initReactI18next)
    .init({
      ...getOptions("de", "invite"),
      resources: { de: { invite: {} } },
    });

  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  await userEvent.click(
    screen.getByRole("button", { name: "Umfrage wieder öffnen" }),
  );
  expect(await screen.findByText("Wird geladen...")).toBeInTheDocument();

  await act(async () => settle({ data: { ok: true } }));
  expect(
    await screen.findByText("Umfrage wieder geöffnet"),
  ).toBeInTheDocument();
});
