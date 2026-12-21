// The layout every app page is built from: PageShell > PageHeader (PageColumn >
// PageTitle + PageToolbar) and PageContent (PageColumn > content).
// Every page starts with the same full width bar, so the title always sits at
// the same place on screen; a detail page puts its back link in the bar.
import { cn } from "@rallly/ui";
import { SidebarTrigger } from "@rallly/ui/sidebar";
import { Skeleton } from "@rallly/ui/skeleton";
import { ListFilterIcon, MenuIcon, SearchIcon } from "lucide-react";
import { PageScrollFrame } from "./page-scroll-frame";

// Opens the sidebar on small screens, at the trailing edge of the page title.
function MobileMenuButton() {
  return (
    <SidebarTrigger className="ml-auto size-9 shrink-0 md:hidden">
      <MenuIcon className="size-5" />
    </SidebarTrigger>
  );
}

// Fills the dashboard shell's main area. `nav` goes in the full width bar
// above the title (a back link); the bar is there on every page, empty or
// not, and sticks to the top of the viewport. Everything below it, title
// included, scrolls with the document.
export function PageShell({
  children,
  nav,
  navActions,
  menuInNav = false,
  className,
}: React.PropsWithChildren<{
  nav?: React.ReactNode;
  /** Controls at the right of the top bar, which stays put while scrolling. */
  navActions?: React.ReactNode;
  /**
   * Puts the mobile menu button at the right of the top bar instead of
   * after the title; the page's PageTitle then sets `showMenuButton={false}`.
   */
  menuInNav?: boolean;
  className?: string;
}>) {
  return (
    <div className={cn("flex flex-1 flex-col", className)}>
      <PageScrollFrame
        nav={nav}
        navActions={
          menuInNav ? (
            <>
              {navActions}
              <MobileMenuButton />
            </>
          ) : (
            navActions
          )
        }
      >
        {children}
      </PageScrollFrame>
    </div>
  );
}

export function PageHeader({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return <div className={cn("shrink-0 pt-2", className)}>{children}</div>;
}

// The page title, at the top of a centred column (PageColumn) with the
// toolbar below. `actions` are page-wide (not tied to the toolbar's list)
// and sit at the trailing edge, before the mobile menu button.
export function PageTitle({
  children,
  badge,
  actions,
  id,
  showMenuButton = true,
  wrap = false,
  className,
}: React.PropsWithChildren<{
  /** Sits right after the title, such as a status. */
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  id?: string;
  /** Off when the page puts the menu button in the top bar (`menuInNav`). */
  showMenuButton?: boolean;
  /** Wraps a long title onto more lines instead of truncating it. */
  wrap?: boolean;
  className?: string;
}>) {
  return (
    <div className={cn("flex min-h-9 items-center gap-2 px-4", className)}>
      <h1
        id={id}
        className={cn(
          "min-w-0 font-inter-display font-medium text-foreground text-xl leading-snug tracking-[-0.01em]",
          wrap ? "text-pretty break-words" : "truncate",
        )}
      >
        {children}
      </h1>
      {badge}
      {/* One trailing group, so the actions and the menu button share the
          free space instead of each pushing itself right */}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        {showMenuButton ? <MobileMenuButton /> : null}
      </div>
    </div>
  );
}

export function PageTitleSkeleton({
  showMenuButton = true,
}: {
  showMenuButton?: boolean;
}) {
  return (
    <div className="flex min-h-9 items-center gap-2 px-4">
      <Skeleton aria-hidden className="h-7 w-28" />
      {showMenuButton ? <MobileMenuButton /> : null}
    </div>
  );
}

// Placeholder for a toolbar holding a search input, tabs and a CTA.
// Wraps like PageToolbar: on small screens search and the CTA share the
// first row and the tabs take the full second row.
export function PageToolbarSkeleton({
  tabs = true,
  filter = false,
  action = false,
}: {
  tabs?: boolean;
  /** An icon button beside the search that opens a filter menu. */
  filter?: boolean;
  action?: boolean;
}) {
  return (
    <div
      aria-hidden
      className="flex flex-wrap items-center gap-x-2 gap-y-4 px-4 pt-6 pb-3"
    >
      <div className="flex min-w-40 flex-1 items-center gap-2 max-sm:order-first sm:min-w-48">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control border border-input bg-white px-3 dark:bg-input/30">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <Skeleton className="h-3.5 w-32" />
        </div>
        {filter ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-control border border-input bg-white dark:bg-input/30">
            <ListFilterIcon className="size-4 text-muted-foreground" />
          </div>
        ) : null}
      </div>
      {tabs ? (
        <div className="flex items-center gap-2 max-sm:w-full">
          <div className="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-control border border-input bg-muted p-0.5 dark:bg-gray-900">
            <div className="flex h-full items-center rounded-control-sm bg-card px-3 shadow-xs dark:bg-gray-800">
              <Skeleton className="h-3 w-10" />
            </div>
            {["a", "b"].map((key) => (
              <div key={key} className="flex h-full items-center px-3">
                <Skeleton className="h-3 w-12" />
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {action ? (
        <Skeleton className="h-9 w-28 rounded-control max-sm:order-first" />
      ) : null}
    </div>
  );
}

// Centres a page's header and content in a max-w-4xl column. Children bring
// their own px-4, so the gutter is 16px on small screens and 32px from md.
export function PageColumn({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return (
    <div className={cn("mx-auto w-full max-w-4xl md:px-4", className)}>
      {children}
    </div>
  );
}

export function PageActions({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return (
    <div className={cn("ml-auto flex shrink-0 items-center gap-2", className)}>
      {children}
    </div>
  );
}

export function PageToolbar({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-4 px-4 pt-4 pb-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageContent({
  children,
  className,
}: React.PropsWithChildren<{ className?: string }>) {
  return <div className={cn("flex-1", className)}>{children}</div>;
}
