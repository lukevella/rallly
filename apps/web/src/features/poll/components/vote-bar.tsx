"use client";

import { cn } from "@rallly/ui";
import {
  StackedProgress,
  StackedProgressFill,
  StackedProgressSegment,
} from "@rallly/ui/stacked-progress";
import { useTranslation } from "@/i18n/client";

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
  const { t } = useTranslation();
  return (
    <StackedProgress
      role="img"
      aria-label={t("voteBarLabel", {
        defaultValue:
          "{yes} yes, {ifNeedBe} if need be, out of {total, plural, one {1 response} other {# responses}}",
        yes,
        ifNeedBe,
        total,
      })}
      className={cn("h-1.5", className)}
    >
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
