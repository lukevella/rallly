/**
 * Remounts between the poll list and a poll, which the dashboard's template
 * can't see: both sit under its one "polls" segment.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 animate-page-enter flex-col">
      {children}
    </div>
  );
}
