import { beforeAll, describe, expect, it } from "vitest";
import type { ScoreProfile } from "@/domain/build/schemas";
import {
  evaluateRelicEmbryo,
  hasFourInitialSubstats,
} from "@/domain/build/triageQuality";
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

function head(level: number): Relic {
  const piece = [...references.relicPieces.byId.values()].find(
    (candidate) => candidate.rarity === 5 && candidate.slot === "HEAD"
  );
  if (!piece) throw new Error("Five-star head reference missing");
  const substats = [
    STAT_IDS.atkPercent,
    STAT_IDS.spd,
    STAT_IDS.critRate,
    STAT_IDS.hpPercent,
  ].map((statId) => {
    const affix = references.progression.relic_sub_affixes.find(
      (candidate) =>
        candidate.group_id === piece.sub_affix_group &&
        candidate.property_id === statId
    );
    const roll = affix?.roll_values.at(-1);
    const kind = references.properties.propertyById.get(statId)?.value_kind;
    if (!roll || !kind) throw new Error(`Substat reference missing: ${statId}`);
    return { statId, value: decimalToAccountStat(roll, kind) };
  });
  return {
    key: `quality-head:${level}`,
    definitionId: piece.id,
    setId: piece.set_id,
    rarity: 5,
    level,
    slot: "head",
    mainStat: { statId: STAT_IDS.hp, value: 112.896 },
    substats,
    locked: false,
    discarded: false,
  };
}

function profile(statWeights: ScoreProfile["statWeights"]): ScoreProfile {
  return {
    id: "score:quality-probability",
    statWeights,
    includeMainStat: false,
    mainStatWeight: 0,
    gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
  };
}

const desired = {
  [STAT_IDS.atkPercent]: 1,
  [STAT_IDS.spd]: 1,
  [STAT_IDS.critRate]: 1,
  [STAT_IDS.critDmg]: 1,
};

describe("HSR embryo probability adapter", () => {
  it("uses weighted sampling without replacement for three desired types among four final types", () => {
    const relic = head(3);
    const context = createRelicScoringContext(references);
    const quality = evaluateRelicEmbryo(relic, profile(desired), context);

    // Independent enumeration of the HSR model's 11*10*9*8 ordered draws,
    // excluding the Head's flat HP main stat from the 100-weight pool.
    expect(quality.probability).toBeCloseTo(0.04078715881010724, 12);
    expect(quality.tier).toBe("solid");
    expect(quality.desiredHits).toBe(3);
    expect(hasFourInitialSubstats(relic, context)).toBe(false);
  });

  it("applies the sourced four-line factor only when four initial lines are proven", () => {
    const relic = head(0);
    const context = createRelicScoringContext(references);
    const quality = evaluateRelicEmbryo(relic, profile(desired), context);

    expect(hasFourInitialSubstats(relic, context)).toBe(true);
    expect(quality.fourInitialSubstats).toBe(true);
    expect(quality.probability).toBeCloseTo(0.008157431762021449, 12);
    expect(quality.tier).toBe("prime");
  });

  it("distinguishes rare SPD selection from common flat ATK instead of assuming uniform stat drops", () => {
    const relic = head(3);
    relic.substats[3] = { statId: STAT_IDS.atk, value: 21.168 };
    const context = createRelicScoringContext(references);
    const speed = evaluateRelicEmbryo(
      relic,
      profile({ [STAT_IDS.spd]: 1 }),
      context
    );
    const attack = evaluateRelicEmbryo(
      relic,
      profile({ [STAT_IDS.atk]: 1 }),
      context
    );

    expect(speed.probability).toBeCloseTo(0.1960671933072728, 12);
    expect(attack.probability).toBeCloseTo(0.4313325044444635, 12);
    expect(speed.tier).toBe("filler");
    expect(attack.tier).toBe("fodder");
  });

  it("reports unknown probability when a future affix has no verified selection weight", () => {
    const relic = head(3);
    const context = createRelicScoringContext(references);
    const piece = context.relicPieces.get(relic.definitionId)!;
    const futureContext = {
      ...context,
      subAffixes: [
        ...context.subAffixes,
        {
          group_id: piece.sub_affix_group,
          property_id: "FutureRelicSubstat",
          roll_values: [0.01, 0.02, 0.03],
        },
      ],
    };
    expect(
      evaluateRelicEmbryo(relic, profile(desired), futureContext)
    ).toMatchObject({
      tier: "unknown",
      probability: null,
    });
  });

  it.each([
    { level: 9, attackRolls: 3, initialFour: false },
    { level: 15, attackRolls: 5, initialFour: false },
    { level: 15, attackRolls: 6, initialFour: true },
  ])(
    "does not mistake displayed flat-stat rounding for another initial roll at +$level with $attackRolls ATK rolls",
    ({ level, attackRolls, initialFour }) => {
      const relic = head(level);
      const context = createRelicScoringContext(references);
      const piece = context.relicPieces.get(relic.definitionId)!;
      relic.substats = [
        STAT_IDS.atk,
        STAT_IDS.critRate,
        STAT_IDS.critDmg,
        STAT_IDS.hpPercent,
      ].map((statId) => {
        const affix = context.subAffixes.find(
          (candidate) =>
            candidate.group_id === piece.sub_affix_group &&
            candidate.property_id === statId
        );
        const maximum = affix?.roll_values.at(-1);
        const kind = context.properties.get(statId)?.value_kind;
        if (!maximum || !kind)
          throw new Error(`Missing generated roll ${statId}`);
        const value = decimalToAccountStat(
          maximum * (statId === STAT_IDS.atk ? attackRolls : 1),
          kind
        );
        return {
          statId,
          value: kind === "flat" ? Math.round(value) : Number(value.toFixed(1)),
        };
      });
      if (level === 9) expect(relic.substats[0]?.value).toBe(64);
      expect(hasFourInitialSubstats(relic, context)).toBe(initialFour);
    }
  );
});
