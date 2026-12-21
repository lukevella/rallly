/**
 * The page behind the frame: a screen tall from lg, where the card and its
 * panels scroll instead of the page.
 */
export function InviteFrameRoot({ children }: { children: React.ReactNode }) {
  return (
    <div
      // Session replays mask every character inside (see @rallly/posthog)
      data-replay-mask=""
      className="flex min-h-dvh flex-col bg-gray-100 lg:relative lg:h-dvh lg:overflow-clip dark:bg-gray-900 [html.light_body:has(&)]:bg-gray-100 lg:[html:has(&)]:overflow-hidden"
    >
      {children}
    </div>
  );
}

/**
 * A header of page controls, the cards, and a footer. The cards are stacked
 * on a phone and inside one card from lg, sized by what they hold up to the
 * screen, less the manage access bar when there is one.
 */
export function InviteFrame({
  manageAccessBar,
  controls,
  footer,
  children,
}: {
  /** A `ManageAccessBar`, above everything else. */
  manageAccessBar?: React.ReactNode;
  /** Icon buttons at the end of the header. */
  controls: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      {manageAccessBar}
      {/* Positioned so the phone header pins to it, below the host's bar. From
          lg the card and ballot size to the screen, less the bar's height. */}
      <div className="relative flex min-h-0 flex-1 flex-col lg:[[data-admin-bar]+&]:[--admin-bar:3rem]">
        {/* First in the reading order, and outside the cards. */}
        <header className="flex h-14 shrink-0 items-center lg:h-16">
          <div className="ml-auto flex shrink-0 items-center gap-1 px-4">
            {controls}
          </div>
        </header>
        {/* The sidebar, status and answers are cards: stacked on a phone, and
          inside one card from lg. Main sets its size there: as tall as the
          screen, and never taller than it is wide. */}
        <div
          data-invite-card
          className="mx-1.5 flex flex-col lg:mx-auto lg:my-auto lg:max-h-[calc(100dvh_-_9rem_-_var(--admin-bar,0px))] lg:w-fit lg:max-w-[calc(100%-2rem)] lg:flex-none lg:shrink lg:overflow-hidden lg:rounded-[1.125rem] lg:border lg:bg-gray-50 lg:p-1.5 lg:shadow-xs dark:lg:bg-card dark:lg:*:[--card:oklch(0.27_0.006_var(--gray-hue))]"
        >
          {children}
        </div>
        {/* Last in the reading order, and outside the cards. */}
        <footer className="flex w-full shrink-0 flex-col items-center gap-6 px-4 py-10 text-xs lg:h-20 lg:flex-row lg:justify-center lg:py-0">
          {footer}
        </footer>
      </div>
    </>
  );
}
