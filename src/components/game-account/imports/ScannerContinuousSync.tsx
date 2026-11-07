import { Radio } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  type ContinuousReview,
  useScannerSync,
} from "@/contexts/ScannerSyncContext";
import { useI18n } from "@/i18n/I18nContext";
import type { MessageKey } from "@/i18n/messages.en";
import type { AccountImportDraft } from "@/providers/types";

export type ContinuousDraftHandler = (
  draft: AccountImportDraft | null,
  apply: ContinuousReview | null
) => void;
const statusKeys = {
  off: "continuous.off",
  waiting: "continuous.waiting",
  synced: "continuous.synced",
  review: "continuous.review",
  connect: "continuous.connecting",
  "wrong-game": "manager.wrongGame",
  unsupported: "continuous.unsupported",
  disabled: "continuous.disabled",
  failed: "continuous.failed",
  response: "manager.responseError",
  equipment: "continuous.equipment",
} satisfies Record<string, MessageKey>;

export function ScannerContinuousSync({
  onDraft,
}: {
  onDraft: ContinuousDraftHandler;
}) {
  const { t } = useI18n();
  const sync = useScannerSync();
  const toggleId = useId();
  const portId = useId();
  const hadReview = useRef(false);
  useEffect(() => {
    if (sync.review || hadReview.current)
      onDraft(sync.review?.draft ?? null, sync.review?.apply ?? null);
    hadReview.current = Boolean(sync.review);
  }, [sync.review, onDraft]);
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex w-full items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <Radio className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            GGScanner
          </div>
          <label htmlFor={toggleId} className="block text-sm">
            {t("continuous.enable")}
          </label>
        </div>
        <Switch
          id={toggleId}
          checked={sync.enabled}
          onCheckedChange={sync.setEnabled}
        />
      </div>
      {sync.enabled && (
        <p className="text-sm" role="status">
          {t(statusKeys[sync.status])}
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
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          {t("continuous.connectionSettings")}
        </summary>
        <div className="mt-3 flex items-center gap-3">
          <label htmlFor={portId}>{t("manager.port")}</label>
          <input
            id={portId}
            type="number"
            min={1024}
            max={65535}
            value={sync.port}
            disabled={sync.enabled}
            onChange={(event) => sync.setPort(event.target.value)}
            className="h-9 w-24 rounded-md border border-input bg-background px-2 text-sm tabular-nums outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
          />
        </div>
      </details>
      <p className="text-xs text-muted-foreground">{t("continuous.limit")}</p>
      {sync.details && (
        <details className="text-xs">
          <summary>{t("manager.details")}</summary>
          <pre className="whitespace-pre-wrap break-words">{sync.details}</pre>
        </details>
      )}
    </div>
  );
}
