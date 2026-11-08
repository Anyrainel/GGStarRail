import { describe, expect, it } from "vitest";
import { applyAccountImport } from "@/domain/game-account/merge";
import { continuousInventory } from "@/services/scanner/continuous";
import { makeAccountSnapshot } from "../../fixtures";

describe("continuous inventory semantics", () => {
  it("downgrades live coverage and preserves absent inventory, quests and achievements", () => {
    const current = makeAccountSnapshot();
    current.achievementCompletion = { completedIds: [12345] };
    current.questProgress = {
      records: [{ id: 4000001, status: 3, progress: 1, counters: [] }],
      importedAt: current.source.importedAt,
    };
    const incoming = continuousInventory({
      ...current,
      relics: [],
      lightCones: [],
    });
    expect(incoming.source.coverage.relics).toBe("unknown");
    expect(current.source.coverage.relics).toBe("complete");
    expect(incoming.questProgress).toBeUndefined();
    expect(incoming.achievementCompletion).toBeUndefined();
    const merged = applyAccountImport(current, incoming, "merge");
    expect(merged.relics).toEqual(current.relics);
    expect(merged.lightCones).toEqual(current.lightCones);
    expect(merged.questProgress).toEqual(current.questProgress);
    expect(merged.achievementCompletion).toEqual(current.achievementCompletion);
  });
  it("updates trusted account-instance equipment through an upgrade with no duplicate", () => {
    const current = makeAccountSnapshot();
    const relicKey = `capture-v1:relic:${current.uid}:${"a".repeat(64)}`;
    current.relics[0]!.key = relicKey;
    current.characters[0]!.relicKeys = [relicKey];
    const incoming = continuousInventory({
      ...current,
      relics: current.relics.map((relic) => ({ ...relic, level: 14 })),
      source: {
        ...current.source,
        coverage: {
          characters: "unknown",
          lightCones: "unknown",
          relics: "unknown",
        },
      },
    });
    const merged = applyAccountImport(current, incoming, "merge");
    expect(merged.relics).toHaveLength(1);
    expect(merged.relics[0]).toMatchObject({ key: relicKey, level: 14 });
  });
  it("adopts a capture identity once and does not merge distinct identical capture instances", () => {
    const current = makeAccountSnapshot();
    current.relics[0]!.equippedCharacterKey = undefined;
    current.characters[0]!.relicKeys = [];
    const stableKey = `capture-v1:relic:${current.uid}:${"a".repeat(64)}`;
    const captured = {
      ...current,
      relics: [{ ...current.relics[0]!, key: stableKey }],
      source: {
        ...current.source,
        coverage: {
          characters: "unknown" as const,
          lightCones: "unknown" as const,
          relics: "unknown" as const,
        },
      },
    };
    const adopted = applyAccountImport(current, captured, "merge");
    expect(adopted.relics).toHaveLength(1);
    expect(adopted.relics[0]!.key).toBe(stableKey);
    const otherKey = `capture-v1:relic:${current.uid}:${"b".repeat(64)}`;
    const secondInstance = {
      ...captured,
      relics: [{ ...captured.relics[0]!, key: otherKey }],
    };
    const added = applyAccountImport(adopted, secondInstance, "merge");
    expect(added.relics.map((item) => item.key)).toEqual([stableKey, otherKey]);
    const upgraded = applyAccountImport(
      added,
      { ...captured, relics: [{ ...captured.relics[0]!, level: 14 }] },
      "merge"
    );
    expect(upgraded.relics).toHaveLength(2);
    expect(upgraded.relics.find((item) => item.key === stableKey)?.level).toBe(
      14
    );
  });
  it("keeps richer same-UID inventory when a partial live payload claims complete coverage", () => {
    const current = makeAccountSnapshot();
    const updatedKey = `capture-v1:relic:${current.uid}:${"a".repeat(64)}`;
    const absentKey = `capture-v1:relic:${current.uid}:${"b".repeat(64)}`;
    current.relics[0]!.key = updatedKey;
    current.characters[0]!.relicKeys = [updatedKey];
    current.relics.push({
      ...current.relics[0]!,
      key: absentKey,
      equippedCharacterKey: undefined,
    });
    current.lightCones.push({
      ...current.lightCones[0]!,
      key: "another-owned-cone",
      equippedCharacterKey: undefined,
    });
    const structuralBaseline = {
      ...current,
      relics: [{ ...current.relics[0]!, level: 14 }],
      lightCones: [current.lightCones[0]!],
    };
    expect(structuralBaseline.source.coverage.relics).toBe("complete");
    const merged = applyAccountImport(
      current,
      continuousInventory(structuralBaseline),
      "merge"
    );
    expect(merged.relics).toHaveLength(2);
    expect(merged.relics.find((item) => item.key === updatedKey)?.level).toBe(
      14
    );
    expect(
      merged.relics.filter((item) => item.key === updatedKey)
    ).toHaveLength(1);
    expect(merged.relics.find((item) => item.key === absentKey)).toEqual(
      current.relics[1]
    );
    expect(merged.lightCones).toHaveLength(2);
    // Explicit normal-file imports retain their declared replacement semantics.
    const manual = applyAccountImport(current, structuralBaseline, "merge");
    expect(manual.relics).toHaveLength(1);
    expect(manual.lightCones).toHaveLength(1);
  });
});
