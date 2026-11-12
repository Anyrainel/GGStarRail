import { Power, Radio } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { useScannerSync } from "@/contexts/ScannerSyncContext";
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

export function ScannerContinuousSync() {
  const { t } = useI18n();
  const sync = useScannerSync();
  const profiles = useWorkspaceStore((state) => state.accountProfiles);
  const active = useWorkspaceStore((state) => state.activeAccountProfileId);
  const selectProfile = useWorkspaceStore(
    (state) => state.setActiveAccountProfile
  );
  const portId = useId();
  const profileId = useId();
  const fallbackId = useId();
  const profileEntries = Object.entries(profiles);
  const label = (account: (typeof profiles)[string]) =>
    [account.nickname, account.uid].filter(Boolean).join(" · ") ||
    t("continuous.defaultProfile");
  return (
    <div className="space-y-4 text-sm">
      {profileEntries.length > 0 && (
        <div className="space-y-1.5 text-sm">
          <label htmlFor={profileId}>{t("continuous.profile")}</label>
          <select
            id={profileId}
            value={active ?? ""}
            onChange={(event) => selectProfile(event.target.value)}
            className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
          >
            {profileEntries.map(([id, account]) => (
              <option key={id} value={id}>
                {label(account)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex w-full items-center justify-between gap-3">
        <label htmlFor={portId}>{t("manager.port")}</label>
        <input
          id={portId}
          type="number"
          min={1024}
          max={65535}
          value={sync.port}
          disabled={sync.enabled}
          onChange={(event) => sync.setPort(event.target.value)}
          className="h-9 w-28 rounded-md border border-border bg-background px-2 text-sm tabular-nums outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
        />
      </div>
      <Button
        type="button"
        variant={sync.enabled ? "secondary" : "default"}
        className={cn(
          "h-11 w-full",
          !sync.enabled &&
            "bg-golden text-golden-foreground hover:bg-golden/90 focus-visible:ring-golden/50"
        )}
        onClick={() => sync.setEnabled(!sync.enabled)}
      >
        {sync.enabled ? (
          <Power className="h-4 w-4" aria-hidden />
        ) : (
          <Radio className="h-4 w-4" aria-hidden />
        )}
        {sync.enabled ? t("continuous.turnOff") : t("continuous.start")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("continuous.routing")}</p>
      {sync.enabled && (
        <p
          className="rounded-lg border border-border bg-muted p-3 text-sm"
          role="status"
        >
          <span>{t(statusKeys[sync.status])}</span>
          {sync.status === "synced" &&
            sync.syncedProfileId &&
            profiles[sync.syncedProfileId] && (
              <span className="block truncate text-xs text-muted-foreground">
                {label(profiles[sync.syncedProfileId])}
              </span>
            )}
        </p>
      )}
      {sync.enabled &&
        [
          "wrong-game",
          "unsupported",
          "disabled",
          "failed",
          "response",
        ].includes(sync.status) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={sync.retry}
          >
            {t("continuous.retry")}
          </Button>
        )}
      <details className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">
          {t("continuous.connectionSettings")}
        </summary>
        <div className="mt-3 space-y-3">
          {profileEntries.length > 0 && (
            <div className="space-y-1.5">
              <label htmlFor={fallbackId}>
                {t("continuous.unidentifiedTarget")}
              </label>
              <select
                id={fallbackId}
                value={sync.fallbackProfileId ?? active ?? ""}
                onChange={(event) =>
                  sync.setFallbackProfileId(event.target.value)
                }
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm"
              >
                {profileEntries.map(([id, account]) => (
                  <option key={id} value={id}>
                    {label(account)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t("continuous.limit")}
          </p>
        </div>
      </details>
      {sync.details && (
        <details className="text-xs">
          <summary>{t("manager.details")}</summary>
          <pre className="whitespace-pre-wrap break-words">{sync.details}</pre>
        </details>
      )}
    </div>
  );
}
