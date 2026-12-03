import { cn } from "@rallly/ui";

const CENTER = 200;
const RADIUS = 160;

const meridians = [52, 100, 138];
const parallels = [-112, -58, 0, 58, 112];

const markers = [
  { x: 132, y: 168, time: "09:00", works: true },
  { x: 214, y: 132, time: "14:00", works: true },
  { x: 292, y: 214, time: "23:00", works: false },
];

/** Decorative wireframe globe with a few local times pinned to it */
export function GlobeGraphic({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      aria-hidden="true"
      focusable="false"
      className={cn("h-auto w-full", className)}
    >
      <defs>
        <clipPath id="globe-clip">
          <circle cx={CENTER} cy={CENTER} r={RADIUS} />
        </clipPath>
      </defs>
      <circle
        cx={CENTER}
        cy={CENTER}
        r={RADIUS}
        className="fill-gray-50 stroke-gray-200"
        strokeWidth={1.5}
      />
      <g
        clipPath="url(#globe-clip)"
        className="fill-none stroke-gray-200"
        strokeWidth={1.5}
      >
        <line
          x1={CENTER}
          y1={CENTER - RADIUS}
          x2={CENTER}
          y2={CENTER + RADIUS}
        />
        {meridians.map((rx) => (
          <ellipse key={rx} cx={CENTER} cy={CENTER} rx={rx} ry={RADIUS} />
        ))}
        {parallels.map((offset) => {
          const rx = Math.sqrt(RADIUS ** 2 - offset ** 2);
          return (
            <ellipse
              key={offset}
              cx={CENTER}
              cy={CENTER + offset}
              rx={rx}
              ry={rx * 0.14}
            />
          );
        })}
      </g>
      {markers.map(({ x, y, time, works }) => (
        <g key={time}>
          <circle
            cx={x}
            cy={y}
            r={6}
            strokeWidth={3}
            className={cn(
              "stroke-white",
              works ? "fill-green-600" : "fill-amber-400",
            )}
          />
          <rect
            x={x - 30}
            y={y - 42}
            width={60}
            height={26}
            rx={13}
            className="fill-white stroke-gray-200"
            strokeWidth={1}
          />
          <text
            x={x}
            y={y - 25}
            textAnchor="middle"
            className="fill-gray-700 font-medium text-[13px] tabular-nums"
          >
            {time}
          </text>
        </g>
      ))}
    </svg>
  );
}
