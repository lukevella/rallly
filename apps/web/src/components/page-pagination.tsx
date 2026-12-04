"use client";

import { buttonVariants } from "@rallly/ui";
import { Button } from "@rallly/ui/button";
import { useRouter, useSearchParams } from "next/navigation";
import React from "react";
import { Link } from "@/components/link";
import { Trans } from "@/i18n/client";

/**
 * Previous and Next for a list paged with `?page=`. Pass the page's own
 * transition so the list can show it is loading; without one the pager
 * keeps its own.
 */
export function PagePagination({
  page,
  hasNextPage,
  disabled: disabledProp,
  startTransition: startTransitionProp,
}: {
  page: number;
  hasNextPage: boolean;
  // While a navigation is pending the URL still holds the previous filters,
  // so a page link built from it would replace the pending change.
  disabled?: boolean;
  startTransition?: React.TransitionStartFunction;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [isPending, startOwnTransition] = React.useTransition();
  const startTransition = startTransitionProp ?? startOwnTransition;
  const disabled = disabledProp ?? isPending;

  if (page === 1 && !hasNextPage) {
    return null;
  }

  const hrefFor = (target: number) => {
    const params = new URLSearchParams(searchParams);
    if (target === 1) {
      params.delete("page");
    } else {
      params.set("page", String(target));
    }
    return `?${params.toString()}`;
  };

  const pageLink = (target: number, label: React.ReactNode) => {
    const href = hrefFor(target);
    return (
      <Link
        href={href}
        scroll={false}
        onNavigate={(e) => {
          e.preventDefault();
          startTransition(() => {
            router.push(href, { scroll: false });
          });
        }}
        className={buttonVariants()}
      >
        {label}
      </Link>
    );
  };

  const previousLabel = <Trans i18nKey="previous" defaults="Previous" />;
  const nextLabel = <Trans i18nKey="next" defaults="Next" />;

  return (
    <nav className="flex items-center justify-end gap-2 px-4 py-4">
      {page > 1 && !disabled ? (
        pageLink(page - 1, previousLabel)
      ) : (
        <Button disabled>{previousLabel}</Button>
      )}
      {hasNextPage && !disabled ? (
        pageLink(page + 1, nextLabel)
      ) : (
        <Button disabled>{nextLabel}</Button>
      )}
    </nav>
  );
}
