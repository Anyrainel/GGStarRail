import { afterEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS } from "@/config/identity";
import { createBackupEnvelope, parseBackup } from "@/services/backup/workspace";
import { DEFAULT_WORKSPACE } from "@/stores/schemas";
import { useScannerSyncStore } from "@/stores/useScannerSyncStore";

afterEach(() => {
  useScannerSyncStore.getState().configure({ enabled: false, port: "8765" });
  localStorage.removeItem(STORAGE_KEYS.scannerSync);
});

describe("device-local continuous sync preferences", () => {
  it.each([0, 1])(
    "hydrates legacy preference v%i without retaining a UID fallback",
    async (version) => {
      localStorage.setItem(
        STORAGE_KEYS.scannerSync,
        JSON.stringify({
          version,
          state: {
            enabled: true,
            port: "9123",
            fallbackProfileId: "uid:600000001",
          },
        })
      );
      await useScannerSyncStore.persist.rehydrate();
      expect(useScannerSyncStore.getState()).toMatchObject({
        enabled: true,
        port: "9123",
      });
      expect(useScannerSyncStore.getState()).not.toHaveProperty(
        "fallbackProfileId"
      );
      useScannerSyncStore.getState().configure({ port: "9124" });
      expect(
        JSON.parse(localStorage.getItem(STORAGE_KEYS.scannerSync)!)
      ).toEqual({
        version: 1,
        state: { enabled: true, port: "9124" },
      });
    }
  );

  it("preserves disabled consent and excludes sync settings from workspace and cloud backup envelopes", async () => {
    localStorage.setItem(
      STORAGE_KEYS.scannerSync,
      JSON.stringify({
        version: 1,
        state: { enabled: false, port: "9000", fallbackProfileId: null },
      })
    );
    await useScannerSyncStore.persist.rehydrate();
    const before = useScannerSyncStore.getState();
    expect(before).toMatchObject({ enabled: false, port: "9000" });
    const envelope = createBackupEnvelope(DEFAULT_WORKSPACE);
    expect(envelope.payload).not.toHaveProperty("enabled");
    expect(envelope.payload).not.toHaveProperty("port");
    parseBackup(JSON.stringify(envelope));
    expect(useScannerSyncStore.getState()).toBe(before);
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...envelope,
          payload: { ...envelope.payload, enabled: true },
        })
      )
    ).toThrow();
  });
});
