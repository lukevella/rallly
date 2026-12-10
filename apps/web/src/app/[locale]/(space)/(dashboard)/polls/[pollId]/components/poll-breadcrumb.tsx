"use client";

import { cn } from "@rallly/ui";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@rallly/ui/breadcrumb";
import { ArrowLeftIcon } from "lucide-react";
import React from "react";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";

/**
 * Polls › poll title. The title and the poll's status join the trail once the
 * page has scrolled past its heading, so the bar always says where you are.
 */
export function PollBreadcrumb({
  title,
  status,
}: {
  title?: string;
  status?: React.ReactNode;
}) {
  const scrolled = useScrolledPast();

  const fade = cn(
    "transition-opacity duration-150 motion-reduce:transition-none",
    scrolled ? "opacity-100" : "pointer-events-none opacity-0",
  );

  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        <BreadcrumbItem className="shrink-0">
          <BreadcrumbLink
            // A 36px tap target on a phone, where only the arrow shows.
            className="flex items-center gap-x-2 max-md:-m-2.5 max-md:p-2.5"
            render={<Link href="/polls" />}
          >
            <ArrowLeftIcon aria-hidden="true" className="size-4" />
            <span className="max-md:sr-only">
              <Trans i18nKey="polls" defaults="Polls" />
            </span>
          </BreadcrumbLink>
        </BreadcrumbItem>
        {title ? (
          <>
            <BreadcrumbSeparator
              className={cn("shrink-0 max-md:hidden", fade)}
            />
            <BreadcrumbItem className={cn("min-w-0 gap-3", fade)}>
              <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
              {status ? <span className="max-md:hidden">{status}</span> : null}
            </BreadcrumbItem>
          </>
        ) : null}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

/** How far the page scrolls before the sticky bar shows the poll's details. */
const REVEAL_OFFSET = 120;

/** Whether the page has scrolled past the point the sticky bar fills in. */
export function useScrolledPast() {
  const [scrolledPast, setScrolledPast] = React.useState(false);

  React.useEffect(() => {
    const check = () => setScrolledPast(window.scrollY > REVEAL_OFFSET);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);

  return scrolledPast;
}
