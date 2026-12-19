import { cn } from "@rallly/ui";
import { Skeleton } from "@rallly/ui/skeleton";

export function SettingsPage({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("mx-auto flex w-full max-w-3xl flex-col gap-6", className)}
    >
      {children}
    </div>
  );
}

export function SettingsPageHeader({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid auto-rows-min items-start gap-x-4 gap-y-1 has-data-[slot=settings-page-action]:grid-cols-1 has-data-[slot=settings-page-action]:sm:grid-cols-[1fr_auto]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsPageTitle({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <h1
      className={cn(
        "font-inter-display font-medium text-xl leading-snug tracking-[-0.01em]",
        className,
      )}
    >
      {children}
    </h1>
  );
}

export function SettingsPageDescription({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("text-muted-foreground text-sm", className)}>{children}</p>
  );
}

export function SettingsPageAction({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="settings-page-action"
      className={cn(
        "mt-3 flex shrink-0 items-center gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0 sm:self-center sm:justify-self-end",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsPageContent({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("flex flex-col gap-6", className)}>{children}</div>;
}

function SettingsSectionSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-6 rounded-2xl border border-card-border bg-card p-4">
      <div>
        <div className="flex h-6 items-center">
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="mt-0.5 flex h-5 items-center">
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </div>
      </div>
      <div className="space-y-4">
        {Array.from({ length: rows }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
          <Skeleton key={i} className="h-9 w-full rounded-control" />
        ))}
      </div>
    </div>
  );
}

/** The outline every settings page shares, while its content loads. */
export function SettingsPageSkeleton() {
  return (
    <div aria-hidden>
      <SettingsPage>
        <SettingsPageHeader>
          <div className="flex h-[1.5625rem] items-center">
            <Skeleton className="h-5 w-40" />
          </div>
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-72 max-w-full" />
          </div>
        </SettingsPageHeader>
        <SettingsPageContent>
          <div className="space-y-6">
            <SettingsSectionSkeleton rows={3} />
            <SettingsSectionSkeleton rows={1} />
          </div>
        </SettingsPageContent>
      </SettingsPage>
    </div>
  );
}
