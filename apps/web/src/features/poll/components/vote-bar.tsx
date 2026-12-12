import { cn } from "@rallly/ui";
import {
  StackedProgress,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";

/**
 * Yes and if need be as a share of `total`. Decorative: show it beside
 * something that names the same answers, such as the list of who said what.
 * Each piece grows by its count from a zero basis, so the gaps come out of
 * the track before it is shared and a single vote still shows.
 */
export function VoteBar({
  yes,
  ifNeedBe,
  total,
  className,
}: {
  yes: number;
  ifNeedBe: number;
  total: number;
  className?: string;
}) {
  const rest = total - yes - ifNeedBe;
  return (
    <StackedProgress
      aria-hidden="true"
      className={cn("flex h-1.5 gap-0.5 bg-transparent", className)}
    >
      {yes > 0 ? (
        <StackedProgressSegment
          className="min-w-1 basis-0 rounded-full bg-green-500"
          style={{ flexGrow: yes }}
        />
      ) : null}
      {ifNeedBe > 0 ? (
        <StackedProgressSegment
          className="min-w-1 basis-0 rounded-full bg-amber-400"
          style={{ flexGrow: ifNeedBe }}
        />
      ) : null}
      {rest > 0 ? (
        <div
          className="h-full min-w-1 basis-0 rounded-full bg-foreground/10"
          style={{ flexGrow: rest }}
        />
      ) : null}
    </StackedProgress>
  );
}
