import { useEffect, useState } from "react";
import { ScannerManagerConnection } from "@/components/game-account/ScannerManagerConnection";
import type { AccountImportMode } from "@/domain/game-account/merge";
import { applyAccountImport } from "@/domain/game-account/merge";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import { useI18n } from "@/i18n/I18nContext";
import type { MessageKey } from "@/i18n/messages.en";
import { redactDiagnostic } from "@/lib/security/credentials";
import {
  ContinuousCaptureError,
  type ScannerManagerClient,
} from "@/providers/scanner/companion/client";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import type { AccountImportDraft } from "@/providers/types";
import {
  continuousInventory,
  rememberContinuousEquipment,
  requiresEquipmentReview,
} from "@/services/scanner/continuous";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export type ContinuousReview = (mode: AccountImportMode | "cancel") => boolean;
export type ContinuousDraftHandler = (
  draft: AccountImportDraft | null,
  apply: ContinuousReview | null
) => void;
const statusKeys = {
  off: "continuous.off",
  waiting: "continuous.waiting",
  synced: "continuous.synced",
  review: "continuous.review",
  connect: "manager.connectError",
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
  const [client, setClient] = useState<ScannerManagerClient | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<keyof typeof statusKeys>("off");
  const [details, setDetails] = useState<string>();

  useEffect(() => {
    if (!enabled || !client) {
      setStatus("off");
      return;
    }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestAbort: AbortController | undefined;
    let session: string | undefined;
    let revision = -1;
    let content: string | undefined;
    let baseline: AccountSnapshot | null = null;
    let authorized: AccountSnapshot | null = null;
    let pending = false;
    let reviewAccount: AccountSnapshot | null | undefined;
    let reviewGeneration = 0;
    setStatus("waiting");
    setDetails(undefined);
    function invalidate() {
      authorized = null;
      reviewGeneration += 1;
      if (pending) {
        pending = false;
        onDraft(null, null);
      }
    }
    async function poll() {
      if (!client) return;
      requestAbort = new AbortController();
      const timeout = setTimeout(() => requestAbort?.abort(), 8000);
      try {
        const snapshot = await client.continuous(requestAbort.signal);
        if (abort.signal.aborted) return;
        if (session === snapshot.sessionId && snapshot.revision < revision)
          throw new ContinuousCaptureError("response");
        if (session !== snapshot.sessionId) {
          invalidate();
          session = snapshot.sessionId;
          revision = -1;
          baseline = null;
          content = undefined;
        }
        const current = useWorkspaceStore.getState().account;
        if (
          (authorized && current !== authorized) ||
          (pending && current !== reviewAccount)
        ) {
          invalidate();
          revision = -1;
          content = undefined;
          baseline = null;
        }
        if (snapshot.revision !== revision && !pending) {
          const nextContent = JSON.stringify(snapshot.data);
          if (content !== nextContent) {
            const draft = await parseVersionedScannerExport(
              snapshot.data,
              new Date(snapshot.updatedAt)
            );
            if (abort.signal.aborted) return;
            const incoming = continuousInventory(draft.account);
            // Parsing loads reference data asynchronously. Recheck the account at commit time.
            if (
              authorized &&
              useWorkspaceStore.getState().account !== authorized
            ) {
              invalidate();
              baseline = null;
            }
            if (baseline && requiresEquipmentReview(baseline, incoming)) {
              invalidate();
              setStatus("equipment");
              return;
            }
            // Unknown identity is authorized only by this baseline's explicit review.
            if (!authorized) {
              const expected = useWorkspaceStore.getState().account;
              reviewAccount = expected;
              const generation = ++reviewGeneration;
              pending = true;
              setStatus("review");
              onDraft({ ...draft, account: incoming }, (mode) => {
                if (mode === "cancel") {
                  setEnabled(false);
                  return true;
                }
                if (
                  abort.signal.aborted ||
                  generation !== reviewGeneration ||
                  useWorkspaceStore.getState().account !== expected
                )
                  return false;
                // A partial merge must not turn upgrades into additional copies.
                const merged = applyAccountImport(expected, incoming, mode);
                if (
                  mode === "merge" &&
                  expected &&
                  requiresEquipmentReview(expected, incoming) &&
                  (merged.relics.length >
                    Math.max(expected.relics.length, incoming.relics.length) ||
                    merged.lightCones.length >
                      Math.max(
                        expected.lightCones.length,
                        incoming.lightCones.length
                      ))
                ) {
                  setStatus("equipment");
                  return false;
                }
                useWorkspaceStore.getState().applyAccountImport(incoming, mode);
                authorized = useWorkspaceStore.getState().account;
                baseline = incoming;
                pending = false;
                setStatus("synced");
                return true;
              });
            } else {
              useWorkspaceStore
                .getState()
                .applyAccountImport(incoming, "merge");
              authorized = useWorkspaceStore.getState().account;
              baseline = rememberContinuousEquipment(baseline, incoming);
              setStatus("synced");
            }
          }
          revision = snapshot.revision;
          content = nextContent;
        }
        setDetails(undefined);
      } catch (error) {
        if (abort.signal.aborted) return;
        const failure =
          error instanceof ContinuousCaptureError
            ? error
            : new ContinuousCaptureError(
                requestAbort.signal.aborted ? "connect" : "response"
              );
        invalidate();
        revision = -1;
        content = undefined;
        baseline = null;
        setStatus(failure.code);
        setDetails(
          failure.details ? redactDiagnostic(failure.details) : undefined
        );
        if (failure.code !== "waiting" && failure.code !== "connect") return;
      } finally {
        clearTimeout(timeout);
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 3000);
    }
    void poll();
    return () => {
      abort.abort();
      requestAbort?.abort();
      clearTimeout(timer);
      invalidate();
    };
  }, [enabled, client, onDraft]);

  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <ScannerManagerConnection
        envelope={null}
        connectionOnly
        onClientChange={setClient}
      />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-4 w-4 accent-primary"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {t("continuous.enable")}
      </label>
      <p className="text-sm text-muted-foreground" role="status">
        {t(statusKeys[status])}
      </p>
      <p className="text-xs text-muted-foreground">{t("continuous.limit")}</p>
      {details && (
        <details className="text-xs">
          <summary>{t("manager.details")}</summary>
          <pre className="whitespace-pre-wrap break-words">{details}</pre>
        </details>
      )}
    </div>
  );
}
