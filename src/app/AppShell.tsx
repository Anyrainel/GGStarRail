import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { StartupDialogs } from "@/app/StartupDialogs";
import {
  AccountImportAction,
  AccountImportDialog,
  AccountImportProvider,
} from "@/components/game-account/imports/AccountImportAction";
import { ScannerSyncStatus } from "@/components/game-account/imports/ScannerSyncStatus";
import { AppShell as LayoutShell } from "@/components/layout/AppShell";
import { ScannerSyncProvider } from "@/contexts/ScannerSyncContext";

/** Compose feature actions here; the layout only renders slots. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ScannerSyncProvider>
      <AccountImportProvider>
        <LayoutShell
          statusBar={<ScannerSyncStatus />}
          accountImportAction={
            <AccountImportAction
              appBar
              variant="outline"
              size="sm"
              className="hidden h-9 gap-2 px-3 sm:inline-flex"
            />
          }
          renderAccountImportDialog={(props) => (
            <AccountImportDialog {...props} />
          )}
        >
          <Toaster
            closeButton
            toastOptions={{
              style: {
                background: "hsl(var(--card))",
                color: "hsl(var(--foreground))",
                borderColor: "hsl(var(--border))",
              },
            }}
          />
          {children}
          <StartupDialogs />
        </LayoutShell>
      </AccountImportProvider>
    </ScannerSyncProvider>
  );
}
