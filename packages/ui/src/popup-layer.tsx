"use client";

import { bindPersistentLayer, supportsTopLayer } from "@ui-sdk/core";
import * as React from "react";
import { cn } from "./lib/utils";

/**
 * An element in the browser's top layer that stays above every ui-sdk popup
 * and usable while a modal one is open. It takes no space, so its children
 * place themselves.
 */
function TopLayer({ className, ...props }: React.ComponentProps<"div">) {
  const layerRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    if (!supportsTopLayer()) {
      // Safari 16 and Firefox 124 or older. ui-sdk then gives its popups a
      // z-index in <body>, and this one is above it.
      layer.style.zIndex = "2147483647";
      return bindPersistentLayer(layer);
    }
    layer.showPopover();
    const release = bindPersistentLayer(layer);
    return () => {
      release();
      layer.hidePopover();
    };
  }, []);

  return (
    <div
      ref={layerRef}
      popover="manual"
      className={cn(
        "fixed inset-auto m-0 size-0 overflow-visible border-0 bg-transparent p-0 text-inherit",
        className,
      )}
      {...props}
    />
  );
}

/*
 * The rest of this file lets Base UI popups (select, combobox, popover, menu,
 * tooltip) work with ui-sdk dialogs. Remove it once those use ui-sdk too.
 */

const PopupContainerContext = React.createContext<HTMLElement | undefined>(
  undefined,
);

/**
 * Gives the Base UI popups inside a dialog a container in the top layer. Their
 * default one, `<body>`, is under the dialog and inert.
 *
 * `onOpen` gets the trigger of the Base UI popup the dialog was opened from,
 * for its `finalFocus`: ui-sdk doesn't know that popup, whose items are gone
 * by the time the dialog closes.
 */
function PopupContainer({
  children,
  onOpen,
}: {
  children?: React.ReactNode;
  onOpen: (popupTrigger: HTMLElement | null) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [container, setContainer] = React.useState<HTMLDivElement | null>(null);

  React.useLayoutEffect(() => {
    setContainer(containerRef.current);
    // The dialog moves focus into itself after this. Strict Mode's second run
    // finds it there, and must keep the first run's answer.
    const opener = document.activeElement;
    const dialog = containerRef.current?.closest(
      "[data-slot=dialog-content], [data-slot=alert-dialog-content]",
    );
    if (!dialog?.contains(opener)) {
      onOpen(findPopupTrigger(opener));
    }
  }, [onOpen]);

  return (
    <PopupContainerContext.Provider value={container ?? undefined}>
      {children}
      <TopLayer>
        <div ref={containerRef} />
      </TopLayer>
    </PopupContainerContext.Provider>
  );
}

/** The `container` for a Base UI Portal: undefined, so `<body>`, outside a dialog. */
function usePopupContainer() {
  return React.useContext(PopupContainerContext);
}

/** The trigger of the Base UI popup `element` is in, up through submenus. */
function findPopupTrigger(element: Element | null) {
  let trigger: HTMLElement | null = null;
  let popup = element?.closest("[role=menu], [data-slot=popover-content]");
  while (popup?.id) {
    trigger = document.querySelector<HTMLElement>(
      `[aria-controls="${CSS.escape(popup.id)}"]`,
    );
    popup = trigger?.closest("[role=menu], [data-slot=popover-content]");
  }
  return trigger;
}

export { PopupContainer, TopLayer, usePopupContainer };
