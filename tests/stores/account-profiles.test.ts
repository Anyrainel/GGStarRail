import { afterEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS } from "@/config/identity";
import {
  accountLabel,
  DEFAULT_ACCOUNT_PROFILE_ID,
} from "@/domain/game-account/accountProfiles";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import {
  createBackupEnvelope,
  parseBackup,
  serializeBackup,
} from "@/services/backup/workspace";
import { continuousInventory } from "@/services/scanner/continuous";
import {
  DEFAULT_WORKSPACE,
  PersistedWorkspaceSchema,
  WORKSPACE_SCHEMA_VERSION,
} from "@/stores/schemas";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { makeAccountSnapshot } from "../fixtures";

function account(uid?: string, nickname = "Trailblazer"): AccountSnapshot {
  return { ...makeAccountSnapshot(), uid, nickname };
}

afterEach(() => {
  useWorkspaceStore.getState().clearWorkspace();
  localStorage.removeItem(STORAGE_KEYS.workspace);
});

describe("account profile routing", () => {
  it("applies cumulative capture deletions and upgrades while retaining absent manual inventory", () => {
    const original = account("600000001");
    const removedRelic = "a".repeat(64);
    const upgradedRelic = "b".repeat(64);
    const removedCone = "c".repeat(64);
    original.relics[0]!.key =
      `capture-v1:relic:${original.uid}:${removedRelic}`;
    original.lightCones[0]!.key =
      `capture-v1:light-cone:${original.uid}:${removedCone}`;
    original.characters[0]!.relicKeys = [original.relics[0]!.key];
    original.characters[0]!.lightConeKey = original.lightCones[0]!.key;
    original.relics.push(
      {
        ...original.relics[0]!,
        key: `capture-v1:relic:${original.uid}:${upgradedRelic}`,
        level: 12,
        equippedCharacterKey: undefined,
      },
      {
        ...original.relics[0]!,
        key: "legacy:relic",
        equippedCharacterKey: undefined,
      }
    );
    original.lightCones.push({
      ...original.lightCones[0]!,
      key: "manual:cone",
      equippedCharacterKey: undefined,
    });
    original.achievementCompletion = { completedIds: [12345] };
    original.questProgress = {
      records: [{ id: 4000001, status: 3, progress: 1, counters: [] }],
      importedAt: original.source.importedAt,
    };
    const store = useWorkspaceStore.getState();
    store.replaceAccount(original);
    const incoming = continuousInventory({
      ...original,
      characters: [],
      relics: [{ ...original.relics[1]!, level: 14 }],
      lightCones: [],
    });
    const deletions = {
      uid: original.uid!,
      relics: [removedRelic],
      lightCones: [removedCone],
    };
    store.syncCapturedAccount(incoming, deletions);
    const merged = useWorkspaceStore.getState().account!;
    expect(merged.relics.map((item) => [item.key, item.level])).toEqual([
      [original.relics[1]!.key, 14],
      ["legacy:relic", 15],
    ]);
    expect(merged.lightCones.map((item) => item.key)).toEqual(["manual:cone"]);
    expect(merged.characters[0]!.relicKeys).toEqual([]);
    expect(merged.characters[0]!.lightConeKey).toBeUndefined();
    expect(merged.achievementCompletion).toEqual(
      original.achievementCompletion
    );
    expect(merged.questProgress).toEqual(original.questProgress);
    // Repeated cumulative observations remain harmless after missed polls.
    store.syncCapturedAccount(incoming, deletions);
    expect(useWorkspaceStore.getState().account).toEqual(merged);
  });

  it("deletes the final captured items only in the routed UID profile", () => {
    const store = useWorkspaceStore.getState();
    const id = "a".repeat(64);
    function captured(uid: string) {
      const value = account(uid);
      value.relics[0]!.key = `capture-v1:relic:${uid}:${id}`;
      value.lightCones[0]!.key = `capture-v1:light-cone:${uid}:${id}`;
      value.characters[0]!.relicKeys = [value.relics[0]!.key];
      value.characters[0]!.lightConeKey = value.lightCones[0]!.key;
      return value;
    }
    const first = store.syncCapturedAccount(captured("600000001"));
    const secondAccount = captured("700000002");
    const second = store.syncCapturedAccount(secondAccount);
    const firstBefore = useWorkspaceStore.getState().accountProfiles[first];
    const empty = continuousInventory({
      ...secondAccount,
      characters: [],
      relics: [],
      lightCones: [],
    });
    const deletions = {
      uid: secondAccount.uid!,
      relics: [id],
      lightCones: [id],
    };
    // No intermediate revisions are required: the latest cumulative list suffices.
    expect(store.syncCapturedAccount(empty, deletions)).toBe(second);
    const state = useWorkspaceStore.getState();
    expect(state.activeAccountProfileId).toBe(first);
    expect(state.accountProfiles[first]).toBe(firstBefore);
    expect(state.accountProfiles[second]?.relics).toEqual([]);
    expect(state.accountProfiles[second]?.lightCones).toEqual([]);
    expect(state.accountProfiles[second]?.characters[0]).toMatchObject({
      relicKeys: [],
    });
    store.syncCapturedAccount(empty, deletions);
    expect(useWorkspaceStore.getState().accountProfiles[second]).toEqual(
      state.accountProfiles[second]
    );
  });

  it("rejects deletions without matching capture UID before changing any profile", () => {
    const store = useWorkspaceStore.getState();
    store.replaceAccount(account("600000001"));
    const before = useWorkspaceStore.getState();
    const deletions = {
      uid: "700000002",
      relics: ["a".repeat(64)],
      lightCones: [],
    };
    expect(() =>
      store.syncCapturedAccount(account("600000001"), deletions)
    ).toThrow("CAPTURE_DELETION_UID_MISMATCH");
    expect(() => store.syncCapturedAccount(account(), deletions)).toThrow(
      "CAPTURE_DELETION_UID_MISMATCH"
    );
    expect(useWorkspaceStore.getState()).toBe(before);
  });

  it("keeps separate UIDs and updates a background account without changing selection", () => {
    const store = useWorkspaceStore.getState();
    const first = store.syncCapturedAccount(account("600000001", "First"));
    const second = store.syncCapturedAccount(account("700000002", "Second"));
    expect(second).not.toBe(first);
    expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(first);
    const destination = store.syncCapturedAccount({
      ...account("700000002", "Updated"),
      trailblazeLevel: 71,
    });
    expect(destination).toBe(second);
    expect(useWorkspaceStore.getState().account?.nickname).toBe("First");
    expect(
      useWorkspaceStore.getState().accountProfiles[second]?.trailblazeLevel
    ).toBe(71);
    store.setActiveAccountProfile(second);
    expect(useWorkspaceStore.getState().account?.nickname).toBe("Updated");
  });

  it("binds Default in place and preserves its settings identity and missing sections", () => {
    const legacy = account();
    legacy.achievementCompletion = { completedIds: [101] };
    legacy.questProgress = {
      records: [{ id: 4000001, status: 3, progress: 100, counters: [2] }],
      importedAt: legacy.source.importedAt,
    };
    const store = useWorkspaceStore.getState();
    store.replaceAccount(legacy);
    const incoming = {
      ...account("600000001"),
      profileId: "scanner:temporary-provider-id",
    };
    const id = store.syncCapturedAccount(incoming);
    expect(id).toBe("uid:600000001");
    expect(useWorkspaceStore.getState().accountProfiles[id]?.uid).toBe(
      incoming.uid
    );
    expect(Object.keys(useWorkspaceStore.getState().accountProfiles)).toEqual([
      id,
    ]);
    expect(useWorkspaceStore.getState().account).toMatchObject({
      profileId: legacy.profileId,
      achievementCompletion: legacy.achievementCompletion,
      questProgress: legacy.questProgress,
    });
    expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(id);
  });

  it.each(["manual", "capture"])(
    "binds inactive Default via %s without losing a known account",
    (source) => {
      const store = useWorkspaceStore.getState();
      const first = store.syncCapturedAccount(account("600000001", "First"));
      store.syncCapturedAccount(account(undefined, "默认档案"));
      const incoming = { ...account("700000002"), nickname: undefined };
      if (source === "manual") store.applyAccountImport(incoming, "replace");
      else store.syncCapturedAccount(incoming);
      const state = useWorkspaceStore.getState();
      expect(state.activeAccountProfileId).toBe(
        source === "capture" ? first : "uid:700000002"
      );
      expect(state.accountProfiles[first]?.nickname).toBe("First");
      expect(state.accountProfiles.default).toBeUndefined();
      expect(
        accountLabel(state.accountProfiles["uid:700000002"]!, "Default")
      ).toBe("700000002");
      store.syncCapturedAccount(account("700000002", "Player"));
      store.syncCapturedAccount(account("700000002", "Default"));
      expect(
        useWorkspaceStore.getState().accountProfiles["uid:700000002"]?.nickname
      ).toBe("Player");
      expect(
        Object.keys(useWorkspaceStore.getState().accountProfiles)
      ).toHaveLength(2);
    }
  );

  it("preserves Default when the captured UID already has a destination", () => {
    const store = useWorkspaceStore.getState();
    const defaultAccount = account(undefined, "Default data");
    const known = account("600000001", "Known");
    const knownId = "uid:600000001";
    store.replaceWorkspace({
      ...structuredClone(DEFAULT_WORKSPACE),
      account: defaultAccount,
      accountProfiles: { default: defaultAccount, [knownId]: known },
      activeAccountProfileId: "default",
    });
    const savedDefault = useWorkspaceStore.getState().account;
    store.syncCapturedAccount(account("600000001", "Updated"));
    expect(useWorkspaceStore.getState().accountProfiles.default).toBe(
      savedDefault
    );
    expect(
      useWorkspaceStore.getState().accountProfiles[knownId]?.nickname
    ).toBe("Updated");
    expect(
      Object.keys(useWorkspaceStore.getState().accountProfiles)
    ).toHaveLength(2);
  });

  it("augments an active unidentified Default during a normal file replacement", () => {
    const store = useWorkspaceStore.getState();
    const legacy = account();
    legacy.achievementCompletion = { completedIds: [101] };
    store.replaceAccount(legacy);
    store.applyAccountImport(
      { ...account("600000001", "Identified"), profileId: "provider:new" },
      "replace"
    );
    const state = useWorkspaceStore.getState();
    expect(state.activeAccountProfileId).toBe("uid:600000001");
    expect(Object.keys(state.accountProfiles)).toEqual(["uid:600000001"]);
    expect(state.account).toMatchObject({
      uid: "600000001",
      nickname: "Identified",
      profileId: legacy.profileId,
      achievementCompletion: legacy.achievementCompletion,
    });
    store.applyAccountImport(account("700000002"), "replace");
    expect(useWorkspaceStore.getState().activeAccountProfileId).not.toBe(
      "default"
    );
    expect(
      useWorkspaceStore.getState().accountProfiles["uid:600000001"]?.uid
    ).toBe("600000001");
  });

  it("creates anonymous Default while viewing a known UID and updates only Default on later captures", () => {
    const store = useWorkspaceStore.getState();
    const first = store.syncCapturedAccount(account("600000001", "First"));
    const second = store.syncCapturedAccount(account("700000002", "Second"));
    store.setActiveAccountProfile(second);
    const destination = store.syncCapturedAccount({
      ...account(undefined, "Unverified scanner name"),
      trailblazeLevel: 72,
    });
    const current = useWorkspaceStore.getState();
    expect(destination).toBe(DEFAULT_ACCOUNT_PROFILE_ID);
    expect(current.activeAccountProfileId).toBe(second);
    expect(current.accountProfiles[first]?.nickname).toBe("First");
    expect(current.accountProfiles[second]?.nickname).toBe("Second");
    expect(current.accountProfiles[destination]).toMatchObject({
      uid: undefined,
      trailblazeLevel: 72,
    });
    const previousFirst = current.accountProfiles[first];
    const previousSecond = current.accountProfiles[second];
    store.syncCapturedAccount({ ...account(), trailblazeLevel: 73 });
    expect(
      useWorkspaceStore.getState().accountProfiles.default?.trailblazeLevel
    ).toBe(73);
    expect(useWorkspaceStore.getState().accountProfiles[first]).toBe(
      previousFirst
    );
    expect(useWorkspaceStore.getState().accountProfiles[second]).toBe(
      previousSecond
    );
  });

  it("creates one Default for repeated identity-less initial capture", () => {
    const store = useWorkspaceStore.getState();
    const first = store.syncCapturedAccount(account());
    expect(store.syncCapturedAccount(account())).toBe(first);
    expect(Object.keys(useWorkspaceStore.getState().accountProfiles)).toEqual([
      "default",
    ]);
  });

  it.each(["hydration", "backup"])(
    "preserves a legacy UID-bound Default through %s before routing anonymous captures",
    async (boundary) => {
      const store = useWorkspaceStore.getState();
      const legacyAccount = account("600000001", "Legacy Main");
      legacyAccount.achievementCompletion = { completedIds: [12345] };
      const {
        accountProfiles: _profiles,
        activeAccountProfileId: _active,
        ...legacyFields
      } = structuredClone(DEFAULT_WORKSPACE);
      const legacyWorkspace = {
        ...legacyFields,
        schemaVersion: 5,
        account: legacyAccount,
      };
      if (boundary === "hydration") {
        localStorage.setItem(
          STORAGE_KEYS.workspace,
          JSON.stringify({ version: 5, state: legacyWorkspace })
        );
        await useWorkspaceStore.persist.rehydrate();
      } else {
        const parsed = parseBackup(
          JSON.stringify({
            ...createBackupEnvelope(DEFAULT_WORKSPACE),
            payload: legacyWorkspace,
          })
        );
        store.replaceWorkspace(parsed.payload);
      }
      expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(
        "default"
      );
      const previous = useWorkspaceStore.getState().account;
      const target = store.syncCapturedAccount(account());
      const after = useWorkspaceStore.getState();
      expect(target).toBe("default");
      expect(after.accountProfiles.default?.uid).toBeUndefined();
      expect(after.accountProfiles["uid:600000001"]).toBe(previous);
      expect(after.activeAccountProfileId).toBe("uid:600000001");
      expect(after.account).toBe(previous);
      expect(after.accountProfiles["uid:600000001"]?.profileId).toBe(
        legacyAccount.profileId
      );
      expect(
        after.accountProfiles["uid:600000001"]?.achievementCompletion
      ).toEqual(legacyAccount.achievementCompletion);
    }
  );

  it("creates a collision-free key without replacing another profile", () => {
    const first = account("700000002");
    useWorkspaceStore.getState().replaceWorkspace({
      ...structuredClone(DEFAULT_WORKSPACE),
      account: first,
      accountProfiles: { "uid:600000001": first },
      activeAccountProfileId: "uid:600000001",
    });
    const id = useWorkspaceStore
      .getState()
      .syncCapturedAccount(account("600000001"));
    expect(id).toBe("uid:600000001:2");
    expect(
      useWorkspaceStore.getState().accountProfiles["uid:600000001"]?.uid
    ).toBe("700000002");
  });

  it("keeps account mutation actions synchronized with selection and persistence", async () => {
    const store = useWorkspaceStore.getState();
    store.replaceAccount(account("600000001"));
    const first = useWorkspaceStore.getState().activeAccountProfileId!;
    store.setSeriesAchievementStatus([101, 102], 102, true);
    const edited = useWorkspaceStore.getState().account;
    expect(useWorkspaceStore.getState().accountProfiles[first]).toBe(edited);
    store.applyAccountImport(account("700000002"), "replace");
    const second = useWorkspaceStore.getState().activeAccountProfileId!;
    expect(second).not.toBe(first);
    store.setActiveAccountProfile(first);
    expect(useWorkspaceStore.getState().account).toBe(edited);
    store.replaceAccount({ ...edited!, trailblazeLevel: 73 });
    expect(
      useWorkspaceStore.getState().accountProfiles[first]?.trailblazeLevel
    ).toBe(73);
    store.applyAccountImport(account("600000001"), "merge");
    expect(useWorkspaceStore.getState().accountProfiles[first]).toBe(
      useWorkspaceStore.getState().account
    );
    const saved = localStorage.getItem(STORAGE_KEYS.workspace)!;
    store.clearWorkspace();
    localStorage.setItem(STORAGE_KEYS.workspace, saved);
    await useWorkspaceStore.persist.rehydrate();
    expect(useWorkspaceStore.getState().activeAccountProfileId).toBe(first);
    expect(
      Object.keys(useWorkspaceStore.getState().accountProfiles)
    ).toHaveLength(2);
    expect(useWorkspaceStore.getState().account).toEqual(
      useWorkspaceStore.getState().accountProfiles[first]
    );
  });
});

describe("multi-profile workspace compatibility", () => {
  it.each([1, 2, 3, 4, 5])(
    "preserves released workspace v%i through public hydration and backup",
    async (version) => {
      const {
        accountProfiles: _profiles,
        activeAccountProfileId: _active,
        buildPresetSubscription: _subscription,
        ...fields
      } = structuredClone(DEFAULT_WORKSPACE);
      const oldAccount = {
        ...account(undefined, "Legacy Default"),
        schemaVersion: version === 1 ? 3 : version === 5 ? 5 : 4,
        achievementCompletion: { completedIds: [101] },
      };
      const previous = {
        ...fields,
        schemaVersion: version,
        account: oldAccount,
        characterLightConeIds: { "1101": ["20001"] },
        localAchievementCompletion: { completedIds: [103] },
        triageRules: { ...fields.triageRules, keepScoreAtLeast: 77 },
        ...(version >= 4 ? { buildPresetSubscription: null } : {}),
      };
      localStorage.setItem(
        STORAGE_KEYS.workspace,
        JSON.stringify({ version, state: previous })
      );
      await useWorkspaceStore.persist.rehydrate();
      const hydrated = useWorkspaceStore.getState();
      expect(hydrated.schemaVersion).toBe(WORKSPACE_SCHEMA_VERSION);
      expect(hydrated.activeAccountProfileId).toBe("default");
      expect(hydrated.accountProfiles.default).toEqual(hydrated.account);
      expect(hydrated.account).toMatchObject({
        schemaVersion: 5,
        profileId: oldAccount.profileId,
        nickname: oldAccount.nickname,
        achievementCompletion: oldAccount.achievementCompletion,
      });
      expect(hydrated.characterLightConeIds).toEqual(
        previous.characterLightConeIds
      );
      expect(hydrated.localAchievementCompletion).toEqual(
        previous.localAchievementCompletion
      );
      expect(hydrated.triageRules).toEqual(previous.triageRules);
      const backup = createBackupEnvelope(DEFAULT_WORKSPACE);
      const restored = parseBackup(
        JSON.stringify({ ...backup, payload: previous })
      ).payload;
      expect(restored.accountProfiles.default).toEqual(hydrated.account);
      expect(restored.activeAccountProfileId).toBe("default");
      expect(restored.triageRules).toEqual(previous.triageRules);
    }
  );

  it("backs up every profile, restores the selection, and rejects hidden credentials", () => {
    const store = useWorkspaceStore.getState();
    const first = store.syncCapturedAccount(account("600000001"));
    const second = store.syncCapturedAccount(account("700000002"));
    store.setActiveAccountProfile(second);
    const workspace = JSON.parse(
      localStorage.getItem(STORAGE_KEYS.workspace)!
    ).state;
    const backup = parseBackup(serializeBackup(workspace));
    expect(Object.keys(backup.payload.accountProfiles)).toHaveLength(2);
    expect(backup.payload.activeAccountProfileId).toBe(second);
    expect(backup.payload.account?.uid).toBe("700000002");
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...backup,
          payload: {
            ...backup.payload,
            accountProfiles: {
              ...backup.payload.accountProfiles,
              [first]: {
                ...backup.payload.accountProfiles[first],
                cookie_token_v2: "sensitive",
              },
            },
          },
        })
      )
    ).toThrow(/Sensitive field/);
  });

  it("rejects ambiguous UID duplicates and an inconsistent active projection", () => {
    const original = account("600000001");
    expect(
      PersistedWorkspaceSchema.safeParse({
        ...DEFAULT_WORKSPACE,
        account: original,
        accountProfiles: { first: original, second: original },
        activeAccountProfileId: "first",
      }).success
    ).toBe(false);
    expect(
      PersistedWorkspaceSchema.safeParse({
        ...DEFAULT_WORKSPACE,
        account: original,
        accountProfiles: { first: original },
        activeAccountProfileId: "missing",
      }).success
    ).toBe(false);
  });
});
