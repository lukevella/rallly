import { cn } from "@rallly/ui";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";

/**
 * Yes and if need be as a share of `total`. Decorative: show it beside
 * something that names the same answers, such as the list of who said what.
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
  return (
    <StackedProgress aria-hidden="true" className={cn("h-1.5", className)}>
      <StackedProgressFill value={total > 0 ? (yes + ifNeedBe) / total : 0}>
        <StackedProgressSegment
          value={yes + ifNeedBe > 0 ? yes / (yes + ifNeedBe) : 0}
          className="bg-green-500"
        />
        <StackedProgressSegment className="grow bg-amber-400" />
      </StackedProgressFill>
    </StackedProgress>
  );
}
