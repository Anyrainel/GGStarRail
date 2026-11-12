import { beforeAll, describe, expect, it } from "vitest";
import type { ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import type { Relic } from "@/domain/game-account/schemas";
import { decimalToAccountStat, STAT_IDS } from "@/domain/stats";
import {
  type BuildReferences,
  createRelicScoringContext,
  loadBuildReferences,
} from "@/services/catalog/buildReferences";

let references: BuildReferences;

beforeAll(async () => {
  references = await loadBuildReferences();
});

function profile(statWeights: ScoreProfile["statWeights"]): ScoreProfile {
  return {
    id: "score:attainable-substats",
    statWeights,
    includeMainStat: false,
    mainStatWeight: 0,
    gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
  };
}

function maximizedRelic(
  rarity: number,
  rollCounts: Record<string, number>,
  mainStatId: string = STAT_IDS.hp,
  slot: Relic["slot"] = "head"
): Relic {
  const piece = [...references.relicPieces.byId.values()].find(
    (candidate) =>
      candidate.rarity === rarity &&
      candidate.slot === (slot === "head" ? "HEAD" : "BODY")
  );
  if (!piece) throw new Error(`Missing ${rarity}-star ${slot} reference`);
  const substats = Object.entries(rollCounts).map(([statId, count]) => {
    const affix = references.progression.relic_sub_affixes.find(
      (candidate) =>
        candidate.group_id === piece.sub_affix_group &&
        candidate.property_id === statId
    );
    const maximumRoll = affix?.roll_values.at(-1);
    const property = references.properties.propertyById.get(statId);
    if (!maximumRoll || !property)
      throw new Error(`Missing ${rarity}-star substat ${statId}`);
    return {
      statId,
      value: decimalToAccountStat(maximumRoll * count, property.value_kind),
    };
  });
  return {
    key: `ceiling:${rarity}:${slot}`,
    definitionId: piece.id,
    setId: piece.set_id,
    slot,
    rarity,
    level: piece.max_level,
    mainStat: { statId: mainStatId, value: 0 },
    substats,
    locked: false,
    discarded: false,
  };
}

// Starting with the maximum line count, enhancement events must first fill
// the remaining distinct lines. The listed allocations are attainable at
// +6 / +9 / +12 / +15, respectively, with every later roll landing on CR.
const attainableAllocations = [
  { rarity: 2, critRolls: 1, otherStats: 2, maximumWeightedRolls: 1.9 },
  { rarity: 3, critRolls: 2, otherStats: 3, maximumWeightedRolls: 3 },
  { rarity: 4, critRolls: 4, otherStats: 3, maximumWeightedRolls: 5 },
  { rarity: 5, critRolls: 6, otherStats: 3, maximumWeightedRolls: 7 },
];

describe("attainable Relic substat score ceilings", () => {
  it.each(attainableAllocations)(
    "scores a legal maximum allocation for rarity $rarity at 100 with unequal weights",
    ({ rarity, critRolls, otherStats, maximumWeightedRolls }) => {
      const additionalStats = [
        [STAT_IDS.critDmg, 1],
        [STAT_IDS.atkPercent, 1],
        [STAT_IDS.hpPercent, 1],
      ].slice(0, otherStats);
      const relic = maximizedRelic(rarity, {
        [STAT_IDS.critRate]: critRolls,
        ...Object.fromEntries(additionalStats),
      });
      const result = scoreRelic(
        relic,
        profile({
          [STAT_IDS.critRate]: 1,
          [STAT_IDS.critDmg]: 0.6,
          [STAT_IDS.atkPercent]: 0.3,
          [STAT_IDS.hpPercent]: 0.1,
          [STAT_IDS.defPercent]: 0.05,
        }),
        createRelicScoringContext(references)
      );

      expect(result.maximumWeightedRolls).toBe(maximumWeightedRolls);
      expect(result.weightedRolls).toBe(maximumWeightedRolls);
      expect(result.substatScore).toBe(100);
      expect(result.total).toBe(100);
      expect(result.grade).toBe("S");
    }
  );

  it.each(attainableAllocations)(
    "limits the best single stat to $critRolls rolls for rarity $rarity",
    ({ rarity, critRolls, otherStats }) => {
      const relic = maximizedRelic(rarity, {
        [STAT_IDS.critRate]: critRolls,
        ...Object.fromEntries(
          [STAT_IDS.critDmg, STAT_IDS.atkPercent, STAT_IDS.hpPercent]
            .slice(0, otherStats)
            .map((statId) => [statId, 1])
        ),
      });
      const result = scoreRelic(
        relic,
        profile({ [STAT_IDS.critRate]: 1 }),
        createRelicScoringContext(references)
      );

      expect(result.maximumWeightedRolls).toBe(critRolls);
      expect(result.weightedRolls).toBe(critRolls);
      expect(result.substatScore).toBe(100);
    }
  );

  it("excludes the main stat and weights outside the actual piece's affix group", () => {
    const relic = maximizedRelic(
      4,
      {
        [STAT_IDS.critDmg]: 4,
        [STAT_IDS.atkPercent]: 1,
        [STAT_IDS.hpPercent]: 1,
        [STAT_IDS.defPercent]: 1,
      },
      STAT_IDS.critRate,
      "body"
    );
    const result = scoreRelic(
      relic,
      profile({
        [STAT_IDS.critRate]: 1,
        [STAT_IDS.critDmg]: 0.8,
        [STAT_IDS.atkPercent]: 0.5,
        [STAT_IDS.hpPercent]: 0.3,
        [STAT_IDS.defPercent]: 0.1,
        [STAT_IDS.fireDmg]: 1,
      }),
      createRelicScoringContext(references)
    );

    expect(result.maximumWeightedRolls).toBe(4.1);
    expect(result.weightedRolls).toBe(4.1);
    expect(result.substatScore).toBe(100);
  });

  it("does not give imperfect rolls a perfect score", () => {
    const relic = maximizedRelic(4, {
      [STAT_IDS.critRate]: 3,
      [STAT_IDS.critDmg]: 2,
      [STAT_IDS.atkPercent]: 1,
      [STAT_IDS.hpPercent]: 1,
    });
    const result = scoreRelic(
      relic,
      profile({
        [STAT_IDS.critRate]: 1,
        [STAT_IDS.critDmg]: 0.6,
        [STAT_IDS.atkPercent]: 0.3,
        [STAT_IDS.hpPercent]: 0.1,
      }),
      createRelicScoringContext(references)
    );

    expect(result.maximumWeightedRolls).toBe(5);
    expect(result.weightedRolls).toBe(4.6);
    expect(result.substatScore).toBe(92);
  });

  it("returns zero when every eligible substat has zero weight", () => {
    const relic = maximizedRelic(4, {
      [STAT_IDS.critRate]: 4,
      [STAT_IDS.critDmg]: 1,
      [STAT_IDS.atkPercent]: 1,
      [STAT_IDS.hpPercent]: 1,
    });
    const result = scoreRelic(
      relic,
      profile({ [STAT_IDS.hp]: 1 }),
      createRelicScoringContext(references)
    );

    expect(result.maximumWeightedRolls).toBe(0);
    expect(result.substatScore).toBe(0);
    expect(result.total).toBe(0);
    expect(
      Object.values(result.contributions).every(({ score }) => score === 0)
    ).toBe(true);
  });
});
