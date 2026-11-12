import { create } from "zustand";
import { persist } from "zustand/middleware";
import { STORAGE_KEYS } from "@/config/identity";
import {
  type CharacterLightConeChoices,
  CharacterLightConeChoicesSchema,
} from "@/domain/build/lightConeChoices";
import {
  type BuildPresetSnapshot,
  type BuildPresetSubscription,
  reconcileBuildPreset,
} from "@/domain/build/presetSubscription";
import { equipRecommendedRelics } from "@/domain/build/recommendations";
import type {
  BuildConfiguration,
  ScoreProfile,
  TriageRules,
} from "@/domain/build/schemas";
import {
  replaceActiveAccountProfile,
  routeCapturedAccount,
  selectAccountProfile,
  synchronizeAccountProfiles,
  updateAccountProfile,
} from "@/domain/game-account/accountProfiles";
import type { CapturedInventoryDeletions } from "@/domain/game-account/capturedInventory";
import {
  type AccountImportMode,
  applyAccountImport,
} from "@/domain/game-account/merge";
import {
  type AccountSnapshot,
  AchievementCompletionSchema,
} from "@/domain/game-account/schemas";
import { migrateWorkspaceStore } from "./migration/workspace";
import {
  DEFAULT_WORKSPACE,
  type PersistedWorkspace,
  PersistedWorkspaceSchema,
  WORKSPACE_SCHEMA_VERSION,
} from "./schemas";

interface WorkspaceActions {
  applyRecommendedLoadout: (
    expectedAccount: AccountSnapshot,
    characterKey: string,
    relicKeys: readonly string[]
  ) => boolean;
  subscribeBuildPreset: (
    presetId: string,
    snapshot: BuildPresetSnapshot
  ) => void;
  hydrateBuildPreset: (presetId: string, snapshot: BuildPresetSnapshot) => void;
  detachBuildPreset: () => void;
  setCharacterLightCones: (characterId: string, ids: string[]) => void;
  duplicateBuild: (buildId: string, name: string) => void;
  moveBuild: (buildId: string, direction: "up" | "down") => void;
  replaceAccount: (account: AccountSnapshot) => void;
  setActiveAccountProfile: (profileId: string) => void;
  syncCapturedAccount: (
    account: AccountSnapshot,
    fallbackProfileId: string | null,
    deletions?: CapturedInventoryDeletions
  ) => string;
  applyAccountImport: (
    account: AccountSnapshot,
    mode: AccountImportMode
  ) => void;
  setSeriesAchievementStatus: (
    seriesIds: readonly number[],
    achievementId: number,
    completed: boolean,
    now?: Date
  ) => void;
  upsertBuild: (build: BuildConfiguration) => void;
  removeBuild: (buildId: string) => void;
  upsertScoreProfile: (profile: ScoreProfile) => void;
  removeScoreProfile: (profileId: string) => void;
  setTriageRules: (rules: TriageRules) => void;
  replaceBuildWorkspace: (value: {
    characterLightConeIds?: CharacterLightConeChoices;
    builds: BuildConfiguration[];
    scoreProfiles: ScoreProfile[];
    triageRules: TriageRules;
    buildPresetSubscription?: BuildPresetSubscription | null;
  }) => void;
  replaceWorkspace: (workspace: PersistedWorkspace) => void;
  clearWorkspace: () => void;
}

type WorkspaceState = PersistedWorkspace & WorkspaceActions;

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      ...structuredClone(DEFAULT_WORKSPACE),
      applyRecommendedLoadout: (expectedAccount, characterKey, relicKeys) => {
        let applied = false;
        set((state) => {
          if (state.account !== expectedAccount) return state;
          const result = equipRecommendedRelics(
            state.account,
            characterKey,
            relicKeys
          );
          if (result.status !== "applied") return state;
          applied = true;
          return replaceActiveAccountProfile(state, result.account);
        });
        return applied;
      },
      subscribeBuildPreset: (presetId, snapshot) => {
        const { builds, scoreProfiles, characterLightConeIds, triageRules } =
          structuredClone(snapshot);
        const baseline = {
          builds,
          scoreProfiles,
          characterLightConeIds,
          triageRules,
        };
        set({
          ...baseline,
          buildPresetSubscription: {
            presetId,
            baseline: structuredClone(baseline),
            deletedBuildIds: [],
          },
        });
      },
      hydrateBuildPreset: (presetId, snapshot) =>
        set((state) =>
          state.buildPresetSubscription?.presetId === presetId
            ? reconcileBuildPreset(
                state,
                state.buildPresetSubscription,
                snapshot
              )
            : state
        ),
      detachBuildPreset: () => set({ buildPresetSubscription: null }),
      setCharacterLightCones: (characterId, ids) =>
        set((state) => ({
          characterLightConeIds: CharacterLightConeChoicesSchema.parse({
            ...state.characterLightConeIds,
            [characterId]: ids,
          }),
        })),
      duplicateBuild: (buildId, name) =>
        set((state) => {
          const index = state.builds.findIndex((build) => build.id === buildId);
          const build = state.builds[index];
          const profile = state.scoreProfiles.find(
            (entry) => entry.id === build?.scoreProfileId
          );
          if (!build || !profile) return state;
          const scoreProfileId = `score:${crypto.randomUUID()}`;
          const copy = {
            ...structuredClone(build),
            id: `build:${crypto.randomUUID()}`,
            name,
            scoreProfileId,
          };
          return {
            builds: [
              ...state.builds.slice(0, index + 1),
              copy,
              ...state.builds.slice(index + 1),
            ],
            scoreProfiles: [
              ...state.scoreProfiles,
              { ...structuredClone(profile), id: scoreProfileId },
            ],
          };
        }),
      moveBuild: (buildId, direction) =>
        set((state) => {
          const index = state.builds.findIndex((build) => build.id === buildId);
          const build = state.builds[index];
          if (!build) return state;
          const siblings = state.builds.flatMap((entry, i) =>
            entry.characterDefinitionId === build.characterDefinitionId &&
            entry.category === build.category
              ? [i]
              : []
          );
          const target =
            siblings[siblings.indexOf(index) + (direction === "up" ? -1 : 1)];
          if (target === undefined) return state;
          const builds = [...state.builds];
          [builds[index], builds[target]] = [builds[target]!, build];
          return { builds };
        }),
      replaceAccount: (account) =>
        set((state) => replaceActiveAccountProfile(state, account)),
      setActiveAccountProfile: (profileId) =>
        set((state) => selectAccountProfile(state, profileId)),
      syncCapturedAccount: (account, fallbackProfileId, deletions) => {
        let profileId = "";
        set((state) => {
          const routed = routeCapturedAccount(
            state,
            account,
            fallbackProfileId,
            deletions
          );
          profileId = routed.profileId;
          return routed.state;
        });
        return profileId;
      },
      applyAccountImport: (account, mode) =>
        set((state) => {
          const current = synchronizeAccountProfiles(state);
          if (mode === "replace") {
            return replaceActiveAccountProfile(current, account);
          }
          const merged = applyAccountImport(current.account, account, mode);
          return current.activeAccountProfileId
            ? updateAccountProfile(
                current,
                current.activeAccountProfileId,
                merged
              )
            : replaceActiveAccountProfile(current, merged);
        }),
      setSeriesAchievementStatus: (
        seriesIds,
        achievementId,
        completed,
        now = new Date()
      ) =>
        set((state) => {
          const achievementIndex = seriesIds.indexOf(achievementId);
          if (achievementIndex < 0) return state;

          const currentCompletion = state.account
            ? state.account.achievementCompletion
            : state.localAchievementCompletion;
          const completedIds = new Set(currentCompletion?.completedIds ?? []);
          const affectedIds = completed
            ? seriesIds.slice(0, achievementIndex + 1)
            : seriesIds.slice(achievementIndex);
          for (const id of affectedIds) {
            if (!Number.isInteger(id) || id <= 0 || id > 0xffff_ffff) {
              continue;
            }
            if (completed) completedIds.add(id);
            else completedIds.delete(id);
          }

          const achievementCompletion = AchievementCompletionSchema.parse({
            ...currentCompletion,
            completedIds: [...completedIds].sort((left, right) => left - right),
            locallyModifiedAt: now.toISOString(),
          });
          return state.account
            ? replaceActiveAccountProfile(state, {
                ...state.account,
                achievementCompletion,
              })
            : { localAchievementCompletion: achievementCompletion };
        }),
      upsertBuild: (build) =>
        set((state) => ({
          builds: state.builds.some((candidate) => candidate.id === build.id)
            ? state.builds.map((candidate) =>
                candidate.id === build.id ? build : candidate
              )
            : [...state.builds, build],
        })),
      removeBuild: (buildId) =>
        set((state) => ({
          builds: state.builds.filter((build) => build.id !== buildId),
        })),
      upsertScoreProfile: (profile) =>
        set((state) => ({
          scoreProfiles: state.scoreProfiles.some(
            (candidate) => candidate.id === profile.id
          )
            ? state.scoreProfiles.map((candidate) =>
                candidate.id === profile.id ? profile : candidate
              )
            : [...state.scoreProfiles, profile],
        })),
      removeScoreProfile: (profileId) =>
        set((state) => ({
          scoreProfiles: state.scoreProfiles.filter(
            (profile) => profile.id !== profileId
          ),
          builds: state.builds.filter(
            (build) => build.scoreProfileId !== profileId
          ),
        })),
      setTriageRules: (triageRules) => set({ triageRules }),
      replaceBuildWorkspace: ({
        builds,
        scoreProfiles,
        triageRules,
        characterLightConeIds = {},
        buildPresetSubscription = null,
      }) =>
        set({
          builds,
          scoreProfiles,
          triageRules,
          characterLightConeIds,
          buildPresetSubscription,
        }),
      replaceWorkspace: (workspace) =>
        set(
          PersistedWorkspaceSchema.parse({
            ...workspace,
            ...synchronizeAccountProfiles(workspace),
          })
        ),
      clearWorkspace: () => set(structuredClone(DEFAULT_WORKSPACE)),
    }),
    {
      name: STORAGE_KEYS.workspace,
      version: WORKSPACE_SCHEMA_VERSION,
      partialize: (state) => ({
        schemaVersion: state.schemaVersion,
        characterLightConeIds: state.characterLightConeIds,
        ...synchronizeAccountProfiles(state),
        localAchievementCompletion: state.localAchievementCompletion,
        builds: state.builds,
        scoreProfiles: state.scoreProfiles,
        triageRules: state.triageRules,
        buildPresetSubscription: state.buildPresetSubscription,
      }),
      migrate: migrateWorkspaceStore,
      merge: (persistedState, currentState) => {
        const parsed = PersistedWorkspaceSchema.safeParse(persistedState);
        return parsed.success
          ? { ...currentState, ...parsed.data }
          : currentState;
      },
    }
  )
);
