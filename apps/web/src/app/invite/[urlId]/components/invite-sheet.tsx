"use client";

import { Button } from "@rallly/ui/button";
import { useDialog } from "@rallly/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@rallly/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import { ballotBarButtonClassName } from "@/features/poll/invite/components/ballot-pill";
import { useTranslation } from "@/i18n/client";

/**
 * An icon button in the site header and the sheet it opens, over the page so
 * answers the viewer has not saved stay put.
 */
export function InviteSheet({
  label,
  icon,
  title,
  className,
  bar = false,
  onOpen,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  title: React.ReactNode;
  /** On the sheet, to set its width. */
  className?: string;
  /** A labelled button beside the ballot's actions instead of an icon. */
  bar?: boolean;
  onOpen?: () => void;
  children: React.ReactNode;
}) {
  const dialog = useDialog();
  const triggerProps = {
    ...dialog.triggerProps,
    onClick: () => {
      onOpen?.();
      dialog.trigger();
    },
  };

  return (
    <>
      {bar ? (
        <Button
          type="button"
          className={ballotBarButtonClassName}
          {...triggerProps}
        >
          {icon}
          {label}
        </Button>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={label}
                {...triggerProps}
              />
            }
          >
            {icon}
          </TooltipTrigger>
          <TooltipContent className="text-xs">{label}</TooltipContent>
        </Tooltip>
      )}
      <Sheet {...dialog.dialogProps}>
        <InviteSheetPanel title={title} className={className}>
          {children}
        </InviteSheetPanel>
      </Sheet>
    </>
  );
}

/** The sheet's panel: a titled header with a close button over its content. */
function InviteSheetPanel({
  title,
  className,
  children,
}: {
  title: React.ReactNode;
  /** To set its width. */
  className?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("invite");
  const closeLabel = t("close", { defaultValue: "Close" });

  return (
    <SheetContent closeLabel={closeLabel} className={className}>
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {children}
      </div>
    </SheetContent>
  );
}
