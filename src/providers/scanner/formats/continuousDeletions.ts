import { z } from "zod";
import type { CapturedInventoryDeletions } from "@/domain/game-account/capturedInventory";
import type { AccountSnapshot } from "@/domain/game-account/schemas";

const DeletedIdsSchema = z
  .array(z.string().regex(/^[a-f0-9]{64}$/))
  .max(50_000)
  .refine((ids) => new Set(ids).size === ids.length);

const ContinuousDeletionsSchema = z
  .object({
    source: z.literal("HSR-Scanner"),
    version: z.literal(4),
    metadata: z
      .object({
        uid: z
          .union([z.string(), z.number().int().positive().safe()])
          .transform(String)
          .pipe(z.string().regex(/^\d{8,12}$/)),
      })
      .passthrough(),
    generator: z
      .object({
        name: z.literal("GOODScanner"),
        itemIdentity: z.literal("account-instance-v1"),
        deletedInstanceIds: z
          .object({ relics: DeletedIdsSchema, lightCones: DeletedIdsSchema })
          .strict(),
      })
      .passthrough(),
  })
  .passthrough();

/** Validate optional live observations without changing ordinary file imports. */
export function parseContinuousInventoryDeletions(
  input: unknown,
  account: AccountSnapshot
): CapturedInventoryDeletions | undefined {
  if (!input || typeof input !== "object" || !("generator" in input)) {
    return undefined;
  }
  const generator = input.generator;
  if (
    !generator ||
    typeof generator !== "object" ||
    !("deletedInstanceIds" in generator)
  ) {
    return undefined;
  }
  const parsed = ContinuousDeletionsSchema.parse(input);
  const uid = parsed.metadata.uid;
  if (uid !== account.uid) {
    throw new Error("CAPTURE_DELETION_UID_MISMATCH");
  }
  const { relics, lightCones } = parsed.generator.deletedInstanceIds;
  const presentRelics = new Set(account.relics.map((item) => item.key));
  const presentLightCones = new Set(account.lightCones.map((item) => item.key));
  if (
    relics.some((id) => presentRelics.has(`capture-v1:relic:${uid}:${id}`)) ||
    lightCones.some((id) =>
      presentLightCones.has(`capture-v1:light-cone:${uid}:${id}`)
    )
  ) {
    throw new Error("CAPTURE_DELETED_INSTANCE_STILL_PRESENT");
  }
  return { uid, relics, lightCones };
}
