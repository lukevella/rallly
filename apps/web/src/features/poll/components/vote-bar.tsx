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
  const available = yes + ifNeedBe;
  return (
    <StackedProgress
      aria-hidden="true"
      className={cn("flex h-1.5 gap-0.5 bg-transparent", className)}
    >
      {available > 0 ? (
        <StackedProgressFill
          value={total > 0 ? available / total : 0}
          className="shrink-0 gap-0.5"
        >
          {yes > 0 ? (
            <StackedProgressSegment
              value={yes / available}
              className="rounded-full bg-green-500"
            />
          ) : null}
          {ifNeedBe > 0 ? (
            <StackedProgressSegment className="grow rounded-full bg-amber-400" />
          ) : null}
        </StackedProgressFill>
      ) : null}
      {total > available ? (
        <div className="h-full grow rounded-full bg-foreground/10" />
      ) : null}
    </StackedProgress>
  );
}
