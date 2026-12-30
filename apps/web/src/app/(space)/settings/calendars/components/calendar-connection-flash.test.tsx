import { Toaster, toast } from "@rallly/ui/sonner";
import type React from "react";
import { useTranslation } from "react-i18next";
import { ConferencingConnectionFlash } from "@/features/conferencing/components/conferencing-connection-flash";
import { setFlash } from "@/lib/flash/client";
import { OAUTH_FLASH_KEY } from "@/lib/oauth/constants";
import { fireEvent, render, screen, waitFor } from "@/test/test-utils";
import { CalendarConnectionFlash } from "./calendar-connection-flash";

const { capture, copy } = vi.hoisted(() => ({
  capture: vi.fn(),
  copy: vi.fn<(text: string) => boolean>(),
}));

vi.mock("@rallly/posthog/client", () => ({ posthog: { capture } }));
vi.mock("copy-to-clipboard", () => ({ default: copy }));

// jsdom has no matchMedia, which the toaster reads the theme from.
beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterAll(() => {
  vi.unstubAllGlobals();
});

// The app has its translations before the first render. Here they load late,
// which changes `t` and would show the toast twice.
function WhenTranslated({ children }: { children: React.ReactNode }) {
  const { ready } = useTranslation("app");
  return ready ? children : null;
}

describe.each([
  {
    Flash: CalendarConnectionFlash,
    category: "calendars",
    integration: "outlook-calendar",
  },
  {
    Flash: ConferencingConnectionFlash,
    category: "conferencing",
    integration: "microsoft-teams",
  },
])("approval link for $integration", ({ Flash, category, integration }) => {
  afterEach(() => {
    toast.dismiss();
    vi.clearAllMocks();
  });

  async function clickCopyLink() {
    setFlash(OAUTH_FLASH_KEY, `error:connection_failed:${integration}`);
    render(
      <>
        <WhenTranslated>
          <Flash />
        </WhenTranslated>
        <Toaster />
      </>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(copy).toHaveBeenCalledWith(
      expect.stringContaining(`/api/integrations/admin-consent/${integration}`),
    );
  }

  it("says the link was copied and records it", async () => {
    copy.mockReturnValue(true);
    await clickCopyLink();

    expect(await screen.findByText("Copied")).toBeInTheDocument();
    expect(capture).toHaveBeenCalledWith(
      `${category}:admin_consent_link_copy`,
      { integration },
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull(),
    );
  });

  it("keeps the link on offer when it could not be copied", async () => {
    copy.mockReturnValue(false);
    await clickCopyLink();

    expect(
      await screen.findByText("Couldn't copy the link. Try again."),
    ).toBeInTheDocument();
    // Longer than a dismissed toast takes to leave.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(
      screen.getByRole("button", { name: "Copy link" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Copied")).toBeNull();
    expect(capture).not.toHaveBeenCalled();
  });
});
