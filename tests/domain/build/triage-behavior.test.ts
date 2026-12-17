import { beforeAll, describe, expect, it } from "vitest";
import { evaluateAccountTriage } from "@/domain/build/evaluation";
import type { BuildConfiguration, ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import { selectAccountTriageBuilds } from "@/domain/build/triageBuildSelection";
import type { AccountSnapshot, Relic } from "@/domain/game-account/schemas";
import { decimalToAccountStat, STAT_IDS } from "@/domain/stats";
import { generatedRelicMainStatDisplayValues } from "@/providers/relicMainStat";
import { loadInGameBuildPreset } from "@/services/builds/presets";
import {
  type BuildReferences,
  createRelicScoringContext,
  loadBuildReferences,
} from "@/services/catalog/buildReferences";
import { DEFAULT_WORKSPACE } from "@/stores/schemas";
import { makeAccountSnapshot } from "../../fixtures";

let references: BuildReferences;

beforeAll(async () => {
  references = await loadBuildReferences();
});

const rules = {
  ...DEFAULT_WORKSPACE.triageRules,
  protectLocked: false,
  protectEquipped: false,
};

function profile(id = "score:triage-behavior"): ScoreProfile {
  return {
    id,
    statWeights: {
      [STAT_IDS.atkPercent]: 1,
      [STAT_IDS.spd]: 1,
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.critDmg]: 1,
    },
    includeMainStat: false,
    mainStatWeight: 0,
    gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
  };
}

function build(
  overrides: Partial<BuildConfiguration> = {}
): BuildConfiguration {
  return {
    id: "build:triage-behavior",
    characterDefinitionId: "1002",
    scoreProfileId: "score:triage-behavior",
    category: "cavern",
    cavern: { mode: "four-piece", setId: "110" },
    preferredMainStats: {
      body: [STAT_IDS.critRate, STAT_IDS.critDmg],
      feet: [STAT_IDS.spd, STAT_IDS.atkPercent],
    },
    ...overrides,
  } as BuildConfiguration;
}

function head(
  key: string,
  level: number,
  rollCounts: Record<string, number>,
  setId = "110"
): Relic {
  const piece = [...references.relicPieces.byId.values()].find(
    (candidate) =>
      candidate.rarity === 5 &&
      candidate.slot === "HEAD" &&
      candidate.set_id === setId
  );
  if (!piece) throw new Error(`Missing five-star head for set ${setId}`);
  const substats = Object.entries(rollCounts).map(([statId, count]) => {
    const affix = references.progression.relic_sub_affixes.find(
      (candidate) =>
        candidate.group_id === piece.sub_affix_group &&
        candidate.property_id === statId
    );
    const roll = affix?.roll_values.at(-1);
    const property = references.properties.propertyById.get(statId);
    if (!roll || !property)
      throw new Error(`Missing generated substat ${statId}`);
    return {
      statId,
      value: decimalToAccountStat(roll * count, property.value_kind),
    };
  });
  return {
    key,
    definitionId: piece.id,
    setId,
    slot: "head",
    rarity: 5,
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
    substats,
    locked: false,
    discarded: false,
  };
}

function account(relics: Relic[], eidolon = 0): AccountSnapshot {
  return {
    ...makeAccountSnapshot(),
    characters: [
      {
        key: "character:dan-heng",
        definitionId: "1002",
        pathId: "Rogue",
        combatTypeId: "Wind",
        level: 80,
        ascension: 6,
        eidolon,
        traces: {},
        relicKeys: [],
      },
    ],
    lightCones: [],
    relics,
  };
}

describe("Relic triage player outcomes", () => {
  it("scores a +15 Poet Head against E0 Tribbie's bundled build", async () => {
    const preset = await loadInGameBuildPreset();
    const relic = head("tribbie:poet", 15, {}, "124");
    relic.substats = [
      { statId: STAT_IDS.def, value: 16 },
      { statId: STAT_IDS.hpPercent, value: 10.8 },
      { statId: STAT_IDS.atkPercent, value: 3.8 },
      { statId: STAT_IDS.critDmg, value: 18.1 },
    ];
    const snapshot = account([relic], 0);
    snapshot.characters = [
      {
        ...snapshot.characters[0],
        key: "character:tribbie",
        definitionId: "1403",
        pathId: "Shaman",
        combatTypeId: "Quantum",
      },
    ];
    const [evaluation] = evaluateAccountTriage(
      snapshot,
      preset.builds,
      preset.scoreProfiles,
      DEFAULT_WORKSPACE.triageRules,
      createRelicScoringContext(references)
    );
    expect(evaluation).toMatchObject({
      score: 63.41,
      grade: "S",
      result: { decision: "keep" },
    });
    expect(evaluation.matchingBuildIds).toContain(
      "build:in-game:1403:cavern:124"
    );
  });

  it("keeps an actual bundled Dan Heng 80-point double-crit Relic with only two desired stat types", async () => {
    const preset = await loadInGameBuildPreset();
    const selectedBuild = preset.builds.find(
      (candidate) =>
        candidate.characterDefinitionId === "1002" &&
        candidate.category === "cavern" &&
        candidate.cavern.mode === "four-piece" &&
        candidate.cavern.setId === "110"
    );
    if (!selectedBuild)
      throw new Error("Bundled Dan Heng Wind-set build missing");
    const selectedProfile = preset.scoreProfiles.find(
      (candidate) => candidate.id === selectedBuild.scoreProfileId
    );
    if (!selectedProfile) throw new Error("Bundled Dan Heng profile missing");
    const relic = head("dan-heng:80-point-double-crit", 15, {
      [STAT_IDS.critRate]: 6,
      [STAT_IDS.critDmg]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });
    const context = createRelicScoringContext(references);
    expect(
      scoreRelic(relic, selectedProfile, context, selectedBuild).total
    ).toBe(80);

    const [evaluation] = evaluateAccountTriage(
      account([relic]),
      [selectedBuild],
      [selectedProfile],
      rules,
      context
    );
    expect(evaluation?.result.decision).toBe("keep");
    expect(evaluation?.matchingBuildIds).toContain(selectedBuild.id);
  });

  it("keeps a low-scoring +0 four-line double-crit Relic instead of marking it for salvage", () => {
    const relic = head("new:four-line-double-crit", 0, {
      [STAT_IDS.critRate]: 1,
      [STAT_IDS.critDmg]: 1,
      [STAT_IDS.hpPercent]: 1,
      [STAT_IDS.defPercent]: 1,
    });
    const selectedProfile = profile();
    const selectedBuild = build();
    const context = createRelicScoringContext(references);
    expect(
      scoreRelic(relic, selectedProfile, context, selectedBuild).total
    ).toBeLessThan(rules.keepScoreAtLeast);

    const [evaluation] = evaluateAccountTriage(
      account([relic]),
      [selectedBuild],
      [selectedProfile],
      rules,
      context
    );
    expect(evaluation?.result.decision).toBe("keep");
  });

  it("caps ordinary duplicate keeps by demand instead of locking every matching three-line piece", () => {
    const relics = Array.from({ length: 8 }, (_, index) =>
      head(`ordinary:${index}`, 0, {
        [STAT_IDS.atkPercent]: 1,
        [STAT_IDS.spd]: 1,
        [STAT_IDS.critRate]: 1,
      })
    );
    const evaluations = evaluateAccountTriage(
      account(relics),
      [
        build(),
        build({ id: "build:duplicate-a" }),
        build({ id: "build:duplicate-b" }),
      ],
      [profile()],
      rules,
      createRelicScoringContext(references)
    );
    expect(
      evaluations.filter(({ result }) => result.decision === "keep")
    ).toHaveLength(3);
    expect(evaluations).toHaveLength(8);
    expect(
      evaluations.filter(({ result }) => result.decision !== "keep")
    ).toHaveLength(5);
  });

  it("selects only the highest eligible Eidolon build for each owned Character and set plan", () => {
    const relic = head("eidolon:owned", 0, {
      [STAT_IDS.atkPercent]: 1,
      [STAT_IDS.spd]: 1,
      [STAT_IDS.critRate]: 1,
    });
    const builds = [
      build({ id: "build:e0", minimumEidolon: 0 }),
      build({ id: "build:e2", minimumEidolon: 2 }),
      build({ id: "build:e6", minimumEidolon: 6 }),
      build({ id: "build:unowned", characterDefinitionId: "1001" }),
    ];
    const [evaluation] = evaluateAccountTriage(
      account([relic], 2),
      builds,
      [profile()],
      rules,
      createRelicScoringContext(references)
    );
    expect(evaluation?.matchingBuildIds).toEqual(["build:e2"]);
  });

  it("does not activate a future-only Eidolon build or a build for an unowned Character", () => {
    const relic = head("eidolon:future-only", 0, {
      [STAT_IDS.atkPercent]: 1,
      [STAT_IDS.spd]: 1,
      [STAT_IDS.critRate]: 1,
    });
    const [evaluation] = evaluateAccountTriage(
      account([relic], 0),
      [
        build({ id: "build:e6-only", minimumEidolon: 6 }),
        build({ id: "build:unowned", characterDefinitionId: "1001" }),
      ],
      [profile()],
      rules,
      createRelicScoringContext(references)
    );
    expect(evaluation?.matchingBuildIds).toEqual([]);
    expect(evaluation?.result.decision).toBe("review");
    expect(evaluation?.result.reasons).toContain("no-builds");
  });

  it("treats reversed two-plus-two set orders as one plan while retaining distinct plans", () => {
    const selected = selectAccountTriageBuilds(account([], 2), [
      build({
        id: "two-piece:e0",
        minimumEidolon: 0,
        cavern: { mode: "two-plus-two", setIds: ["110", "102"] },
      }),
      build({
        id: "two-piece:e2",
        minimumEidolon: 2,
        cavern: { mode: "two-plus-two", setIds: ["102", "110"] },
      }),
      build({
        id: "two-piece:e6",
        minimumEidolon: 6,
        cavern: { mode: "two-plus-two", setIds: ["110", "102"] },
      }),
      build({
        id: "different-plan",
        cavern: { mode: "four-piece", setId: "110" },
      }),
      build({
        id: "disabled",
        enabled: false,
        cavern: { mode: "four-piece", setId: "111" },
      }),
    ]);
    expect(selected.map(({ id }) => id)).toEqual([
      "different-plan",
      "two-piece:e2",
    ]);
  });
});
