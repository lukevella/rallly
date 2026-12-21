import { AppProviders } from "@/app/components/app-providers";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppProviders>{children}</AppProviders>;
}
