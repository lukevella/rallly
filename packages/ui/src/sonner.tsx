"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";
import { TopLayer } from "./popup-layer";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    // A modal dialog would otherwise cover the toasts and make them inert.
    <TopLayer>
      <Sonner
        theme={theme as ToasterProps["theme"]}
        className="toaster group"
        position="bottom-center"
        style={
          {
            "--border-radius": "var(--radius-2xl)",
            "--normal-bg": "var(--popover)",
            "--normal-text": "var(--popover-foreground)",
            "--normal-border": "var(--popover-border)",
          } as React.CSSProperties
        }
        toastOptions={{
          classNames: {
            toast: "group toast group-[.toaster]:shadow-lg",
            description:
              "group-[.toast]:text-gray-500 dark:group-[.toast]:text-gray-400",
            actionButton:
              "group-[.toast]:bg-gray-900 group-[.toast]:text-gray-50 dark:group-[.toast]:bg-gray-50 dark:group-[.toast]:text-gray-900",
            cancelButton:
              "group-[.toast]:bg-gray-100 group-[.toast]:text-gray-500 dark:group-[.toast]:bg-gray-800 dark:group-[.toast]:text-gray-400",
          },
        }}
        {...props}
      />
    </TopLayer>
  );
};

export { Toaster, toast };
