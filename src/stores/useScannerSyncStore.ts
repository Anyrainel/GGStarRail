import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { STORAGE_KEYS } from "@/config/identity";

const ScannerSyncSettingsSchema = z.object({
  enabled: z.boolean(),
  fallbackProfileId: z.string().min(1).max(128).nullable(),
  port: z.string().regex(/^\d{0,5}$/),
});
type ScannerSyncSettings = z.infer<typeof ScannerSyncSettingsSchema>;
interface ScannerSyncStore extends ScannerSyncSettings {
  configure: (settings: Partial<ScannerSyncSettings>) => void;
}

/** Device-local sync choice; workspace backups never enable automatic writes. */
export const useScannerSyncStore = create<ScannerSyncStore>()(
  persist(
    (set) => ({
      enabled: false,
      fallbackProfileId: null,
      port: "8765",
      configure: (settings) => set(settings),
    }),
    {
      name: STORAGE_KEYS.scannerSync,
      version: 1,
      partialize: ({ enabled, fallbackProfileId, port }) => ({
        enabled,
        fallbackProfileId,
        port,
      }),
      merge: (persisted, current) => {
        const parsed = ScannerSyncSettingsSchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    }
  )
);
