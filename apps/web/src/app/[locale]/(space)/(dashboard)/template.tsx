export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 animate-page-enter flex-col">
      {children}
    </div>
  );
}
