"use client";
import ModalProvider from "@/components/modal/modal-provider";
import { PollTimeZoneProvider, usePoll } from "@/features/poll/client";
import {
  OptionsProvider,
  PollContextProvider,
} from "@/features/poll/components/poll-context";

export const LegacyPollContextProvider = (props: React.PropsWithChildren) => {
  const poll = usePoll();

  if (!poll) {
    return null;
  }

  return (
    <PollTimeZoneProvider
      floating={poll.floating}
      displayTimeZone={poll.displayTimeZone}
    >
      <PollContextProvider poll={poll}>
        <ModalProvider>
          <OptionsProvider>{props.children}</OptionsProvider>
        </ModalProvider>
      </PollContextProvider>
    </PollTimeZoneProvider>
  );
};
