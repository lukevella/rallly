/**
 * Remounts on every tab switch, so the tab's content (and its skeleton) fades
 * in under the header, which the layout keeps in place.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 animate-page-enter flex-col gap-8">
      {children}
    </div>
  );
}
