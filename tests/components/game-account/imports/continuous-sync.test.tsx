import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountManagerDialog } from "@/components/game-account/imports/AccountManagerDialog";
import { ScannerContinuousSync } from "@/components/game-account/imports/ScannerContinuousSync";
import { ScannerSyncStatus } from "@/components/game-account/imports/ScannerSyncStatus";
import { ScannerSyncProvider } from "@/contexts/ScannerSyncContext";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import { I18nProvider as LanguageProvider } from "@/i18n/I18nContext";
import { ScannerManagerClient } from "@/providers/scanner/companion/client";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import { useScannerSyncStore } from "@/stores/useScannerSyncStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { makeAccountSnapshot } from "../../../fixtures";

function Providers({ children }: { children: ReactNode }) {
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
function account(uid = "600000001"): AccountSnapshot {
  return { ...makeAccountSnapshot(), uid, nickname: uid };
}
function mockAccount(incoming: AccountSnapshot) {
  vi.mocked(parseVersionedScannerExport).mockResolvedValue({
    account: incoming,
    warnings: [],
  });
}
async function start() {
  const view = render(
    <Providers>
      <ScannerContinuousSync />
    </Providers>
  );
  fireEvent.click(
    screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
  );
  await tick();
  return view;
}
beforeEach(() => {
  useScannerSyncStore.getState().configure({ enabled: false, port: "8765" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  act(() => {
    useScannerSyncStore.getState().configure({ enabled: false, port: "8765" });
    useWorkspaceStore.getState().clearWorkspace();
  });
});

describe("hands-off continuous scanner capture", () => {
  it.each([undefined, "默认账号", "Default"])(
    "shows a UID once for a missing or reserved nickname (%s)",
    (nickname) => {
      useWorkspaceStore
        .getState()
        .replaceAccount({ ...account("600000001"), nickname });
      render(
        <Providers>
          <AccountManagerDialog open onOpenChange={vi.fn()} />
        </Providers>
      );
      expect(screen.getAllByText("600000001")).toHaveLength(1);
      expect(screen.queryByText("Default")).not.toBeInTheDocument();
      expect(screen.queryByText("默认账号")).not.toBeInTheDocument();
    }
  );
  it("starts directly from the single Accounts switch using the visible edited port", async () => {
    vi.useFakeTimers();
    mockAccount(account());
    const fetch = vi.fn((url: string) =>
      Promise.resolve(response(url.endsWith("/continuous") ? snapshot() : idle))
    );
    vi.stubGlobal("fetch", fetch);
    render(
      <Providers>
        <AccountManagerDialog open onOpenChange={vi.fn()} />
      </Providers>
    );
    const port = screen.getByLabelText<HTMLInputElement>("Port", {
      exact: true,
    });
    expect(port).toBeVisible();
    expect(port).toBeEnabled();
    expect(port.value).toBe("8765");
    expect(
      screen.getAllByRole("switch", { name: "Continuous Sync (Capture)" })
    ).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Start sync" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Sync to the matching UID. New UIDs first link an unbound Default profile. Scans without a UID update Default."
      )
    ).toBeVisible();
    await tick(9000);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.change(port, { target: { value: "9123" } });
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    expect(fetch).toHaveBeenCalled();
    expect(
      fetch.mock.calls.every(([url]) =>
        url.startsWith("http://127.0.0.1:9123/")
      )
    ).toBe(true);
    expect(port).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    const stoppedAt = fetch.mock.calls.length;
    await tick(9000);
    expect(fetch).toHaveBeenCalledTimes(stoppedAt);
    expect(port).toBeEnabled();
  });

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
        .mockResolvedValue(
          response({ error, details: "CAPTURE_FAILED" }, Number(http))
        )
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
  it("imports immediately, deduplicates and preserves omitted progress without review", async () => {
    vi.useFakeTimers();
    const original = account();
    original.achievementCompletion = { completedIds: [12345] };
    act(() => useWorkspaceStore.getState().replaceAccount(original));
    mockAccount(original);
    let revision = 1;
    const fetch = vi.fn((url: string) =>
      Promise.resolve(
        response(url.endsWith("/continuous") ? snapshot(revision) : idle)
      )
    );
    vi.stubGlobal("fetch", fetch);
    await start();
    expect(
      screen.queryByText("Review the inventory before starting sync.")
    ).not.toBeInTheDocument();
    expect(useWorkspaceStore.getState().account?.uid).toBe(original.uid);
    const imported = useWorkspaceStore.getState().account;
    await tick(6000);
    expect(parseVersionedScannerExport).toHaveBeenCalledOnce();
    expect(useWorkspaceStore.getState().account).toBe(imported);
    const next = {
      ...original,
      characters: [],
      lightCones: [],
      relics: [],
      source: {
        ...original.source,
        coverage: {
          characters: "unknown" as const,
          lightCones: "unknown" as const,
          relics: "unknown" as const,
        },
      },
    };
    delete next.achievementCompletion;
    mockAccount(next);
    revision = 2;
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.relics).toEqual(
      original.relics
    );
    expect(useWorkspaceStore.getState().account?.achievementCompletion).toEqual(
      original.achievementCompletion
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    const count = fetch.mock.calls.length;
    await tick(12000);
    expect(fetch).toHaveBeenCalledTimes(count);
  });
  it("syncs upgrades and cumulative deletions through the last captured item", async () => {
    vi.useFakeTimers();
    const main = account();
    const removed = "a".repeat(64);
    const upgraded = "b".repeat(64);
    const cone = "c".repeat(64);
    main.relics[0]!.key = `capture-v1:relic:${main.uid}:${removed}`;
    main.lightCones[0]!.key = `capture-v1:light-cone:${main.uid}:${cone}`;
    main.characters[0]!.relicKeys = [main.relics[0]!.key];
    main.characters[0]!.lightConeKey = main.lightCones[0]!.key;
    main.relics.push({
      ...main.relics[0]!,
      key: `capture-v1:relic:${main.uid}:${upgraded}`,
      equippedCharacterKey: undefined,
      level: 12,
    });
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    mockAccount(main);
    let revision = 1;
    let deletedRelics: string[] = [];
    let deletedCones: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(
            url.endsWith("/continuous")
              ? {
                  ...snapshot(revision),
                  data: {
                    ...snapshot(revision).data,
                    metadata: { uid: main.uid },
                    generator: {
                      name: "GOODScanner",
                      itemIdentity: "account-instance-v1",
                      deletedInstanceIds: {
                        relics: deletedRelics,
                        lightCones: deletedCones,
                      },
                    },
                  },
                }
              : idle
          )
        )
      )
    );
    await start();
    mockAccount({
      ...main,
      characters: [],
      relics: [{ ...main.relics[1]!, level: 14 }],
      lightCones: [],
    });
    deletedRelics = [removed];
    deletedCones = [cone];
    revision = 4;
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.relics).toHaveLength(1);
    expect(useWorkspaceStore.getState().account?.relics[0]).toMatchObject({
      key: main.relics[1]!.key,
      level: 14,
    });
    expect(useWorkspaceStore.getState().account?.lightCones).toEqual([]);
    mockAccount({ ...main, characters: [], relics: [], lightCones: [] });
    deletedRelics = [removed, upgraded];
    revision = 7;
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.relics).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("Inventory synced");
  });
  it("rejects invalid deletion metadata before mutating the account", async () => {
    vi.useFakeTimers();
    const main = account();
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    const before = useWorkspaceStore.getState().accountProfiles;
    mockAccount({ ...main, nickname: "Should not be written" });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(
            url.endsWith("/continuous")
              ? {
                  ...snapshot(),
                  data: {
                    ...snapshot().data,
                    metadata: { uid: main.uid },
                    generator: {
                      name: "GOODScanner",
                      itemIdentity: "account-instance-v1",
                      deletedInstanceIds: {
                        relics: ["untrusted-raw-id"],
                        lightCones: [],
                      },
                    },
                  },
                }
              : idle
          )
        )
      )
    );
    await start();
    expect(useWorkspaceStore.getState().accountProfiles).toBe(before);
    expect(screen.getByRole("status")).toHaveTextContent(
      "incompatible response"
    );
  });
  it("processes a revision whose only content change is a deletion observation", async () => {
    vi.useFakeTimers();
    const main = account();
    const removed = "a".repeat(64);
    main.relics[0]!.key = `capture-v1:relic:${main.uid}:${removed}`;
    main.characters[0]!.relicKeys = [main.relics[0]!.key];
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    mockAccount({ ...main, characters: [], relics: [], lightCones: [] });
    let revision = 1;
    let deletedRelics: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(
            url.endsWith("/continuous")
              ? {
                  ...snapshot(revision),
                  data: {
                    source: "HSR-Scanner",
                    version: 4,
                    build: "1",
                    metadata: { uid: main.uid },
                    generator: {
                      name: "GOODScanner",
                      itemIdentity: "account-instance-v1",
                      deletedInstanceIds: {
                        relics: deletedRelics,
                        lightCones: [],
                      },
                    },
                  },
                }
              : idle
          )
        )
      )
    );
    await start();
    expect(useWorkspaceStore.getState().account?.relics).toHaveLength(1);
    deletedRelics = [removed];
    revision = 2;
    await tick(3000);
    expect(parseVersionedScannerExport).toHaveBeenCalledTimes(2);
    expect(useWorkspaceStore.getState().account?.relics).toEqual([]);
  });
  it("routes new and returning UIDs without changing the viewed account or asking", async () => {
    vi.useFakeTimers();
    const main = account();
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    const mainId = useWorkspaceStore.getState().activeAccountProfileId;
    mockAccount(main);
    let revision = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        )
      )
    );
    await start();
    mockAccount(account("600000002"));
    revision = 2;
    await tick(3000);
    expect(
      Object.values(useWorkspaceStore.getState().accountProfiles)
        .map((item) => item.uid)
        .sort()
    ).toEqual(["600000001", "600000002"]);
    expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(mainId);
    mockAccount({ ...main, nickname: "Returned" });
    revision = 3;
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.nickname).toBe("Returned");
    expect(
      Object.keys(useWorkspaceStore.getState().accountProfiles)
    ).toHaveLength(2);
    expect(screen.queryByText("Review")).not.toBeInTheDocument();
  });
  it.each(["waiting", "offline", "timeout", "failed"])(
    "keeps the latest relic lock when the same session goes backwards after %s",
    async (gap) => {
      vi.useFakeTimers();
      const latest = account();
      latest.relics[0]!.locked = true;
      mockAccount(latest);
      let current: Response | null = response(snapshot(5));
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, { signal }: { signal: AbortSignal }) => {
          if (!url.endsWith("/continuous")) return response(idle);
          if (current) return current.clone();
          if (gap === "timeout")
            return new Promise<Response>((_, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason));
            });
          throw new TypeError("offline");
        })
      );
      await start();
      const locked = () =>
        useWorkspaceStore.getState().account?.relics[0]?.locked;
      expect(locked()).toBe(true);
      current =
        gap === "offline" || gap === "timeout"
          ? null
          : response(
              {
                error:
                  gap === "failed"
                    ? "continuous_capture_failed"
                    : "continuous_capture_no_data",
              },
              503
            );
      await tick(gap === "timeout" ? 11000 : 3000);
      const older = account();
      older.relics[0]!.locked = false;
      mockAccount(older);
      current = response(snapshot(4));
      if (gap === "failed") {
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        await tick();
      } else {
        await tick(3000);
      }
      expect(locked()).toBe(true);
      expect(screen.getByRole("status")).toHaveTextContent(
        "incompatible response"
      );
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await tick();
      expect(locked()).toBe(true);
      current = response(snapshot(6));
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await tick();
      expect(locked()).toBe(false);
      expect(screen.getByRole("status")).toHaveTextContent("Inventory synced");
    }
  );
  it("resumes through login gaps and fresh sessions without renewed approval", async () => {
    vi.useFakeTimers();
    mockAccount(account());
    let current = response(snapshot());
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith("/continuous") ? current.clone() : response(idle)
        )
      )
    );
    await start();
    current = response({ error: "continuous_capture_no_data" }, 503);
    await tick(3000);
    expect(useWorkspaceStore.getState().account?.uid).toBe("600000001");
    mockAccount(account("600000002"));
    current = response(snapshot(1, "session-b"));
    await tick(3000);
    expect(
      Object.values(useWorkspaceStore.getState().accountProfiles)
    ).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Inventory synced");
  });
  it("routes UID-less captures to Default while viewing another UID account", async () => {
    vi.useFakeTimers();
    const main = account();
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    const mainId = useWorkspaceStore.getState().activeAccountProfileId!;
    const anonymous = account();
    delete anonymous.uid;
    delete anonymous.nickname;
    mockAccount(anonymous);
    let revision = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        )
      )
    );
    await start();
    act(() =>
      useWorkspaceStore.getState().replaceAccount(account("600000002"))
    );
    const selected = useWorkspaceStore.getState().activeAccountProfileId;
    mockAccount({ ...anonymous, trailblazeLevel: 71 });
    revision = 2;
    await tick(3000);
    expect(
      useWorkspaceStore.getState().accountProfiles.default?.trailblazeLevel
    ).toBe(71);
    expect(
      useWorkspaceStore.getState().accountProfiles.default?.uid
    ).toBeUndefined();
    expect(
      useWorkspaceStore.getState().accountProfiles[mainId]?.trailblazeLevel
    ).toBe(main.trailblazeLevel);
    expect(useWorkspaceStore.getState().accountProfiles[mainId]?.uid).toBe(
      main.uid
    );
    expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(selected);
    expect(useWorkspaceStore.getState().account?.uid).toBe("600000002");
  });
  it("creates Default after an identified capture without mixing the two accounts", async () => {
    vi.useFakeTimers();
    const first = account();
    mockAccount(first);
    let revision = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        )
      )
    );
    await start();
    const firstId = useWorkspaceStore.getState().activeAccountProfileId;
    expect(firstId).toBe("uid:600000001");
    act(() =>
      useWorkspaceStore.getState().replaceAccount(account("600000002"))
    );
    const anonymous = { ...first, trailblazeLevel: 72 };
    delete anonymous.uid;
    delete anonymous.nickname;
    mockAccount(anonymous);
    revision = 2;
    await tick(3000);
    expect(
      useWorkspaceStore.getState().accountProfiles.default?.trailblazeLevel
    ).toBe(72);
    expect(
      useWorkspaceStore.getState().accountProfiles.default?.uid
    ).toBeUndefined();
    expect(useWorkspaceStore.getState().account?.uid).toBe("600000002");
    expect(
      useWorkspaceStore.getState().accountProfiles[firstId!]?.trailblazeLevel
    ).toBe(first.trailblazeLevel);
  });
  it("keeps running off route and cancels an in-flight response immediately on disable", async () => {
    vi.useFakeTimers();
    mockAccount(account());
    let revision = 1;
    let finish: ((value: Response) => void) | undefined;
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith("/continuous") && revision === 2)
          return new Promise<Response>((resolve) => {
            finish = resolve;
            signal = init?.signal ?? undefined;
          });
        return Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot(revision) : idle)
        );
      })
    );
    const view = await start();
    view.rerender(
      <Providers>
        <ScannerSyncStatus onOpenSettings={vi.fn()} />
        <p>Archive page</p>
      </Providers>
    );
    revision = 2;
    await tick(3000);
    const before = useWorkspaceStore.getState().account;
    act(() => useScannerSyncStore.getState().configure({ enabled: false }));
    expect(signal?.aborted).toBe(true);
    finish?.(response(snapshot(2)));
    await tick(9000);
    expect(useWorkspaceStore.getState().account).toBe(before);
  });
  it("shows the port, elapsed last success and request activity with a settings shortcut only", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-11-12T12:00:00.000Z");
    vi.setSystemTime(now);
    const main = account();
    act(() => useWorkspaceStore.getState().replaceAccount(main));
    mockAccount(main);
    let finish: ((value: Response) => void) | undefined;
    let first = true;
    const fetch = vi.fn((url: string) => {
      if (!url.endsWith("/continuous")) return Promise.resolve(response(idle));
      if (first) {
        first = false;
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return Promise.resolve(
        response({ error: "continuous_capture_failed" }, 503)
      );
    });
    vi.stubGlobal("fetch", fetch);
    const openSettings = vi.fn();
    render(
      <Providers>
        <ScannerContinuousSync />
        <ScannerSyncStatus onOpenSettings={openSettings} />
      </Providers>
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    const bar = screen.getByRole("region", {
      name: "Continuous Sync (Capture)",
    });
    expect(bar).toHaveTextContent("Port 8765");
    expect(bar).toHaveAttribute("data-requesting", "true");
    expect(within(bar).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(
      within(bar).getByRole("button", { name: "Connection settings" })
    );
    expect(openSettings).toHaveBeenCalledOnce();
    expect(useScannerSyncStore.getState().enabled).toBe(true);
    expect(within(bar).queryByRole("switch")).not.toBeInTheDocument();
    expect(bar.querySelector("time")).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => finish?.(response(snapshot())));
    await tick();
    expect(bar).toHaveAttribute("data-requesting", "false");
    expect(bar).toHaveTextContent("Last sync: 0s ago");
    expect(bar.querySelector("time")).toHaveAttribute(
      "datetime",
      now.toISOString()
    );
    await tick(2000);
    expect(bar).toHaveTextContent("Last sync: 2s ago");
    await tick(1000);
    expect(bar).toHaveTextContent("Last sync: 3s ago");
    expect(bar).toHaveTextContent("Continuous capture failed.");
    expect(bar).toHaveAttribute("data-requesting", "false");
    expect(bar.querySelector("time")).toHaveAttribute(
      "datetime",
      now.toISOString()
    );
    await tick(58000);
    expect(bar).toHaveTextContent("Last sync: 1m ago");
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
  it("clears the previous sync target and time on restart rather than showing the viewed account", async () => {
    vi.useFakeTimers();
    const first = { ...account(), nickname: "First pilot" };
    const second = { ...account("600000002"), nickname: "Second pilot" };
    act(() => useWorkspaceStore.getState().replaceAccount(first));
    mockAccount(first);
    let pending = false;
    let finish: ((value: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (!url.endsWith("/continuous"))
          return Promise.resolve(response(idle));
        if (pending)
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        return Promise.resolve(response(snapshot()));
      })
    );
    render(
      <Providers>
        <ScannerContinuousSync />
        <ScannerSyncStatus onOpenSettings={vi.fn()} />
      </Providers>
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    const firstBar = screen.getByRole("region", {
      name: "Continuous Sync (Capture)",
    });
    expect(firstBar).toHaveTextContent("First pilot");
    expect(firstBar.querySelector("time")).not.toBeNull();
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    act(() => useWorkspaceStore.getState().replaceAccount(second));
    pending = true;
    fireEvent.click(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    );
    await tick();
    const secondBar = screen.getByRole("region", {
      name: "Continuous Sync (Capture)",
    });
    expect(secondBar).toHaveAttribute("data-requesting", "true");
    expect(secondBar).not.toHaveTextContent("Second pilot");
    expect(secondBar).not.toHaveTextContent("First pilot");
    expect(secondBar.querySelector("time")).toBeNull();
    await act(async () =>
      finish?.(response({ error: "continuous_capture_failed" }, 503))
    );
    await tick();
    expect(secondBar).not.toHaveTextContent("Second pilot");
    expect(secondBar).not.toHaveTextContent("First pilot");
    expect(secondBar.querySelector("time")).toBeNull();
  });
  it("restores the explicit local setting without restoring permission from workspace data", async () => {
    vi.useFakeTimers();
    mockAccount(account());
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          response(url.endsWith("/continuous") ? snapshot() : idle)
        )
      )
    );
    useScannerSyncStore.getState().configure({ enabled: true });
    render(
      <Providers>
        <ScannerContinuousSync />
      </Providers>
    );
    await tick();
    expect(useWorkspaceStore.getState().account?.uid).toBe("600000001");
    expect(
      screen.getByRole("switch", { name: "Continuous Sync (Capture)" })
    ).toBeVisible();
    expect(screen.getByLabelText("Port", { exact: true })).toBeDisabled();
    expect(useWorkspaceStore.persist.getOptions().name).toBe(
      "ggstarrail:workspace:v1"
    );
    expect(
      useWorkspaceStore.persist
        .getOptions()
        .partialize?.(useWorkspaceStore.getState())
    ).not.toHaveProperty("enabled");
  });
});
