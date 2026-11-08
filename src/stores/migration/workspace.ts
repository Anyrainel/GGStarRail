import { z } from "zod";
import { BuildPresetSubscriptionSchema } from "@/domain/build/presetSubscription";
import { legacyAccountProfiles } from "@/domain/game-account/accountProfiles";
import {
  DEFAULT_WORKSPACE,
  type PersistedWorkspace,
  PersistedWorkspaceSchema,
  WORKSPACE_SCHEMA_VERSION,
  WORKSPACE_USER_FIELDS,
} from "@/stores/schemas";
import { MigratingAccountSnapshotSchema } from "./account";

// Published workspace v1 held account v3; v2 held canonical account v4.
// The unpublished Quest branch used persist v2 with workspace v1/account v4.
// Workspace v1-v5 held one account. V6 keeps it as the active projection and
// wraps that exact account under Default, retaining its provider profileId and
// all account-specific settings keyed by it. Workspace settings stay unchanged.
const PreviousWorkspaceFields = {
  account: MigratingAccountSnapshotSchema.nullable(),
  ...WORKSPACE_USER_FIELDS,
} as const;

const PreviousWorkspaceSchema = z.union([
  z
    .object({
      schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      ...PreviousWorkspaceFields,
    })
    .strict(),
  z
    .object({
      // V4 builds lacked enabled, roles and minimumEidolon; schema defaults
      // retain enabled, unassigned and E0 at every compatibility boundary.
      schemaVersion: z.union([z.literal(4), z.literal(5)]),
      ...PreviousWorkspaceFields,
      buildPresetSubscription: BuildPresetSubscriptionSchema.nullable(),
    })
    .strict(),
]);

export function migrateWorkspacePayload(
  payload: unknown
): PersistedWorkspace | null {
  const current = PersistedWorkspaceSchema.safeParse(payload);
  if (current.success) return current.data;
  const previous = PreviousWorkspaceSchema.safeParse(payload);
  if (!previous.success) return null;
  const migrated = PersistedWorkspaceSchema.safeParse({
    buildPresetSubscription: null,
    ...previous.data,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    ...legacyAccountProfiles(previous.data.account),
  });
  return migrated.success ? migrated.data : null;
}

export function migrateWorkspaceStore(
  persistedState: unknown,
  persistedVersion: number
): PersistedWorkspace {
  const migrated = [1, 2, 3, 4, 5, WORKSPACE_SCHEMA_VERSION].includes(
    persistedVersion
  )
    ? migrateWorkspacePayload(persistedState)
    : null;
  return migrated ?? structuredClone(DEFAULT_WORKSPACE);
}
