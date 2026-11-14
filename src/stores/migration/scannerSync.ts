import {
  type ScannerSyncSettings,
  ScannerSyncSettingsSchema,
} from "@/stores/scannerSyncSettings";

export function migrateScannerSyncSettings(
  payload: unknown
): ScannerSyncSettings | null {
  // The unpublished v1 preference also stored fallbackProfileId: string | null.
  // Preserve consent/port and drop that target: UID-less captures now use only
  // an unbound Default. V1 is consolidated because origin has no sync store.
  const parsed = ScannerSyncSettingsSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}
