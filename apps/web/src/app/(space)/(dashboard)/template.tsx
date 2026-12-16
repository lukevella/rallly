export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 animate-page-enter flex-col">{children}</div>
  );
}
