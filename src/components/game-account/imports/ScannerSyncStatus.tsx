import { Power, Radio, Settings2, TriangleAlert } from "lucide-react";
import { useAccountImportHost } from "@/components/game-account/imports/AccountImportAction";
import { Button } from "@/components/ui/button";
import { useScannerSync } from "@/contexts/ScannerSyncContext";
import { useI18n } from "@/i18n/I18nContext";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function ScannerSyncStatus() {
  const { t } = useI18n();
  const sync = useScannerSync();
  const syncedAccount = useWorkspaceStore((state) =>
    sync.syncedProfileId
      ? state.accountProfiles[sync.syncedProfileId]
      : undefined
  );
  const targetLabel = syncedAccount
    ? [syncedAccount.nickname, syncedAccount.uid].filter(Boolean).join(" · ") ||
      t("continuous.defaultProfile")
    : null;
  const openImport = useAccountImportHost();
  if (!sync.enabled) return null;
  const attention = !["synced", "waiting", "connect"].includes(sync.status);
  const Icon = attention ? TriangleAlert : Radio;
  const status =
    sync.status === "synced"
      ? t("continuous.status.syncing")
      : attention
        ? t("continuous.status.attention")
        : t("continuous.status.waiting");
  return (
    <section
      aria-label={t("continuous.enable")}
      className="shrink-0 border-b border-primary/30 bg-primary/10 px-3 py-2 sm:px-4"
    >
      <div className="flex w-full min-w-0 items-center gap-2 sm:gap-3">
        <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        <p
          className="min-w-0 flex-1 text-xs font-medium leading-4 sm:text-sm"
          role="status"
        >
          <span className="block truncate sm:inline">GGScanner</span>
          <span className="hidden sm:inline"> · </span>
          <span className="block truncate sm:inline">{status}</span>
          {sync.status === "synced" && targetLabel && (
            <span className="block truncate text-muted-foreground">
              {targetLabel}
            </span>
          )}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openImport?.()}
        >
          <Settings2 className="hidden h-4 w-4 sm:inline" aria-hidden />
          {t("continuous.details")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => sync.setEnabled(false)}
        >
          <Power className="h-4 w-4" aria-hidden />
          {t("continuous.turnOff")}
        </Button>
      </div>
    </section>
  );
}
