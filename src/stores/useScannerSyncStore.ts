import { create } from "zustand";
import { persist } from "zustand/middleware";
import { STORAGE_KEYS } from "@/config/identity";
import { migrateScannerSyncSettings } from "@/stores/migration/scannerSync";
import type { ScannerSyncSettings } from "@/stores/scannerSyncSettings";

interface ScannerSyncStore extends ScannerSyncSettings {
  configure: (settings: Partial<ScannerSyncSettings>) => void;
}

/** Device-local sync choice; workspace backups never enable automatic writes. */
export const useScannerSyncStore = create<ScannerSyncStore>()(
  persist(
    (set) => ({
      enabled: false,
      port: "8765",
      configure: (settings) => set(settings),
    }),
    {
      name: STORAGE_KEYS.scannerSync,
      version: 1,
      partialize: ({ enabled, port }) => ({
        enabled,
        port,
      }),
      migrate: (persisted) =>
        migrateScannerSyncSettings(persisted) ?? {
          enabled: false,
          port: "8765",
        },
      merge: (persisted, current) => {
        const settings = migrateScannerSyncSettings(persisted);
        return settings ? { ...current, ...settings } : current;
      },
    }
  )
);
