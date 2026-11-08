import { z } from "zod";
import { CharacterLightConeChoicesSchema } from "@/domain/build/lightConeChoices";
import { BuildPresetSubscriptionSchema } from "@/domain/build/presetSubscription";
import {
  BuildConfigurationSchema,
  ScoreProfileSchema,
  TriageRulesSchema,
} from "@/domain/build/schemas";
import {
  AccountSnapshotSchema,
  AchievementCompletionSchema,
} from "@/domain/game-account/schemas";

/** Workspace fields whose shape is shared by every supported store version. */
export const WORKSPACE_USER_FIELDS = {
  characterLightConeIds: CharacterLightConeChoicesSchema,
  localAchievementCompletion: AchievementCompletionSchema.default({
    completedIds: [],
  }),
  builds: z.array(BuildConfigurationSchema),
  scoreProfiles: z.array(ScoreProfileSchema),
  triageRules: TriageRulesSchema,
} as const;

export const WORKSPACE_SCHEMA_VERSION = 6;

export const PersistedWorkspaceSchema = z
  .object({
    schemaVersion: z.literal(WORKSPACE_SCHEMA_VERSION),
    account: AccountSnapshotSchema.nullable(),
    accountProfiles: z.record(
      z.string().min(1).max(128),
      AccountSnapshotSchema
    ),
    activeAccountProfileId: z.string().min(1).max(128).nullable(),
    ...WORKSPACE_USER_FIELDS,
    buildPresetSubscription: BuildPresetSubscriptionSchema.nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const active = value.activeAccountProfileId;
    const projected = active ? value.accountProfiles[active] : null;
    if (
      (active !== null && !projected) ||
      JSON.stringify(value.account) !== JSON.stringify(projected ?? null)
    ) {
      context.addIssue({
        code: "custom",
        message: "Account projection must match the active profile",
        path: ["activeAccountProfileId"],
      });
    }
    const uids = new Set<string>();
    for (const [id, account] of Object.entries(value.accountProfiles)) {
      if (account.uid && uids.has(account.uid)) {
        context.addIssue({
          code: "custom",
          message: "Duplicate account UID",
          path: ["accountProfiles", id, "uid"],
        });
      }
      if (account.uid) uids.add(account.uid);
    }
    const seen = new Set<string>();
    const addDuplicateIssues = (
      values: readonly { id: string }[],
      path: "builds" | "scoreProfiles"
    ) => {
      values.forEach(({ id }, index) => {
        if (seen.has(id)) {
          context.addIssue({
            code: "custom",
            message: `Duplicate ${path} id`,
            path: [path, index, "id"],
          });
        }
        seen.add(id);
      });
    };

    addDuplicateIssues(value.builds, "builds");
    addDuplicateIssues(value.scoreProfiles, "scoreProfiles");

    const profileIds = new Set(value.scoreProfiles.map(({ id }) => id));
    value.builds.forEach((build, index) => {
      if (!profileIds.has(build.scoreProfileId)) {
        context.addIssue({
          code: "custom",
          message: "Build references a missing Score Profile",
          path: ["builds", index, "scoreProfileId"],
        });
      }
    });
  });

export type PersistedWorkspace = z.infer<typeof PersistedWorkspaceSchema>;

export const DEFAULT_WORKSPACE: PersistedWorkspace = {
  schemaVersion: WORKSPACE_SCHEMA_VERSION,
  characterLightConeIds: {},
  account: null,
  accountProfiles: {},
  activeAccountProfileId: null,
  localAchievementCompletion: { completedIds: [] },
  builds: [],
  buildPresetSubscription: null,
  scoreProfiles: [],
  triageRules: {
    keepScoreAtLeast: 40,
    reviewScoreAtLeast: 20,
    protectLocked: true,
    protectEquipped: true,
  },
};
