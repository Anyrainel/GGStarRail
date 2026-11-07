import { describe, expect, it } from "vitest";
import { applyAccountImport } from "@/domain/game-account/merge";
import {
  continuousInventory,
  rememberContinuousEquipment,
  requiresEquipmentReview,
} from "@/services/scanner/continuous";
import { makeAccountSnapshot } from "../../fixtures";

describe("continuous inventory safety", () => {
  it("preserves absent inventory, quests and achievement completion", () => {
    const current = makeAccountSnapshot();
    current.achievementCompletion = {
      completedIds: [12345],
      locallyModifiedAt: current.source.importedAt,
    };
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
    expect(incoming.questProgress).toBeUndefined();
    expect(incoming.achievementCompletion).toBeUndefined();
    const merged = applyAccountImport(current, incoming, "merge");
    expect(merged.relics).toEqual(current.relics);
    expect(merged.lightCones).toEqual(current.lightCones);
    expect(merged.questProgress).toEqual(current.questProgress);
    expect(merged.achievementCompletion).toEqual(current.achievementCompletion);
  });
  it("pauses possible upgrades without mistaking lock updates or additions for upgrades", () => {
    const previous = makeAccountSnapshot();
    const upgraded = {
      ...previous,
      relics: previous.relics.map((item) => ({
        ...item,
        key: "new-visible-key",
      })),
    };
    expect(requiresEquipmentReview(previous, upgraded)).toBe(true);
    const missing = rememberContinuousEquipment(previous, {
      ...previous,
      relics: [],
    });
    expect(requiresEquipmentReview(missing, upgraded)).toBe(true);
    expect(
      requiresEquipmentReview(previous, {
        ...previous,
        relics: previous.relics.map((item) => ({ ...item, locked: true })),
      })
    ).toBe(false);
    expect(
      requiresEquipmentReview(previous, {
        ...previous,
        relics: [
          ...previous.relics,
          { ...previous.relics[0]!, key: "new-item" },
        ],
      })
    ).toBe(false);
  });
});
