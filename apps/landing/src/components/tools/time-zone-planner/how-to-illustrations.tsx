import { cn } from "@rallly/ui";
import {
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  LinkIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import { DemoScreen } from "@/components/home/hero-demo/demo-frame";
import GoogleCalendarIcon from "./google-calendar.svg";

// Textless wireframes of the planner's own pieces, one per how to step. They
// reuse the planner's shapes, tones and icons so each step points at
// something the reader can find in the tool above, while bars stand in for
// copy so they don't compete with the step text.

const Bar = ({ className }: { className?: string }) => (
  <div className={cn("h-1.5 shrink-0 rounded-full bg-gray-300", className)} />
);

const Chip = ({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) => (
  <div
    className={cn(
      "flex h-6 items-center gap-1.5 rounded-full bg-gray-100 px-2.5 text-gray-500",
      className,
    )}
  >
    {children}
  </div>
);

// The same bands as the planner rows: working hours, shoulder hours, night
function cellTone(hour: number) {
  if (hour >= 9 && hour < 17) {
    return "bg-gray-200";
  }
  if (hour >= 7 && hour < 22) {
    return "bg-gray-100";
  }
  return "bg-gray-50";
}

// The planner header with the add city picker open: a search field over a
// list of cities and their offsets, the one under the pointer highlighted.
export const AddCitiesIllustration = () => (
  <DemoScreen className="w-full p-4">
    <div className="flex items-center justify-between">
      <Bar className="w-14 bg-gray-400" />
      <Chip className="ring-2 ring-primary/40">
        <PlusIcon className="size-3" />
        <Bar className="w-10 bg-gray-400" />
      </Chip>
    </div>
    <div className="mt-1.5 ml-auto w-4/5 overflow-hidden rounded-lg border bg-white shadow-md">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <SearchIcon className="size-3 text-gray-400" />
        <Bar className="w-8 bg-gray-400" />
        <div className="h-3 w-px bg-gray-400" />
      </div>
      <div className="p-1">
        {[
          { name: "w-14", offset: "w-8" },
          { name: "w-20", offset: "w-9" },
          { name: "w-12", offset: "w-8" },
        ].map((row, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: static wireframe rows
            key={index}
            className={cn(
              "flex items-center justify-between gap-3 rounded-md px-2 py-1.5",
              index === 1 && "bg-gray-100",
            )}
          >
            <Bar className={row.name} />
            <div className={cn("h-1.5 rounded-full bg-gray-200", row.offset)} />
          </div>
        ))}
      </div>
    </div>
  </DemoScreen>
);

const WEEKS = 5;
const START_OFFSET = 2;
const PICKED = 18;

// The planner toolbar with the date picker open under the date chip.
export const PickDateIllustration = () => (
  <DemoScreen className="w-full p-4">
    <div className="flex gap-1.5">
      <Chip className="ring-2 ring-primary/40">
        <CalendarIcon className="size-3" />
        <Bar className="w-10 bg-gray-400" />
      </Chip>
      <Chip>
        <Bar className="w-8 bg-gray-400" />
        <ChevronDownIcon className="size-3" />
      </Chip>
      <Chip>
        <Bar className="w-4 bg-gray-400" />
        <ChevronDownIcon className="size-3" />
      </Chip>
    </div>
    <div className="mt-1.5 w-3/5 space-y-1.5 rounded-lg border bg-white p-2.5 shadow-md">
      <div className="flex items-center justify-between">
        <Bar className="w-12" />
        <div className="flex gap-1.5">
          <div className="size-2 rounded-full bg-gray-200" />
          <div className="size-2 rounded-full bg-gray-200" />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: WEEKS * 7 }, (_, index) =>
          index < START_OFFSET ? (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: calendar cells are positional
              key={index}
            />
          ) : (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: calendar cells are positional
              key={index}
              className={cn(
                "aspect-square rounded-full",
                index === PICKED ? "bg-primary" : "bg-gray-100",
              )}
            />
          ),
        )}
      </div>
    </div>
  </DemoScreen>
);

// Three planner rows, each offset from the first, with the slot sitting on
// the hours every city has inside the working day.
const OFFSETS = [0, -5, 1];
const FIRST_HOUR = 6;
const HOURS = 14;
const SLOT = 8;

export const FindOverlapIllustration = () => (
  <DemoScreen className="w-full space-y-3 p-4">
    {OFFSETS.map((offset, row) => (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: static wireframe rows
        key={row}
      >
        <div className="mb-1.5 flex items-end justify-between">
          <div className="space-y-1">
            <Bar className={["w-12", "w-14", "w-10"][row]} />
            <div className="h-1 w-6 rounded-full bg-gray-200" />
          </div>
          <div className="flex items-center gap-1">
            <div className="size-1.5 rounded-full bg-green-600" />
            <div className="h-2.5 w-8 rounded-full bg-gray-400" />
          </div>
        </div>
        <div className="relative flex h-5 gap-px">
          {Array.from({ length: HOURS }, (_, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: hour cells are positional
              key={index}
              className={cn(
                "flex-1 rounded-[2px]",
                cellTone((FIRST_HOUR + index + offset + 24) % 24),
              )}
            />
          ))}
          <div
            className="absolute inset-y-0 rounded-[3px] bg-green-600/10 ring-[1.5px] ring-green-600 ring-inset"
            style={{
              left: `${(SLOT / HOURS) * 100}%`,
              width: `${(1 / HOURS) * 100}%`,
            }}
          />
        </div>
      </div>
    ))}
  </DemoScreen>
);

// The planner footer: the summary line and the share actions, with the copy
// button showing its confirmation.
const Action = ({
  icon,
  className,
  bar,
}: {
  icon: React.ReactNode;
  className?: string;
  bar: string;
}) => (
  <div
    className={cn(
      "flex h-7 items-center justify-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 text-gray-500 shadow-xs",
      className,
    )}
  >
    {icon}
    <Bar className={bar} />
  </div>
);

export const ShareTimesIllustration = () => (
  <DemoScreen className="w-full space-y-3 p-4">
    <div className="flex items-center gap-1.5">
      <div className="size-1.5 rounded-full bg-green-600" />
      <Bar className="w-24" />
    </div>
    <div className="grid grid-cols-2 gap-1.5 border-gray-200/60 border-t pt-3">
      <Action icon={<LinkIcon className="size-3" />} bar="w-8" />
      <Action
        icon={<CheckIcon className="size-3 text-green-600" />}
        bar="w-9"
        className="ring-2 ring-green-600/20"
      />
      <Action
        icon={<GoogleCalendarIcon className="size-3" />}
        bar="w-20"
        className="col-span-2"
      />
      <Action
        icon={<DownloadIcon className="size-3" />}
        bar="w-16"
        className="col-span-2"
      />
    </div>
  </DemoScreen>
);
