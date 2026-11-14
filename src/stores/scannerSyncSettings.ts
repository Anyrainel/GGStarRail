import { z } from "zod";

export const ScannerSyncSettingsSchema = z.object({
  enabled: z.boolean(),
  port: z.string().regex(/^\d{0,5}$/),
});

export type ScannerSyncSettings = z.infer<typeof ScannerSyncSettingsSchema>;
