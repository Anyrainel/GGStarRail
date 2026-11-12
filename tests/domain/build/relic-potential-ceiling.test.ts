import { beforeAll, describe, expect, it } from "vitest";
import { estimateRelicPotential } from "@/domain/build/completion";
import type { BuildConfiguration, ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import type { Relic } from "@/domain/game-account/schemas";
import { decimalToAccountStat, STAT_IDS } from "@/domain/stats";
import { generatedRelicMainStatDisplayValues } from "@/providers/relicMainStat";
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
    id: "score:potential-unlocks",
    statWeights,
    includeMainStat: false,
    mainStatWeight: 0,
    gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
  };
}

function relic(
  rarity: number,
  rollCounts: Record<string, number>,
  level = 0
): Relic {
  const piece = [...references.relicPieces.byId.values()].find(
    (candidate) => candidate.rarity === rarity && candidate.slot === "HEAD"
  );
  if (!piece) throw new Error(`Missing ${rarity}-star head`);
  return {
    key: `potential:${rarity}:${level}`,
    definitionId: piece.id,
    setId: piece.set_id,
    slot: "head",
    rarity,
    level,
    mainStat: {
      statId: STAT_IDS.hp,
      value: generatedRelicMainStatDisplayValues(
        piece,
        STAT_IDS.hp,
        level,
        references.properties.properties,
        references.progression.relic_main_affixes
      ).uiRounded,
    },
    substats: Object.entries(rollCounts).map(([statId, count]) => {
      const affix = references.progression.relic_sub_affixes.find(
        (candidate) =>
          candidate.group_id === piece.sub_affix_group &&
          candidate.property_id === statId
      );
      const maximum = affix?.roll_values.at(-1);
      const property = references.properties.propertyById.get(statId);
      if (!maximum || !property) throw new Error(`Missing substat ${statId}`);
      return {
        statId,
        value: decimalToAccountStat(maximum * count, property.value_kind),
      };
    }),
    locked: false,
    discarded: false,
  };
}

function potential(piece: Relic, scoring: ScoreProfile): number {
  const build: BuildConfiguration = {
    id: "build:potential-unlocks",
    characterDefinitionId: "1002",
    scoreProfileId: scoring.id,
    category: "cavern",
    cavern: { mode: "four-piece", setId: piece.setId },
    preferredMainStats: { body: [STAT_IDS.critRate], feet: [STAT_IDS.spd] },
  };
  return estimateRelicPotential(
    piece,
    scoring,
    createRelicScoringContext(references),
    build
  );
}

describe("attainable Relic enhancement potential", () => {
  it("spends one event revealing the fourth line of a three-initial-line piece", () => {
    const piece = relic(5, {
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });

    expect(potential(piece, profile({ [STAT_IDS.critRate]: 1 }))).toBe(83.33);
  });

  it("adds the best missing stat's base roll before upgrading that newly revealed stat", () => {
    const piece = relic(5, {
      [STAT_IDS.atk]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });

    expect(potential(piece, profile({ [STAT_IDS.critRate]: 1 }))).toBe(83.33);
  });

  it("accounts for two distinct reveals and their different weights on a four-star piece", () => {
    const piece = relic(4, { [STAT_IDS.critRate]: 1, [STAT_IDS.hpPercent]: 1 });
    const scoring = profile({
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.critDmg]: 0.6,
      [STAT_IDS.atkPercent]: 0.3,
      [STAT_IDS.hpPercent]: 0.1,
    });

    // Current 1.1 + revealed CD/ATK% 0.9 + two later CR upgrades 2.0,
    // divided by this rarity's attainable weighted ceiling of 5.
    expect(potential(piece, scoring)).toBe(80);
  });

  it("retains full potential when four lines already exist", () => {
    const piece = relic(5, {
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.atk]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });

    expect(potential(piece, profile({ [STAT_IDS.critRate]: 1 }))).toBe(100);
  });

  it("cannot add an absent high-weight stat when all four lines are visible", () => {
    const piece = relic(5, {
      [STAT_IDS.critDmg]: 1,
      [STAT_IDS.atk]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });

    expect(
      potential(
        piece,
        profile({ [STAT_IDS.critRate]: 1, [STAT_IDS.critDmg]: 0.6 })
      )
    ).toBe(54.55);
    expect(potential(piece, profile({ [STAT_IDS.critRate]: 1 }))).toBe(0);
  });

  it("retains the main-stat component of the projected total", () => {
    const piece = relic(5, {
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });
    const scoring = {
      ...profile({ [STAT_IDS.critRate]: 1 }),
      includeMainStat: true,
      mainStatWeight: 0.5,
    };

    expect(potential(piece, scoring)).toBe(91.67);
  });

  it("does not project a main-stat collision or invent value for zero eligible weights", () => {
    const piece = relic(5, {
      [STAT_IDS.atk]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });

    expect(potential(piece, profile({ [STAT_IDS.hp]: 1 }))).toBe(0);
    expect(potential(piece, profile({}))).toBe(0);
  });

  it("returns the actual score unchanged once enhancement is complete", () => {
    const piece = relic(
      5,
      {
        [STAT_IDS.critRate]: 5,
        [STAT_IDS.atk]: 1,
        [STAT_IDS.hpPercent]: 1,
        [STAT_IDS.defPercent]: 1,
      },
      15
    );
    const scoring = profile({ [STAT_IDS.critRate]: 1 });

    expect(potential(piece, scoring)).toBe(
      scoreRelic(piece, scoring, createRelicScoringContext(references)).total
    );
  });
});
