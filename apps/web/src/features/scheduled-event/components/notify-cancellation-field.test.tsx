import userEvent from "@testing-library/user-event";
import React from "react";
import { expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import { NotifyCancellationField } from "./notify-cancellation-field";

function Field({ alwaysNotifiesGuests }: { alwaysNotifiesGuests: boolean }) {
  const [checked, setChecked] = React.useState(true);
  return (
    <NotifyCancellationField
      alwaysNotifiesGuests={alwaysNotifiesGuests}
      checked={checked}
      onCheckedChange={setChecked}
    />
  );
}

const note = () => screen.queryByText(/Outlook will still email/);

it("says that Outlook emails the guests once the host chooses not to", async () => {
  render(<Field alwaysNotifiesGuests />);
  expect(note()).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("checkbox"));
  expect(note()).toBeInTheDocument();
});

it("says nothing for an event Rallly can cancel quietly", async () => {
  render(<Field alwaysNotifiesGuests={false} />);
  await userEvent.click(screen.getByRole("checkbox"));
  expect(note()).not.toBeInTheDocument();
});
