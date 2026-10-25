import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { SalesTabs } from "@/components/sales-tabs";
import { UserMenu } from "@/components/user-menu";

// Every page in this group requires a signed-in, active account: the proxy redirects anonymous requests,
// and each page's data loader calls requireActiveUser() on the server.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      userMenu={
        <Suspense fallback={<span className="h-8 w-24 animate-pulse rounded-lg bg-slate-100" />}>
          <UserMenu />
        </Suspense>
      }
    >
      <SalesTabs />
      {children}
    </AppShell>
  );
}
