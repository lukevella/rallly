"use client";

import * as React from "react";
import VoteIcon from "@/features/poll/components/vote-icon";
import { Trans, useTranslation } from "@/i18n/client";

/** The answers a viewer can give, each with the mark it shows on a row. */
export function BallotResponseOptions({
  allowTentativeVotes,
}: {
  allowTentativeVotes: boolean;
}) {
  const { t } = useTranslation("invite");
  const headingId = React.useId();
  const options = [
    { type: "yes" as const, label: t("yes", { defaultValue: "Yes" }) },
    ...(allowTentativeVotes
      ? [
          {
            type: "ifNeedBe" as const,
            label: t("ifNeedBe", { defaultValue: "If need be" }),
          },
        ]
      : []),
    { type: "no" as const, label: t("no", { defaultValue: "No" }) },
  ];

  return (
    // Fixed labels: readable in session replays
    <div data-replay-unmask="">
      <h2 id={headingId} className="font-normal text-muted-foreground text-sm">
        <Trans
          ns="invite"
          i18nKey="responseOptions"
          defaults="Response options"
        />
      </h2>
      <ul
        aria-labelledby={headingId}
        className="mt-1 flex gap-x-4 gap-y-1.5 text-sm max-lg:flex-wrap lg:flex-col"
      >
        {options.map(({ type, label }) => (
          <li key={type} className="flex items-center gap-2">
            <span aria-hidden="true" className="flex">
              <VoteIcon type={type} />
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
