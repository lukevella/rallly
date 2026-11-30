"use client";

import { cn } from "@rallly/ui";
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
  const width = (count: number, of: number) =>
    of > 0 ? `${(count / of) * 100}%` : "0%";
  return (
    <div
      role="img"
      aria-label={t("voteBarLabel", {
        defaultValue:
          "{yes} yes, {ifNeedBe} if need be, out of {total, plural, one {1 response} other {# responses}}",
        yes,
        ifNeedBe,
        total,
      })}
      className={cn("h-1.5 overflow-hidden rounded-sm bg-muted", className)}
    >
      {/* The fill is its own rounded bar, so its end is round wherever it stops. */}
      <div
        className="flex h-full overflow-hidden rounded-sm"
        style={{ width: width(yes + ifNeedBe, total) }}
      >
        <div
          className="h-full bg-green-500"
          style={{ width: width(yes, yes + ifNeedBe) }}
        />
        <div className="h-full grow bg-amber-400" />
      </div>
    </div>
  );
}
