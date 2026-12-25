"use client";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@rallly/ui/breadcrumb";
import { BarChart2Icon } from "lucide-react";
import type React from "react";
import { Link } from "@/components/link";
import ModalProvider from "@/components/modal/modal-provider";
import { usePoll } from "@/features/poll/client";
import { PollPageShell } from "@/features/poll/components/poll-page-shell";
import { UserDropdown } from "@/features/user/components/user-dropdown";
import { Trans } from "@/i18n/client";

export function EditPollLayout({ children }: React.PropsWithChildren) {
  const poll = usePoll();
  return (
    <ModalProvider>
      <PollPageShell
        header={
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap">
              <BreadcrumbItem className="shrink-0">
                <BreadcrumbLink
                  className="flex items-center gap-x-2"
                  render={<Link href="/polls" />}
                >
                  <BarChart2Icon className="size-4" />
                  <Trans i18nKey="polls" defaults="Polls" />
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="shrink-0" />
              <BreadcrumbItem className="min-w-0">
                <BreadcrumbLink
                  className="truncate"
                  render={<Link href={`/polls/${poll.id}`} />}
                >
                  {poll.title}
                </BreadcrumbLink>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        actions={<UserDropdown redirectTo={`/poll/${poll.id}/edit`} />}
      >
        {children}
      </PollPageShell>
    </ModalProvider>
  );
}
