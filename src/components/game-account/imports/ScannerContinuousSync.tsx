import { Radio } from "lucide-react";
import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useScannerSync } from "@/contexts/ScannerSyncContext";
import { useI18n } from "@/i18n/I18nContext";
import type { MessageKey } from "@/i18n/messages.en";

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
  const toggleId = useId();
  const portId = useId();
  const descriptionId = useId();
  return (
    <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={toggleId}
          className="flex min-w-0 items-center gap-2 font-semibold"
        >
          <Radio className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span>{t("continuous.enable")}</span>
          <Badge className="shrink-0 bg-primary/20 text-primary">
            {t("continuous.newBadge")}
          </Badge>
        </label>
        <Switch
          id={toggleId}
          checked={sync.enabled}
          onCheckedChange={sync.setEnabled}
          aria-label={t("continuous.enable")}
          aria-describedby={descriptionId}
          className="shrink-0"
        />
      </div>
      <p id={descriptionId}>{t("continuous.routing")}</p>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={portId}>{t("manager.port")}</label>
        <input
          id={portId}
          type="number"
          min={1024}
          max={65535}
          value={sync.port}
          disabled={sync.enabled}
          onChange={(event) => sync.setPort(event.target.value)}
          className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm tabular-nums outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
        />
      </div>
      {sync.enabled && <p role="status">{t(statusKeys[sync.status])}</p>}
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
      {sync.details && (
        <details className="text-xs">
          <summary>{t("manager.details")}</summary>
          <pre className="whitespace-pre-wrap break-words">{sync.details}</pre>
        </details>
      )}
    </div>
  );
}
