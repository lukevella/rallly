import {
  ListCardSkeleton,
  PollPageSkeleton,
  SectionHeadingSkeleton,
} from "../components/poll-page-skeleton";

/** Results' outline: its heading over the list of dates. */
export default function Loading() {
  return (
    <PollPageSkeleton>
      <SectionHeadingSkeleton />
      <ListCardSkeleton rows={6} />
    </PollPageSkeleton>
  );
}
