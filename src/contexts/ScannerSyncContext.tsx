import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { redactDiagnostic } from "@/lib/security/credentials";
import {
  ContinuousCaptureError,
  ScannerManagerClient,
  ScannerManagerError,
} from "@/providers/scanner/companion/client";
import { parseContinuousInventoryDeletions } from "@/providers/scanner/formats/continuousDeletions";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import { continuousInventory } from "@/services/scanner/continuous";
import { useScannerSyncStore } from "@/stores/useScannerSyncStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

type SyncStatus =
  | "off"
  | "waiting"
  | "synced"
  | "connect"
  | "wrong-game"
  | "unsupported"
  | "disabled"
  | "failed"
  | "response";
interface ScannerSyncState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  fallbackProfileId: string | null;
  setFallbackProfileId: (profileId: string) => void;
  syncedProfileId: string | null;
  retry: () => void;
  port: string;
  setPort: (port: string) => void;
  status: SyncStatus;
  details: string | undefined;
  isRequesting: boolean;
  requestStartedAt: number | null;
  lastSyncedAt: number | null;
}
const ScannerSyncContext = createContext<ScannerSyncState | null>(null);

/** One app-owned listener; UID routing never depends on the visible account. */
export function ScannerSyncProvider({ children }: { children: ReactNode }) {
  const enabled = useScannerSyncStore((state) => state.enabled);
  const fallbackProfileId = useScannerSyncStore(
    (state) => state.fallbackProfileId
  );
  const port = useScannerSyncStore((state) => state.port);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<SyncStatus>("off");
  const [details, setDetails] = useState<string>();
  const [isRequesting, setIsRequesting] = useState(false);
  const [requestStartedAt, setRequestStartedAt] = useState<number | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncedProfileId, setSyncedProfileId] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const setEnabled = useCallback((next: boolean) => {
    if (!next) stop.current?.();
    const settings = useScannerSyncStore.getState();
    settings.configure({
      enabled: next,
      ...(next
        ? {
            fallbackProfileId:
              useWorkspaceStore.getState().activeAccountProfileId ??
              settings.fallbackProfileId,
          }
        : {}),
    });
  }, []);
  const setPort = useCallback((next: string) => {
    useScannerSyncStore.getState().configure({ port: next });
  }, []);
  const setFallbackProfileId = useCallback((next: string) => {
    useScannerSyncStore.getState().configure({ fallbackProfileId: next });
  }, []);
  const retry = useCallback(() => {
    stop.current?.();
    setAttempt((current) => current + 1);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry deliberately starts a fresh connection.
  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      setIsRequesting(false);
      setRequestStartedAt(null);
      setLastSyncedAt(null);
      setSyncedProfileId(null);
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
    setStatus("connect");
    setDetails(undefined);
    setIsRequesting(false);
    function dispose() {
      abort.abort();
      requestAbort?.abort();
      clearTimeout(timer);
    }
    stop.current = dispose;
    try {
      client = new ScannerManagerClient(Number(port));
    } catch {
      setStatus("connect");
      return dispose;
    }
    async function poll() {
      setRequestStartedAt(Date.now());
      setIsRequesting(true);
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
          session = snapshot.sessionId;
          revision = -1;
          content = undefined;
        }
        if (snapshot.revision !== revision) {
          const nextContent = JSON.stringify(snapshot.data);
          if (content !== nextContent) {
            const draft = await parseVersionedScannerExport(
              snapshot.data,
              new Date(snapshot.updatedAt)
            );
            if (abort.signal.aborted) return;
            const incoming = continuousInventory(draft.account);
            const deletions = parseContinuousInventoryDeletions(
              snapshot.data,
              incoming
            );
            const settings = useScannerSyncStore.getState();
            const target = useWorkspaceStore
              .getState()
              .syncCapturedAccount(
                incoming,
                settings.fallbackProfileId,
                deletions
              );
            if (settings.fallbackProfileId === null) {
              settings.configure({ fallbackProfileId: target });
            }
            setSyncedProfileId(target);
          }
          revision = snapshot.revision;
          content = nextContent;
        }
        setStatus("synced");
        setLastSyncedAt(Date.now());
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
        revision = -1;
        content = undefined;
        setStatus(wrongGame ? "wrong-game" : failure.code);
        setDetails(
          failure.details ? redactDiagnostic(failure.details) : undefined
        );
        if (failure.code !== "waiting" && failure.code !== "connect") return;
        if (failure.code === "connect") verified = false;
      } finally {
        clearTimeout(timeout);
        if (!abort.signal.aborted) setIsRequesting(false);
      }
      if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 3000);
    }
    void poll();
    return () => {
      dispose();
      if (stop.current === dispose) stop.current = null;
    };
  }, [enabled, port, fallbackProfileId, attempt]);

  return (
    <ScannerSyncContext.Provider
      value={{
        enabled,
        setEnabled,
        fallbackProfileId,
        setFallbackProfileId,
        syncedProfileId,
        retry,
        port,
        setPort,
        status,
        details,
        isRequesting,
        requestStartedAt,
        lastSyncedAt,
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
