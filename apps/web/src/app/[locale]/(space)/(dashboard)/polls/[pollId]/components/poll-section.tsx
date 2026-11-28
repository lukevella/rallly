import type React from "react";

/** Groups the section cards; they share the page's spacing. */
export function PollSections({ children }: { children: React.ReactNode }) {
  return <div className="contents">{children}</div>;
}

export function PollSectionEmpty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
