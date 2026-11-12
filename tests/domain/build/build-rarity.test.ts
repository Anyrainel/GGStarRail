import { beforeAll, describe, expect, it } from "vitest";
import { evaluateBuildCompletion } from "@/domain/build/completion";
import {
  BUILD_SLOT_ORDER,
  evaluateEquippedBuild,
  recommendBuildLoadout,
} from "@/domain/build/evaluation";
import {
  deriveBuildFilters,
  evaluateBuildFilter,
} from "@/domain/build/filters";
import {
  equipRecommendedRelics,
  recommendCharacterEquipment,
} from "@/domain/build/recommendations";
import type { BuildConfiguration, ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import {
  AccountSnapshotSchema,
  type Relic,
  type RelicSlot,
} from "@/domain/game-account/schemas";
import { RELIC_SLOT_BY_CATALOG_SLOT, STAT_IDS } from "@/domain/stats";
import { generatedRelicMainStatDisplayValues } from "@/providers/relicMainStat";
import {
  type BuildReferences,
  createRelicScoringContext,
  loadBuildReferences,
} from "@/services/catalog/buildReferences";
import { makeAccountSnapshot } from "../../fixtures";

const profile: ScoreProfile = {
  id: "score:rarity",
  statWeights: {},
  includeMainStat: true,
  mainStatWeight: 1,
  gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
};
const mains: Record<RelicSlot, string> = {
  head: STAT_IDS.hp,
  hands: STAT_IDS.atk,
  body: STAT_IDS.critRate,
  feet: STAT_IDS.spd,
  planarSphere: STAT_IDS.iceDmg,
  linkRope: STAT_IDS.energyRegenRate,
};
let references: BuildReferences;
let cavern: BuildConfiguration;
let planar: BuildConfiguration;

beforeAll(async () => {
  references = await loadBuildReferences();
  const pieces = [...references.relicPieces.byId.values()];
  const cavernPiece = pieces.find(
    (piece) =>
      piece.rarity === 5 &&
      piece.slot === "HEAD" &&
      pieces.some(
        (other) =>
          other.rarity === 4 &&
          other.slot === "HEAD" &&
          other.set_id === piece.set_id
      )
  );
  const planarPiece = pieces.find(
    (piece) => piece.rarity === 5 && piece.slot === "NECK"
  );
  if (!cavernPiece || !planarPiece)
    throw new Error(
      "Missing shared-rarity Cavern or five-star Planar references"
    );
  cavern = {
    id: "build:rarity:cavern",
    characterDefinitionId: "1001",
    scoreProfileId: profile.id,
    category: "cavern",
    cavern: { mode: "four-piece", setId: cavernPiece.set_id },
    preferredMainStats: { body: [mains.body], feet: [mains.feet] },
  };
  planar = {
    id: "build:rarity:planar",
    characterDefinitionId: "1001",
    scoreProfileId: profile.id,
    category: "planar",
    planarSetId: planarPiece.set_id,
    preferredMainStats: {
      planarSphere: [mains.planarSphere],
      linkRope: [mains.linkRope],
    },
  };
});

function relic(slot: RelicSlot, rarity = 5, level?: number): Relic {
  const setId =
    slot === "planarSphere" || slot === "linkRope"
      ? planar.category === "planar" && planar.planarSetId
      : cavern.category === "cavern" &&
        cavern.cavern.mode === "four-piece" &&
        cavern.cavern.setId;
  const piece = [...references.relicPieces.byId.values()].find(
    (entry) =>
      entry.rarity === rarity &&
      entry.set_id === setId &&
      RELIC_SLOT_BY_CATALOG_SLOT[entry.slot] === slot
  );
  if (!piece) throw new Error(`Missing ${rarity}-star ${slot} reference`);
  const enhancement = level ?? piece.max_level;
  return {
    key: `relic:rarity:${rarity}:${slot}`,
    definitionId: piece.id,
    setId: piece.set_id,
    slot,
    rarity,
    level: enhancement,
    mainStat: {
      statId: mains[slot],
      value: generatedRelicMainStatDisplayValues(
        piece,
        mains[slot],
        enhancement,
        references.properties.properties,
        references.progression.relic_main_affixes
      ).uiRounded,
    },
    substats: [],
    locked: false,
    discarded: false,
  };
}

function accountWith(relics: Relic[]) {
  return AccountSnapshotSchema.parse({
    ...makeAccountSnapshot(),
    characters: [
      {
        key: "character:1001",
        definitionId: "1001",
        pathId: "preservation",
        combatTypeId: "ice",
        level: 80,
        ascension: 6,
        eidolon: 0,
        traces: {},
        relicKeys: relics
          .filter((entry) => entry.equippedCharacterKey === "character:1001")
          .map((entry) => entry.key),
      },
    ],
    lightCones: [],
    relics,
  });
}

describe("five-star-only HSR build targets", () => {
  it("rejects a perfect four-star filter match while preserving its raw inventory score", () => {
    const context = createRelicScoringContext(references);
    const four = relic("head", 4);
    const filter = deriveBuildFilters(cavern, profile).find(
      (entry) => entry.slot === "head"
    );
    if (!filter) throw new Error("Missing Head build filter");

    expect(scoreRelic(four, profile, context, cavern).total).toBe(100);
    expect(evaluateBuildFilter(four, filter, 100)).toMatchObject({
      structuralMatch: false,
      matches: false,
    });
    expect(evaluateBuildFilter(relic("head"), filter, 100)).toMatchObject({
      structuralMatch: true,
      matches: true,
    });
  });

  it("selects the weaker five-star candidate over a raw 100-point four-star in every build proposal", () => {
    const context = createRelicScoringContext(references);
    const four = {
      ...relic("head", 4),
      equippedCharacterKey: "character:1001",
    };
    const five = relic("head", 5, 6);
    const account = accountWith([
      four,
      five,
      ...BUILD_SLOT_ORDER.filter((slot) => slot !== "head").map((slot) =>
        relic(slot)
      ),
    ]);
    expect(scoreRelic(four, profile, context).total).toBe(100);
    expect(scoreRelic(five, profile, context).total).toBeLessThan(100);

    const loadout = recommendBuildLoadout(account, cavern, profile, context);
    expect(loadout.complete).toBe(true);
    expect(loadout.selected.head?.relic.key).toBe(five.key);
    const completion = evaluateBuildCompletion(
      account,
      cavern,
      profile,
      context
    );
    expect(completion.complete).toBe(true);
    expect(
      completion.slots.find((entry) => entry.slot === "head")
    ).toMatchObject({
      candidateCount: 1,
      acceptedCount: 1,
      relic: { key: five.key },
    });
    const recommendation = recommendCharacterEquipment(
      account,
      "character:1001",
      [cavern, planar],
      [profile],
      context
    );
    expect(recommendation.complete).toBe(true);
    expect(recommendation.selected.head?.relic.key).toBe(five.key);
    expect(recommendation.current.head).toBeUndefined();
    expect(recommendation.changedSlots).toContain("head");
    expect(account.relics).toContainEqual(four);
  });

  it("does not count an equipped four-star toward set or slot completion", () => {
    const context = createRelicScoringContext(references);
    const account = accountWith(
      BUILD_SLOT_ORDER.map((slot) => ({
        ...relic(slot, slot === "head" ? 4 : 5),
        equippedCharacterKey: "character:1001",
      }))
    );
    const equipped = evaluateEquippedBuild(account, cavern, profile, context);
    expect(equipped).toMatchObject({
      complete: false,
      cavernSetComplete: false,
      filterCriteriaComplete: false,
      missingSlots: ["head"],
    });
    expect(equipped.selected.head).toBeUndefined();
    const completion = evaluateBuildCompletion(
      account,
      cavern,
      profile,
      context
    );
    expect(completion.complete).toBe(false);
    expect(completion.acceptedCount).toBe(3);
    expect(
      completion.slots.find((entry) => entry.slot === "head")
    ).toMatchObject({
      candidateCount: 0,
      acceptedCount: 0,
      relic: null,
      status: "missing",
    });
    const recommendation = recommendCharacterEquipment(
      account,
      "character:1001",
      [cavern, planar],
      [profile],
      context
    );
    expect(recommendation.complete).toBe(false);
    expect(recommendation.currentSetComplete).toBe(false);
    expect(recommendation.missingSlots).toEqual(["head"]);
  });

  it("rejects forged six-slot equip keys containing a four-star before mutating equipment", () => {
    const fiveStars = BUILD_SLOT_ORDER.map((slot) => relic(slot));
    const four = relic("head", 4);
    const account = accountWith([...fiveStars, four]);
    const validKeys = fiveStars.map((entry) => entry.key);
    expect(
      equipRecommendedRelics(account, "character:1001", validKeys).status
    ).toBe("applied");
    const forgedKeys = [four.key, ...validKeys.slice(1)];
    expect(
      equipRecommendedRelics(account, "character:1001", forgedKeys)
    ).toEqual({
      status: "unavailable",
    });
    expect(account.characters[0]?.relicKeys).toEqual([]);
    expect(account.relics.every((entry) => !entry.equippedCharacterKey)).toBe(
      true
    );
  });
});
