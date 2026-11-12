import { Users } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Toaster } from "sonner";
import { StartupDialogs } from "@/app/StartupDialogs";
import {
  AccountImportAction,
  AccountImportDialog,
  AccountImportProvider,
} from "@/components/game-account/imports/AccountImportAction";
import { AccountManagerDialog } from "@/components/game-account/imports/AccountManagerDialog";
import { ScannerContinuousSyncDialog } from "@/components/game-account/imports/ScannerContinuousSyncDialog";
import { ScannerSyncStatus } from "@/components/game-account/imports/ScannerSyncStatus";
import { AppShell as LayoutShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { ScannerSyncProvider } from "@/contexts/ScannerSyncContext";
import { useI18n } from "@/i18n/I18nContext";

/** Compose feature actions here; the layout only renders slots. */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [continuousOpen, setContinuousOpen] = useState(false);
  return (
    <ScannerSyncProvider>
      <AccountImportProvider>
        <LayoutShell
          statusBar={<ScannerSyncStatus />}
          accountActions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="hidden h-9 gap-2 px-3 sm:inline-flex"
                onClick={() => setAccountsOpen(true)}
              >
                <Users className="h-4 w-4" aria-hidden />
                {t("accountProfiles.open")}
              </Button>
              <AccountImportAction
                appBar
                variant="outline"
                size="sm"
                className="hidden h-9 gap-2 px-3 sm:inline-flex"
              />
            </>
          }
          accountMenuActions={
            <DropdownMenuItem
              className="sm:hidden"
              onSelect={() => setAccountsOpen(true)}
            >
              <Users className="h-4 w-4" aria-hidden />
              {t("accountProfiles.open")}
            </DropdownMenuItem>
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
        <AccountManagerDialog
          open={accountsOpen}
          onOpenChange={setAccountsOpen}
          onOpenContinuousSync={() => setContinuousOpen(true)}
        />
        <ScannerContinuousSyncDialog
          open={continuousOpen}
          onOpenChange={setContinuousOpen}
        />
      </AccountImportProvider>
    </ScannerSyncProvider>
  );
}
