import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { AccountImportMode } from "@/domain/game-account/merge";
import { applyAccountImport } from "@/domain/game-account/merge";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import { redactDiagnostic } from "@/lib/security/credentials";
import {
  ContinuousCaptureError,
  ScannerManagerClient,
  ScannerManagerError,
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
type SyncStatus =
  | "off"
  | "waiting"
  | "synced"
  | "review"
  | "connect"
  | "wrong-game"
  | "unsupported"
  | "disabled"
  | "failed"
  | "response"
  | "equipment";
interface ScannerSyncState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  retry: () => void;
  port: string;
  setPort: (port: string) => void;
  status: SyncStatus;
  details: string | undefined;
  review: { draft: AccountImportDraft; apply: ContinuousReview } | null;
}
const ScannerSyncContext = createContext<ScannerSyncState | null>(null);

/** One memory-only session per app, independent of routes and import dialogs. */
export function ScannerSyncProvider({ children }: { children: ReactNode }) {
  const [enabled, updateEnabled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [port, setPort] = useState("8765");
  const [status, setStatus] = useState<SyncStatus>("off");
  const [details, setDetails] = useState<string>();
  const [review, setReview] = useState<ScannerSyncState["review"]>(null);
  const stop = useRef<(() => void) | null>(null);
  const setEnabled = useCallback((next: boolean) => {
    if (!next) stop.current?.();
    updateEnabled(next);
  }, []);
  const retry = useCallback(() => {
    stop.current?.();
    setAttempt((current) => current + 1);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry deliberately starts a fresh connection and invalidates approval.
  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setReview(null);
      return;
    }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestAbort: AbortController | undefined;
    let client: ScannerManagerClient;
    let verified = false;
    let session: string | undefined;
    let revision = -1;
    let content: string | undefined;
    let baseline: AccountSnapshot | null = null;
    let authorized: AccountSnapshot | null = null;
    let pending = false;
    let reviewAccount: AccountSnapshot | null | undefined;
    let reviewGeneration = 0;
    setStatus("connect");
    setDetails(undefined);
    function invalidate() {
      authorized = null;
      reviewGeneration += 1;
      pending = false;
      setReview(null);
    }
    function dispose() {
      abort.abort();
      requestAbort?.abort();
      clearTimeout(timer);
      invalidate();
    }
    stop.current = dispose;
    try {
      client = new ScannerManagerClient(Number(port));
    } catch {
      setStatus("connect");
      return dispose;
    }
    async function poll() {
      requestAbort = new AbortController();
      const timeout = setTimeout(() => requestAbort?.abort(), 8000);
      try {
        if (!verified) {
          await client.status(requestAbort.signal);
          if (abort.signal.aborted) return;
          verified = true;
        }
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
            if (!authorized) {
              const expected = useWorkspaceStore.getState().account;
              reviewAccount = expected;
              const generation = ++reviewGeneration;
              pending = true;
              setStatus("review");
              setReview({
                draft: { ...draft, account: incoming },
                apply: (mode) => {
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
                  const merged = applyAccountImport(expected, incoming, mode);
                  if (
                    mode === "merge" &&
                    expected &&
                    requiresEquipmentReview(expected, incoming) &&
                    (merged.relics.length >
                      Math.max(
                        expected.relics.length,
                        incoming.relics.length
                      ) ||
                      merged.lightCones.length >
                        Math.max(
                          expected.lightCones.length,
                          incoming.lightCones.length
                        ))
                  ) {
                    setStatus("equipment");
                    return false;
                  }
                  useWorkspaceStore
                    .getState()
                    .applyAccountImport(incoming, mode);
                  authorized = useWorkspaceStore.getState().account;
                  baseline = incoming;
                  pending = false;
                  setReview(null);
                  setStatus("synced");
                  return true;
                },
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
        const wrongGame =
          error instanceof ScannerManagerError && error.code === "wrong-game";
        const failure =
          error instanceof ContinuousCaptureError
            ? error
            : new ContinuousCaptureError(
                requestAbort.signal.aborted ||
                  (error instanceof ScannerManagerError &&
                    error.code === "connect")
                  ? "connect"
                  : "response"
              );
        invalidate();
        revision = -1;
        content = undefined;
        baseline = null;
        setStatus(wrongGame ? "wrong-game" : failure.code);
        setDetails(
          failure.details ? redactDiagnostic(failure.details) : undefined
        );
        if (failure.code !== "waiting" && failure.code !== "connect") return;
        if (failure.code === "connect") verified = false;
      } finally {
        clearTimeout(timeout);
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 3000);
    }
    void poll();
    return () => {
      dispose();
      if (stop.current === dispose) stop.current = null;
    };
  }, [enabled, port, setEnabled, attempt]);

  return (
    <ScannerSyncContext.Provider
      value={{
        enabled,
        setEnabled,
        retry,
        port,
        setPort,
        status,
        details,
        review,
      }}
    >
      {children}
    </ScannerSyncContext.Provider>
  );
}

export function useScannerSync() {
  const context = useContext(ScannerSyncContext);
  if (!context) throw new Error("ScannerSyncProvider is required");
  return context;
}
