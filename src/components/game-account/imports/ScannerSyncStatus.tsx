import { Radio, Settings, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useScannerSync } from "@/contexts/ScannerSyncContext";
import { accountLabel } from "@/domain/game-account/accountProfiles";
import { useI18n } from "@/i18n/I18nContext";
import type { MessageKey } from "@/i18n/messages.en";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

const statusKeys = {
  off: "continuous.off",
  waiting: "continuous.waiting",
  synced: "continuous.synced",
  connect: "continuous.connecting",
  "wrong-game": "manager.wrongGame",
  unsupported: "continuous.unsupported",
  disabled: "continuous.disabled",
  failed: "continuous.failed",
  response: "manager.responseError",
} satisfies Record<string, MessageKey>;

export function ScannerSyncStatus({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
}) {
  const { t } = useI18n();
  const sync = useScannerSync();
  const [now, setNow] = useState(Date.now);
  const [highlighted, setHighlighted] = useState(false);
  useEffect(() => {
    if (!sync.enabled) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sync.enabled]);
  useEffect(() => {
    if (!sync.enabled || sync.requestStartedAt === null) {
      setHighlighted(false);
      return;
    }
    setHighlighted(true);
    if (sync.isRequesting) return;
    // Keep fast local responses visible for a frame before the background fades.
    const timer = setTimeout(
      () => setHighlighted(false),
      Math.max(0, 200 - (Date.now() - sync.requestStartedAt))
    );
    return () => clearTimeout(timer);
  }, [sync.enabled, sync.isRequesting, sync.requestStartedAt]);
  const targetProfileId = sync.syncedProfileId;
  const syncedAccount = useWorkspaceStore((state) =>
    targetProfileId ? state.accountProfiles[targetProfileId] : undefined
  );
  const label = syncedAccount
    ? accountLabel(syncedAccount, t("continuous.defaultProfile"))
    : null;
  const targetLabel =
    syncedAccount?.uid && label !== syncedAccount.uid
      ? `${label} · ${syncedAccount.uid}`
      : label;
  if (!sync.enabled) return null;
  const attention = !["synced", "waiting", "connect"].includes(sync.status);
  const Icon = attention ? TriangleAlert : Radio;
  const elapsed = Math.max(
    0,
    Math.floor((now - (sync.lastSyncedAt ?? now)) / 1000)
  );
  const lastSync =
    elapsed < 60
      ? t("continuous.lastSyncSeconds", { count: elapsed })
      : t("continuous.lastSyncMinutes", { count: Math.floor(elapsed / 60) });
  return (
    <section
      aria-label={t("continuous.enable")}
      data-requesting={sync.isRequesting}
      className={cn(
        "shrink-0 border-b border-primary/30 px-3 py-2 transition-colors ease-out motion-reduce:transition-none sm:px-4",
        highlighted
          ? "bg-primary/25 duration-0"
          : "bg-primary/10 duration-[1800ms]"
      )}
    >
      <div className="mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2">
        <div
          className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs font-medium sm:text-sm"
          role="status"
          aria-live="off"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            GGScanner
          </span>
          <span>{t("continuous.port", { port: sync.port })}</span>
          {sync.lastSyncedAt !== null && (
            <time dateTime={new Date(sync.lastSyncedAt).toISOString()}>
              {lastSync}
            </time>
          )}
          {sync.status !== "synced" && (
            <span>{t(statusKeys[sync.status])}</span>
          )}
          {targetLabel && (
            <span className="max-w-full break-all">{targetLabel}</span>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onOpenSettings}
        >
          <Settings className="h-4 w-4" aria-hidden />
          {t("continuous.connectionSettings")}
        </Button>
      </div>
    </section>
  );
}
