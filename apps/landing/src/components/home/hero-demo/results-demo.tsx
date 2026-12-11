import { cn } from "@rallly/ui";
import { Avatar, AvatarFallback } from "@rallly/ui/avatar";
import {
  ChevronDownIcon,
  ChevronsLeftIcon,
  ListIcon,
  MessageSquareTextIcon,
  StarIcon,
  Table2Icon,
} from "lucide-react";
import type { DemoVote } from "./demo-data";
import { VoteIcon } from "./vote-icon";

export type ResultsDemoOption = {
  id: string;
  month: string;
  weekday: string;
  day: string;
  time: string;
};

export type ResultsDemoParticipant = {
  name: string;
  initials: string;
  votes: DemoVote[];
  hasNote: boolean;
};

export type ResultsDemoLabels = {
  responseCount: string;
  sortPopularity: string;
  sortDate: string;
};

const cellTint = {
  yes: "bg-green-50",
  ifNeedBe: "bg-amber-50",
};

// A still of the results card from the poll page in table view.
export function ResultsDemo({
  options,
  participants,
  labels,
}: {
  options: ResultsDemoOption[];
  participants: ResultsDemoParticipant[];
  labels: ResultsDemoLabels;
}) {
  const available = options.map((_, index) =>
    participants.reduce(
      (count, participant) =>
        participant.votes[index] === "no" ? count : count + 1,
      0,
    ),
  );
  const best = Math.max(...available);
  const months = groupMonths(options);

  return (
    <div className="overflow-clip rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-4 border-gray-200 border-b px-5 py-3">
        <div className="font-medium text-gray-900 text-sm">
          {labels.responseCount}
        </div>
        <div className="flex items-center gap-2">
          <span className="flex gap-0.5 rounded-lg bg-gray-100 p-0.5">
            <span className="flex size-7 items-center justify-center rounded-md text-gray-500">
              <ListIcon className="size-4" />
            </span>
            <span className="flex size-7 items-center justify-center rounded-md bg-white text-gray-900 shadow-xs">
              <Table2Icon className="size-4" />
            </span>
          </span>
          <span className="flex gap-0.5 rounded-lg bg-gray-100 p-0.5 text-sm">
            <span className="rounded-md bg-white px-3 py-1 text-gray-900 shadow-xs">
              {labels.sortPopularity}
            </span>
            <span className="px-3 py-1 text-gray-500">{labels.sortDate}</span>
          </span>
        </div>
      </div>
      <table className="w-full border-separate border-spacing-0 text-sm [&_tbody_tr:last-child>*]:border-b-0 [&_td]:border-gray-200 [&_th]:border-gray-200 [&_th]:font-normal">
        <thead>
          <tr>
            <th
              rowSpan={2}
              className="w-px border-r border-b bg-gray-50 px-3 pb-3 text-end align-bottom"
            >
              <span className="inline-flex size-8 items-center justify-center text-gray-900">
                <ChevronsLeftIcon className="size-4" />
              </span>
            </th>
            {months.map((month) => (
              <th
                key={month.id}
                colSpan={month.span}
                className="h-11 border-r border-b px-4 text-start text-gray-500 text-xs uppercase last:border-r-0"
              >
                {month.label}
              </th>
            ))}
          </tr>
          <tr>
            {options.map((option, index) => (
              <th
                key={option.id}
                className="border-r border-b px-4 py-3 text-center align-top last:border-r-0"
              >
                <span className="flex flex-col items-center gap-1">
                  <span className="grid grid-cols-[--spacing(5)_auto_--spacing(5)] items-center gap-1.5">
                    <span className="col-start-2 whitespace-nowrap">
                      <span className="text-gray-500">{option.weekday}</span>{" "}
                      <span className="font-medium text-gray-900 tabular-nums">
                        {option.day}
                      </span>
                    </span>
                    {available[index] === best ? (
                      <span className="inline-flex size-5 items-center justify-center justify-self-start rounded-md bg-amber-500/10 text-amber-500">
                        <StarIcon className="size-3" />
                      </span>
                    ) : null}
                  </span>
                  <span className="whitespace-nowrap text-gray-900 text-xs tabular-nums">
                    {option.time}
                  </span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {participants.map((participant) => (
            <tr key={participant.name}>
              <th className="w-48 max-w-48 border-r border-b bg-gray-50 px-5 py-3 text-start">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar size="sm" className="size-6" bordered={false}>
                    <AvatarFallback seed={participant.name}>
                      {participant.initials}
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 truncate text-gray-900">
                    {participant.name}
                  </span>
                  {participant.hasNote ? (
                    <MessageSquareTextIcon className="size-3.5 shrink-0 text-gray-500" />
                  ) : null}
                </span>
              </th>
              {options.map((option, index) => {
                const vote = participant.votes[index];
                return (
                  <td
                    key={option.id}
                    className="relative border-r border-b text-center last:border-r-0"
                  >
                    {vote !== "no" ? (
                      <span
                        className={cn("absolute inset-0.5", cellTint[vote])}
                      />
                    ) : null}
                    <span className="relative inline-flex">
                      <VoteIcon vote={vote} />
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th className="border-t border-r bg-gray-50" />
            {options.map((option, index) => (
              <td
                key={option.id}
                className="border-t border-r px-2 py-3 text-center last:border-r-0"
              >
                <span
                  className={cn(
                    "inline-flex h-8 items-center gap-2 px-2 tabular-nums",
                    available[index] === best
                      ? "text-gray-900"
                      : "text-gray-500",
                  )}
                >
                  <span>
                    {available[index]}
                    <span className="text-gray-500 text-xs">
                      /{participants.length}
                    </span>
                  </span>
                  <ChevronDownIcon className="size-3.5 opacity-60" />
                </span>
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

// Consecutive dates in the same month share a heading, as in the app.
function groupMonths(options: ResultsDemoOption[]) {
  return options.reduce<{ id: string; label: string; span: number }[]>(
    (groups, option) => {
      const last = groups.at(-1);
      if (last?.label === option.month) {
        last.span += 1;
      } else {
        groups.push({ id: option.id, label: option.month, span: 1 });
      }
      return groups;
    },
    [],
  );
}
