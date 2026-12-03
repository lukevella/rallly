import { cn } from "@rallly/ui";
import { DemoScreen } from "@/components/home/hero-demo/demo-frame";
import { ACCENT, ACCENT_EDGE } from "@/components/home/how-it-works/accent";

// Textless wireframes for the how to steps, drawn in the same vocabulary as
// the home page walkthrough: bars stand in for copy so they don't compete with
// the step text, and the accent gradient marks the one thing each step is
// about.

const Bar = ({ className }: { className?: string }) => (
  <div className={cn("h-1.5 rounded-full bg-gray-300", className)} />
);

export const AddCitiesIllustration = () => (
  <DemoScreen className="space-y-2 p-4">
    {[
      { name: "w-14", offset: "w-6" },
      { name: "w-10", offset: "w-7" },
      { name: "w-16", offset: "w-6" },
    ].map((row, index) => (
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: static wireframe rows
        key={index}
        className="flex items-center gap-2 rounded-md border border-gray-200 px-2 py-1.5"
      >
        <div className="size-3 shrink-0 rounded-full bg-gray-200" />
        <Bar className={row.name} />
        <div
          className={cn("ml-auto h-1.5 rounded-full bg-gray-200", row.offset)}
        />
      </div>
    ))}
    <div className="relative rounded-md bg-gray-200 p-px">
      <div className={cn("absolute inset-0 rounded-md", ACCENT_EDGE)} />
      <div className="relative flex items-center gap-2 rounded-[5px] bg-white px-2 py-1.5">
        <div className="relative size-3 shrink-0">
          <div
            className={cn(
              "absolute top-1/2 left-0 h-0.5 w-3 -translate-y-1/2 rounded-full",
              ACCENT,
            )}
          />
          <div
            className={cn(
              "absolute top-0 left-1/2 h-3 w-0.5 -translate-x-1/2 rounded-full",
              ACCENT,
            )}
          />
        </div>
        <div className="h-1.5 w-12 rounded-full bg-gray-200" />
      </div>
    </div>
  </DemoScreen>
);

const WEEKS = 4;
const START_OFFSET = 3;
const PICKED = 16;

export const PickDateIllustration = () => (
  <DemoScreen className="space-y-1.5 p-4">
    <div className="flex items-center justify-between">
      <Bar className="w-14" />
      <div className="flex gap-1.5">
        <div className="size-2 rounded-full bg-gray-200" />
        <div className="size-2 rounded-full bg-gray-200" />
      </div>
    </div>
    <div className="grid grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: weekday header cells are positional
          key={`head-${index}`}
          className="flex justify-center py-0.5"
        >
          <div className="h-1 w-2 rounded-full bg-gray-200" />
        </div>
      ))}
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
              "h-3.5 rounded",
              index === PICKED ? ACCENT : "bg-gray-100",
            )}
          />
        ),
      )}
    </div>
  </DemoScreen>
);

const HOURS = 12;
// Each city's working hours, as a run of cells shifted by its offset, so the
// overlap is the one column every row has dark.
const WORKING: [number, number][] = [
  [1, 7],
  [4, 10],
  [6, 12],
];
const SLOT = 6;

export const FindOverlapIllustration = () => (
  <DemoScreen className="p-4">
    <div className="relative space-y-2">
      {WORKING.map(([start, end], row) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static wireframe rows
          key={row}
          className="space-y-1"
        >
          <Bar className={["w-12", "w-9", "w-14"][row]} />
          <div className="grid grid-cols-12 gap-0.5">
            {Array.from({ length: HOURS }, (_, hour) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: hour cells are positional
                key={hour}
                className={cn(
                  "h-4 rounded-[3px]",
                  hour >= start && hour < end ? "bg-gray-300" : "bg-gray-100",
                )}
              />
            ))}
          </div>
        </div>
      ))}
      <div
        className="pointer-events-none absolute -top-1 -bottom-1 rounded-md p-px"
        style={{
          left: `calc(${SLOT / HOURS} * (100% + 2px) - 3px)`,
          width: `calc(${1 / HOURS} * (100% + 2px) + 4px)`,
        }}
      >
        <div className={cn("absolute inset-0 rounded-md", ACCENT_EDGE)} />
        <div
          className={cn("absolute inset-px rounded-[5px] opacity-15", ACCENT)}
        />
      </div>
    </div>
  </DemoScreen>
);

export const ShareTimesIllustration = () => (
  <DemoScreen className="space-y-3 p-4">
    <div className="space-y-2">
      <Bar className="w-28" />
      <div className="h-1.5 w-16 rounded-full bg-gray-200" />
    </div>
    <div className="space-y-2 border-gray-200/60 border-t pt-3">
      {["w-24", "w-20", "w-24"].map((width, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static wireframe rows
          key={index}
          className="flex items-center gap-2"
        >
          <div className="h-1.5 w-8 rounded-full bg-gray-300" />
          <div className={cn("h-1.5 rounded-full bg-gray-200", width)} />
        </div>
      ))}
    </div>
    <div className="flex justify-end gap-1.5 border-gray-200/60 border-t pt-3">
      <div className="h-6 w-12 rounded-md border border-gray-200" />
      <div className={cn("h-6 w-14 rounded-md", ACCENT)} />
    </div>
  </DemoScreen>
);
