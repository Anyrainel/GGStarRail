import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScannerContinuousSync } from "@/components/game-account/imports/ScannerContinuousSync";
import { ScannerSyncStatus } from "@/components/game-account/imports/ScannerSyncStatus";
import {
  type ContinuousReview,
  ScannerSyncProvider,
} from "@/contexts/ScannerSyncContext";
import { I18nProvider as LanguageProvider } from "@/i18n/I18nContext";
import { ScannerManagerClient } from "@/providers/scanner/companion/client";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { makeAccountSnapshot } from "../../../fixtures";

function I18nProvider({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <ScannerSyncProvider>{children}</ScannerSyncProvider>
    </LanguageProvider>
  );
}

vi.mock("@/providers/scanner/formats/schema", () => ({
  parseVersionedScannerExport: vi.fn(),
}));
const idle = {
  game: "star-rail",
  jobId: null,
  kind: null,
  phase: "idle",
  count: 0,
  progress: { message: null, steps: [] },
};
const snapshot = (revision = 1, sessionId = "session-a") => ({
  sessionId,
  revision,
  updatedAt: 1793900000000,
  data: { source: "HSR-Scanner", version: 4, build: "1", revision },
});
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
async function start(onDraft = vi.fn()) {
  render(
    <I18nProvider>
      <ScannerContinuousSync onDraft={onDraft} />
    </I18nProvider>
  );
  fireEvent.click(
    screen.getByRole("switch", { name: "Background inventory sync" })
  );
  await tick();
  return onDraft;
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  act(() => useWorkspaceStore.getState().clearWorkspace());
});
describe("continuous scanner capture", () => {
  it.each([
    [409, "continuous_capture_disabled", "disabled"],
    [503, "continuous_capture_no_data", "waiting"],
    [503, "continuous_capture_failed", "failed"],
    [404, "not_found", "unsupported"],
    [405, "not_allowed", "unsupported"],
    [500, "unknown", "response"],
  ])("distinguishes HTTP %s %s", async (http, error, code) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(response({ error, details: "CAPTURE_FAILED" }, http))
    );
    await expect(
      new ScannerManagerClient(8765).continuous()
    ).rejects.toMatchObject({ code });
  });
  it("rejects malformed snapshots and connection failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(response({ ...snapshot(), revision: -1 }))
    );
    await expect(
      new ScannerManagerClient(8765).continuous()
    ).rejects.toMatchObject({ code: "response" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
    await expect(
      new ScannerManagerClient(8765).continuous()
    ).rejects.toMatchObject({ code: "connect" });
  });
  it("requires review, deduplicates revisions, preserves absent state and stops on disable", async () => {
    vi.useFakeTimers();
    const original = makeAccountSnapshot();
    act(() => useWorkspaceStore.getState().replaceAccount(original));
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: original,
      warnings: [],
    });
    let revision = 1;
    const fetch = vi.fn((url: string) =>
      Promise.resolve(
        response(url.endsWith("/continuous") ? snapshot(revision) : idle)
      )
    );
    vi.stubGlobal("fetch", fetch);
    const onDraft = await start();
    expect(useWorkspaceStore.getState().account).toBe(original);
    expect(onDraft).toHaveBeenCalledOnce();
    const approve: ContinuousReview = onDraft.mock.calls[0][1];
    act(() => {
      expect(approve("merge")).toBe(true);
    });
    const imported = useWorkspaceStore.getState().account;
    await tick(6000);
    expect(useWorkspaceStore.getState().account).toBe(imported);
    expect(onDraft.mock.calls.filter(([draft]) => draft !== null)).toHaveLength(
      1
    );
    revision = 2;
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: { ...original, relics: [], lightCones: [] },
      warnings: [],
    });
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.relics).toEqual(
      imported?.relics
    );
    expect(useWorkspaceStore.getState().account?.lightCones).toEqual(
      imported?.lightCones
    );
    fireEvent.click(screen.getByRole("switch"));
    await tick();
    const count = fetch.mock.calls.filter(([url]) =>
      url.endsWith("/continuous")
    ).length;
    await tick(12000);
    expect(
      fetch.mock.calls.filter(([url]) => url.endsWith("/continuous"))
    ).toHaveLength(count);
  });
  it("invalidates approval across login gaps and server restarts", async () => {
    vi.useFakeTimers();
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: makeAccountSnapshot(),
      warnings: [],
    });
    let current = response(snapshot());
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("/continuous") ? current.clone() : response(idle)
        )
      )
    );
    const onDraft = await start();
    const approve = onDraft.mock.calls[0][1] as ContinuousReview;
    current = response({ error: "continuous_capture_no_data" }, 503);
    await tick(3000);
    expect(approve("merge")).toBe(false);
    expect(useWorkspaceStore.getState().account).toBeNull();
    current = response(snapshot(1, "session-b"));
    await tick(3000);
    expect(onDraft.mock.calls.at(-1)?.[0]).not.toBeNull();
  });
  it("keeps syncing with the import panel closed and stops immediately from the global bar", async () => {
    vi.useFakeTimers();
    const original = makeAccountSnapshot();
    act(() => useWorkspaceStore.getState().replaceAccount(original));
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: original,
      warnings: [],
    });
    let revision = 1;
    let finish: ((response: Response) => void) | undefined;
    let pendingSignal: AbortSignal | undefined;
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith("/continuous") && revision === 3)
        return new Promise<Response>((resolve) => {
          finish = resolve;
          pendingSignal = init?.signal ?? undefined;
        });
      return Promise.resolve(
        response(url.endsWith("/continuous") ? snapshot(revision) : idle)
      );
    });
    vi.stubGlobal("fetch", fetch);
    const onDraft = vi.fn();
    const view = render(
      <I18nProvider>
        <ScannerSyncStatus />
        <ScannerContinuousSync onDraft={onDraft} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole("switch"));
    await tick();
    act(() =>
      expect((onDraft.mock.calls[0][1] as ContinuousReview)("merge")).toBe(true)
    );
    const approved = useWorkspaceStore.getState().account;
    view.rerender(
      <I18nProvider>
        <ScannerSyncStatus />
        <p>Archive page</p>
      </I18nProvider>
    );
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("GGScanner · Syncing");
    revision = 2;
    await tick(3000);
    expect(parseVersionedScannerExport).toHaveBeenCalledTimes(2);
    expect(useWorkspaceStore.getState().account).not.toBe(approved);
    revision = 3;
    await tick(3000);
    const stoppedAccount = useWorkspaceStore.getState().account;
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(pendingSignal?.aborted).toBe(true);
    expect(
      screen.queryByRole("button", { name: "Turn off" })
    ).not.toBeInTheDocument();
    finish?.(response(snapshot(3)));
    await tick(9000);
    expect(useWorkspaceStore.getState().account).toBe(stoppedAccount);
    expect(parseVersionedScannerExport).toHaveBeenCalledTimes(2);
  });
  it("keeps pending review when import closes and restores it when reopened", async () => {
    vi.useFakeTimers();
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: makeAccountSnapshot(),
      warnings: [],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot() : idle)
        )
      )
    );
    const firstDraft = vi.fn();
    const reopenedDraft = vi.fn();
    const view = render(
      <I18nProvider>
        <ScannerSyncStatus />
        <ScannerContinuousSync onDraft={firstDraft} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole("switch"));
    await tick();
    view.rerender(
      <I18nProvider>
        <ScannerSyncStatus />
        <p>Archive page</p>
      </I18nProvider>
    );
    await tick(3000);
    expect(screen.getByRole("button", { name: "Review" })).toBeVisible();
    expect(useWorkspaceStore.getState().account).toBeNull();
    view.rerender(
      <I18nProvider>
        <ScannerSyncStatus />
        <ScannerContinuousSync onDraft={reopenedDraft} />
      </I18nProvider>
    );
    expect(reopenedDraft).toHaveBeenCalledWith(
      firstDraft.mock.calls[0][0],
      firstDraft.mock.calls[0][1]
    );
  });
  it("retries a scanner error with a fresh session and review", async () => {
    vi.useFakeTimers();
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: makeAccountSnapshot(),
      warnings: [],
    });
    let failed = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("/continuous")
            ? failed
              ? response({ error: "continuous_capture_failed" }, 503)
              : response(snapshot())
            : response(idle)
        )
      )
    );
    const onDraft = await start();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await tick();
    expect(onDraft.mock.calls.at(-1)?.[0]).not.toBeNull();
    expect(useWorkspaceStore.getState().account).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retry" })
    ).not.toBeInTheDocument();
  });
  it("requires fresh review if the account changes while parsing a revision", async () => {
    vi.useFakeTimers();
    const original = makeAccountSnapshot();
    act(() => useWorkspaceStore.getState().replaceAccount(original));
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: original,
      warnings: [],
    });
    let revision = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        )
      )
    );
    const onDraft = await start();
    act(() => {
      (onDraft.mock.calls[0][1] as ContinuousReview)("merge");
    });
    const replacement = {
      ...original,
      uid: "700000001",
      profileId: "other-profile",
    };
    vi.mocked(parseVersionedScannerExport).mockImplementationOnce(async () => {
      useWorkspaceStore.getState().replaceAccount(replacement);
      return { account: original, warnings: [] };
    });
    revision = 2;
    await tick(3000);
    expect(useWorkspaceStore.getState().account).toBe(replacement);
    expect(onDraft.mock.calls.at(-1)?.[0]?.account.uid).toBe(original.uid);
    expect(
      screen.getByText("Review the inventory before starting sync.")
    ).toBeVisible();
  });
  it("pauses upgrades without creating another equipment record", async () => {
    vi.useFakeTimers();
    const original = makeAccountSnapshot();
    act(() => useWorkspaceStore.getState().replaceAccount(original));
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: original,
      warnings: [],
    });
    let revision = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        )
      )
    );
    const onDraft = await start();
    act(() => {
      (onDraft.mock.calls[0][1] as ContinuousReview)("merge");
    });
    const approved = useWorkspaceStore.getState().account;
    vi.mocked(parseVersionedScannerExport).mockResolvedValue({
      account: {
        ...original,
        relics: original.relics.map((item) => ({
          ...item,
          key: "upgraded-visible-key",
        })),
      },
      warnings: [],
    });
    revision = 2;
    await tick(3000);
    expect(useWorkspaceStore.getState().account).toBe(approved);
    expect(
      screen.getByText(/Sync paused: equipment identity changed/)
    ).toBeVisible();
  });
  it("ignores a response completing after unmount and never overlaps requests", async () => {
    vi.useFakeTimers();
    let resolve!: (value: Response) => void;
    let signal: AbortSignal | undefined;
    const fetch = vi.fn((url: string, init?: RequestInit) =>
      url.endsWith("/continuous")
        ? new Promise<Response>((done) => {
            resolve = done;
            signal = init?.signal ?? undefined;
          })
        : Promise.resolve(response(idle))
    );
    vi.stubGlobal("fetch", fetch);
    const onDraft = vi.fn();
    const view = render(
      <I18nProvider>
        <ScannerContinuousSync onDraft={onDraft} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole("switch"));
    await tick(6000);
    expect(
      fetch.mock.calls.filter(([url]) => url.endsWith("/continuous"))
    ).toHaveLength(1);
    view.unmount();
    expect(signal?.aborted).toBe(true);
    resolve(response(snapshot()));
    await tick();
    expect(onDraft).not.toHaveBeenCalled();
  });
});
