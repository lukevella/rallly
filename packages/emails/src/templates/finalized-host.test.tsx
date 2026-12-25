import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";
import { previewChrome } from "../components/preview-chrome";
import FinalizeHostEmail from "./finalized-host";

const baseProps = {
  title: "Team Meeting",
  name: "Jane Doe",
  pollUrl: "https://rallly.co/polls/abc",
  date: "Friday, 12 June 2026",
  time: "6:00 PM to 7:00 PM BST",
  attendees: [],
  chrome: previewChrome,
};

// Text only: styled components put inline styles on every tag.
async function renderText(
  invitedCount: number,
  googleCalendar?: "created" | "failed",
) {
  const html = await render(
    await FinalizeHostEmail({ ...baseProps, invitedCount, googleCalendar }),
  );
  return html.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
}

describe("FinalizeHostEmail", () => {
  it("doesn't claim participants were notified when no invites were sent", async () => {
    const text = await renderText(0);
    expect(text).toContain("We haven't sent calendar invites to participants.");
    expect(text).not.toContain("We've sent");
  });

  it("states how many participants were sent an invite", async () => {
    expect(await renderText(1)).toContain(
      "We've sent a calendar invite to 1 participant.",
    );
    expect(await renderText(3)).toContain(
      "We've sent calendar invites to 3 participants.",
    );
  });

  it("says Google sent the invites when the event is in the host's calendar", async () => {
    const text = await renderText(2, "created");
    expect(text).toContain(
      "The event is in your Google Calendar. Google has sent invites to 2 participants.",
    );
    expect(text).not.toContain("We've sent");
  });

  it("tells the host when the event couldn't be added to their calendar", async () => {
    const text = await renderText(2, "failed");
    expect(text).toContain(
      "We couldn't add this event to your Google Calendar.",
    );
    expect(text).toContain("We've sent calendar invites to 2 participants.");
  });
});
