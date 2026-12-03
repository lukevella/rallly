import { cn } from "@rallly/ui";

/**
 * A small ring filled to how much of a limit is used: amber when close, red
 * once it's reached.
 */
export function UsageDonut({
  value,
  isAtLimit,
  isNearLimit = false,
  className,
}: {
  /** The share used, from 0 to 1. */
  value: number;
  isAtLimit: boolean;
  isNearLimit?: boolean;
  className?: string;
}) {
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn("size-4 shrink-0 -rotate-90", className)}
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth="2.5"
        className="stroke-gray-100 dark:stroke-gray-800"
      />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - Math.min(Math.max(value, 0), 1))}
        className={cn(
          isAtLimit
            ? "stroke-destructive-solid"
            : isNearLimit
              ? "stroke-amber-500"
              : "stroke-green-500",
        )}
      />
    </svg>
  );
}
