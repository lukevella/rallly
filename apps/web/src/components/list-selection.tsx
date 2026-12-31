"use client";

import { cn } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { Checkbox } from "@rallly/ui/checkbox";
import { ListChecksIcon, XIcon } from "lucide-react";
import { AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import React from "react";
import { useRequiredContext } from "@/components/use-required-context";
import { Trans, useTranslation } from "@/i18n/client";

/**
 * What is selected, in the shape a server action needs. "all" means every row
 * matching the list's search and filters, on every page, so the server
 * applies the filter itself instead of receiving every id.
 */
export type ListSelection =
  | { mode: "some"; ids: string[] }
  | { mode: "all"; excludedIds: string[] };

const emptySelection: ListSelection = { mode: "some", ids: [] };

function withId(ids: string[], id: string, included: boolean) {
  const others = ids.filter((other) => other !== id);
  return included ? [...others, id] : others;
}

type ListSelectionContextValue = {
  selection: ListSelection;
  isSelected: (id: string) => boolean;
  toggle: (id: string, selected: boolean) => void;
  selectAll: () => void;
  /** Deselects everything and moves focus to the list, since the bar closes. */
  clear: () => void;
  /** Deselects everything and leaves focus where it is. */
  reset: () => void;
  /** Drops a row that no longer exists, so it isn't counted. */
  forget: (id: string) => void;
  getCount: (total: number) => number;
  areaRef: React.RefObject<HTMLDivElement | null>;
};

const ListSelectionContext =
  React.createContext<ListSelectionContextValue | null>(null);
ListSelectionContext.displayName = "ListSelectionContext";

export function useListSelection() {
  return useRequiredContext(ListSelectionContext);
}

/**
 * Holds the selection of a list. Mount it above whatever is replaced when the
 * page changes, so the selection survives paging. `scope` identifies the
 * search and filters, without the page: when it changes the selection clears.
 */
export function ListSelectionProvider({
  scope,
  children,
}: {
  scope: string;
  children: React.ReactNode;
}) {
  const areaRef = React.useRef<HTMLDivElement>(null);
  const [selection, setSelection] =
    React.useState<ListSelection>(emptySelection);

  // Reset during render, so no frame shows the old selection on the new list.
  const [selectionScope, setSelectionScope] = React.useState(scope);
  if (selectionScope !== scope) {
    setSelectionScope(scope);
    setSelection(emptySelection);
  }

  const reset = React.useCallback(() => setSelection(emptySelection), []);

  const value = React.useMemo<ListSelectionContextValue>(
    () => ({
      selection,
      areaRef,
      isSelected: (id) =>
        selection.mode === "all"
          ? !selection.excludedIds.includes(id)
          : selection.ids.includes(id),
      toggle: (id, selected) =>
        setSelection((current) =>
          current.mode === "all"
            ? {
                mode: "all",
                excludedIds: withId(current.excludedIds, id, !selected),
              }
            : { mode: "some", ids: withId(current.ids, id, selected) },
        ),
      selectAll: () => setSelection({ mode: "all", excludedIds: [] }),
      reset,
      clear: () => {
        reset();
        areaRef.current?.focus({ preventScroll: true });
      },
      forget: (id) =>
        setSelection((current) =>
          current.mode === "all"
            ? {
                mode: "all",
                excludedIds: withId(current.excludedIds, id, false),
              }
            : { mode: "some", ids: withId(current.ids, id, false) },
        ),
      getCount: (total) =>
        selection.mode === "all"
          ? Math.max(0, total - selection.excludedIds.length)
          : selection.ids.length,
    }),
    [selection, reset],
  );

  return (
    <ListSelectionContext.Provider value={value}>
      {children}
    </ListSelectionContext.Provider>
  );
}

/**
 * Wraps the list, its pager and the bar; takes focus when the bar closes.
 * Mount it where it outlives the rows, around any empty state. It grows to
 * fill a flex column, so the bar rests at the bottom of the page even when
 * the list is short.
 */
export function ListSelectionArea({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const { areaRef } = useListSelection();
  return (
    <div
      ref={areaRef}
      data-slot="list-selection-area"
      tabIndex={-1}
      className={cn("flex flex-1 flex-col outline-none", className)}
      {...props}
    />
  );
}

/**
 * A `DataListRow`'s checkbox. Sits above a link that covers the whole row.
 * Hidden until the row is hovered, unless it is ticked or has keyboard focus.
 * Always shown on devices with a touch screen, where a tap has no hover.
 */
export function ListSelectionCheckbox({
  id,
  label,
}: {
  id: string;
  label: string;
}) {
  const { isSelected, toggle } = useListSelection();
  return (
    <Checkbox
      data-slot="list-selection-checkbox"
      aria-label={label}
      checked={isSelected(id)}
      onCheckedChange={(checked) => toggle(id, checked)}
      className="relative z-10 any-pointer-coarse:opacity-100 opacity-0 after:absolute after:-inset-3 focus-visible:opacity-100 group-hover/data-list-row:opacity-100 data-checked:opacity-100"
    />
  );
}

const easeOut = [0.23, 1, 0.32, 1] as const;

/**
 * Rises in and drops out. On the way out it keeps its last contents and is
 * inert, so an action can't run on a selection that is already gone.
 */
function FloatingBar(props: React.ComponentProps<typeof m.div>) {
  const isPresent = useIsPresent();
  const reduceMotion = useReducedMotion();
  const hidden = {
    opacity: 0,
    transform: reduceMotion ? "translateY(0px)" : "translateY(12px)",
  };
  return (
    // bottom-8 matches the page column's bottom padding, so the bar sits at
    // the same height whether it is stuck while scrolling or at rest
    <div className="pointer-events-none sticky bottom-8 z-20 mt-auto flex justify-center px-2 pt-2 sm:px-4">
      <m.div
        inert={!isPresent}
        initial={hidden}
        animate={{
          opacity: 1,
          transform: "translateY(0px)",
          transition: { duration: 0.2, ease: easeOut },
        }}
        exit={{ ...hidden, transition: { duration: 0.15, ease: easeOut } }}
        className="pointer-events-auto relative flex max-w-full flex-wrap items-center rounded-2xl border border-action-bar-border bg-action-bar p-1.5 pe-11 text-action-bar-foreground text-sm shadow-lg outline-none max-sm:w-full sm:gap-1 max-sm:[&_button]:px-2.5"
        {...props}
      />
    </div>
  );
}

/**
 * The bar shown while anything is selected. Pass the list's own actions as
 * children and place it last in the area: it sticks to the bottom of the
 * screen while the list scrolls and comes to rest below the pager.
 */
export function ListSelectionBar({
  total,
  children,
}: {
  /** Rows matching the search and filters, across all pages. */
  total: number;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { selection, selectAll, clear, reset, getCount } = useListSelection();
  const barRef = React.useRef<HTMLDivElement>(null);
  const count = getCount(total);

  // Unticking every row after "select all" is the same as selecting nothing.
  // Left as "all", a row added later would arrive selected.
  const isAllUnticked = selection.mode === "all" && count === 0;
  React.useEffect(() => {
    if (isAllUnticked) {
      reset();
    }
  }, [isAllUnticked, reset]);

  const countLabel = (
    <Trans
      i18nKey="listSelectionCount"
      defaults="{count, plural, one {1 selected} other {# selected}}"
      values={{ count }}
    />
  );

  return (
    <>
      {/* Always mounted: a live region added with its text isn't announced */}
      <output aria-live="polite" className="sr-only">
        {count > 0 ? countLabel : null}
      </output>
      {/* No entrance on mount: paging remounts the bar with rows selected */}
      <AnimatePresence initial={false}>
        {count > 0 ? (
          <FloatingBar
            key="bar"
            ref={barRef}
            role="group"
            tabIndex={-1}
            aria-label={t("listSelectionActions", {
              defaultValue: "Bulk actions",
            })}
          >
            <span className="px-2.5 tabular-nums max-sm:py-2 sm:px-3">
              {countLabel}
            </span>
            {/* On phones, a row each under the count, reaching below Clear */}
            <div className="max-sm:-me-9.5 max-sm:flex max-sm:w-[calc(100%+--spacing(9.5))] max-sm:flex-col sm:contents max-sm:[&_button]:justify-start">
              {count < total ? (
                <Button
                  variant="actionBar"
                  onClick={() => {
                    selectAll();
                    // This button goes away, so keep focus in the bar.
                    barRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {/* Lines the label up with the other rows */}
                  <ListChecksIcon className="sm:hidden" />
                  <Trans
                    i18nKey="listSelectionSelectAll"
                    defaults="Select all {total, number}"
                    values={{ total }}
                  />
                </Button>
              ) : null}
              {children}
            </div>
            <Button
              variant="actionBar"
              size="icon"
              className="absolute end-1.5 top-1.5"
              aria-label={t("listSelectionClear", {
                defaultValue: "Clear selection",
              })}
              onClick={clear}
            >
              <XIcon />
            </Button>
          </FloatingBar>
        ) : null}
      </AnimatePresence>
    </>
  );
}
