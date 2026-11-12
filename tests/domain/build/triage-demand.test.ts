import { describe, expect, it } from "vitest";
import type { BuildConfiguration, ScoreProfile } from "@/domain/build/schemas";
import {
  createRelicDemand,
  type RelicDemandRule,
} from "@/domain/build/triageDemand";
import { STAT_IDS } from "@/domain/stats";

const profile: ScoreProfile = {
  id: "score:demand",
  statWeights: { [STAT_IDS.spd]: 1, [STAT_IDS.atkPercent]: 1 },
  includeMainStat: false,
  mainStatWeight: 0,
  gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
};

function pairedBuild(
  id: string,
  characterDefinitionId: string,
  otherSet = "B"
): Extract<BuildConfiguration, { category: "cavern" }> {
  return {
    id,
    characterDefinitionId,
    scoreProfileId: profile.id,
    category: "cavern",
    cavern: { mode: "two-plus-two", setIds: ["A", otherSet] },
    preferredMainStats: {
      body: [STAT_IDS.critRate, STAT_IDS.critDmg],
      feet: [STAT_IDS.spd],
    },
  };
}

function requiredRule(
  rules: readonly RelicDemandRule[],
  buildId: string,
  slot: RelicDemandRule["slot"] = "head",
  mainStatId: string = STAT_IDS.hp
) {
  const rule = rules.find(
    (candidate) =>
      candidate.build.id === buildId &&
      candidate.setId === "A" &&
      candidate.slot === slot &&
      candidate.mainStatId === mainStatId
  );
  if (!rule)
    throw new Error(`Demand rule missing: ${buildId}/${slot}/${mainStatId}`);
  return rule;
}

describe("fractional Relic reserve demand", () => {
  it("deduplicates shared-set alternatives for the same Character before rounding", () => {
    const result = createRelicDemand(
      [
        pairedBuild("choice:ab", "1001", "B"),
        pairedBuild("choice:ac", "1001", "C"),
        pairedBuild("choice:ad", "1001", "D"),
      ],
      [profile]
    );
    const alternatives = ["choice:ab", "choice:ac", "choice:ad"].map((id) =>
      requiredRule(result.rules, id)
    );

    expect(alternatives.map(({ share }) => share)).toEqual([0.5, 0.5, 0.5]);
    expect(new Set(alternatives.map(({ key }) => key)).size).toBe(1);
    expect(result.demands.get(alternatives[0]!.key)).toEqual({
      demand: 1,
      capacity: 3,
    });
  });

  it("combines two Characters' half-set shares before rounding rather than demanding two full pieces", () => {
    const result = createRelicDemand(
      [pairedBuild("first", "1001"), pairedBuild("second", "1002")],
      [profile]
    );
    const rule = requiredRule(result.rules, "first");
    expect(rule.key).toBe(requiredRule(result.rules, "second").key);
    expect(result.demands.get(rule.key)).toEqual({ demand: 1, capacity: 3 });
  });

  it.each([
    { characters: 3, demand: 1, capacity: 3 },
    { characters: 4, demand: 1, capacity: 3 },
    { characters: 5, demand: 2, capacity: 6 },
  ])(
    "divides accepted main alternatives and rounds after combining $characters Characters",
    ({ characters, demand, capacity }) => {
      const builds = Array.from({ length: characters }, (_, index) =>
        pairedBuild(`build:${index}`, `character:${index}`)
      );
      const result = createRelicDemand(builds, [profile]);
      const critRate = requiredRule(
        result.rules,
        builds[0]!.id,
        "body",
        STAT_IDS.critRate
      );
      const critDmg = requiredRule(
        result.rules,
        builds[0]!.id,
        "body",
        STAT_IDS.critDmg
      );
      expect(critRate.share).toBe(0.25);
      expect(critDmg.share).toBe(0.25);
      expect(result.demands.get(critRate.key)).toEqual({ demand, capacity });
      expect(result.demands.get(critDmg.key)).toEqual({ demand, capacity });
    }
  );

  it("keeps exact four-piece demand separate from two-piece demand for the same set", () => {
    const pair = pairedBuild("two-piece", "1001");
    const full: BuildConfiguration = {
      ...pair,
      id: "four-piece",
      cavern: { mode: "four-piece", setId: "A" },
    };
    const result = createRelicDemand([pair, full], [profile]);
    const twoRule = requiredRule(result.rules, pair.id);
    const fourRule = requiredRule(result.rules, full.id);
    expect(twoRule.key).not.toBe(fourRule.key);
    expect(twoRule.share).toBe(0.5);
    expect(fourRule.share).toBe(1);
    expect(result.demands.get(twoRule.key)?.demand).toBe(1);
    expect(result.demands.get(fourRule.key)?.demand).toBe(1);
  });

  it("creates one full demand for each Planar slot without generating Cavern demands", () => {
    const planar: BuildConfiguration = {
      id: "planar",
      characterDefinitionId: "1001",
      scoreProfileId: profile.id,
      category: "planar",
      planarSetId: "A",
      preferredMainStats: {
        planarSphere: [STAT_IDS.windDmg],
        linkRope: [STAT_IDS.energyRegenRate],
      },
    };
    const result = createRelicDemand([planar], [profile]);
    expect(result.rules.map(({ slot }) => slot).sort()).toEqual([
      "linkRope",
      "planarSphere",
    ]);
    expect(result.rules.map(({ share }) => share)).toEqual([1, 1]);
    expect([...result.demands.values()]).toEqual([
      { demand: 1, capacity: 3 },
      { demand: 1, capacity: 3 },
    ]);
  });
});
