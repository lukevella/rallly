/**
 * The brand (a space, or the instance under white label) and the event
 * stacked as one block, heading the sidebar. The icon stays 48px, the least
 * most logos need to read.
 */
export function EventLockup({
  icon,
  name,
  title,
}: {
  /** The brand's icon, sized by the caller. */
  icon: React.ReactNode;
  name: string;
  title: string;
}) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      {/* The name is right below it, so the icon would only say it twice. */}
      <span aria-hidden="true" className="flex shrink-0">
        {icon}
      </span>
      <p className="max-w-full truncate text-muted-foreground text-sm">
        {name}
      </p>
      <h1 className="text-balance font-inter-display font-medium text-2xl tracking-[-0.01em]">
        {title}
      </h1>
    </div>
  );
}
