import { Skeleton } from "@rallly/ui/skeleton";
import { DataListRoot, DataListRow } from "@/components/data-list";
import {
  PageColumn,
  PageContent,
  PageToolbarSkeleton,
} from "@/components/page";

export default function Loading() {
  return (
    <PageContent>
      <PageColumn className="pb-8">
        <PageToolbarSkeleton tabs={false} action />
        <DataListRoot aria-hidden className="grid-cols-[auto_minmax(0,1fr)]">
          {["a", "b", "c", "d", "e"].map((key) => (
            <DataListRow key={key}>
              <Skeleton className="size-4" />
              <Skeleton className="h-3.5 w-40" />
            </DataListRow>
          ))}
        </DataListRoot>
      </PageColumn>
    </PageContent>
  );
}
