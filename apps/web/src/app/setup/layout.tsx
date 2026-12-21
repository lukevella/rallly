import { QueryProvider } from "@/lib/query-provider";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <QueryProvider>{children}</QueryProvider>;
}
