import { describe, expect, it } from "vitest";
import {
  evaluateAccountTriage,
  summarizeAccountTriage,
} from "@/domain/build/evaluation";
import type { BuildConfiguration, ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import { generatedRelicMainStatDisplayValues } from "@/providers/relicMainStat";
import { createManagerInstructionPreview } from "@/providers/scanner/companion/instructions";
import {
  createRelicScoringContext,
  loadBuildReferences,
} from "@/services/catalog/buildReferences";
import { DEFAULT_WORKSPACE } from "@/stores/schemas";
import { makeAccountSnapshot, makeRelic } from "../../fixtures";

describe("four-star Relic triage", () => {
  it("uses four-star progression and includes the results in counts and manager actions", async () => {
    const references = await loadBuildReferences();
    const context = createRelicScoringContext(references);
    const piece = [...references.relicPieces.byId.values()].find(
      (candidate) => candidate.rarity === 4 && candidate.slot === "HEAD"
    );
    if (!piece) throw new Error("Four-star head reference missing");
    expect(piece.max_level).toBe(12);

    const profile: ScoreProfile = {
      id: "score:four-star",
      statWeights: {},
      includeMainStat: true,
      mainStatWeight: 1,
      gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
    };
    const build: BuildConfiguration = {
      id: "build:four-star",
      characterDefinitionId: "1001",
      scoreProfileId: profile.id,
      category: "cavern",
      cavern: { mode: "four-piece", setId: piece.set_id },
      preferredMainStats: { body: ["AttackAddedRatio"], feet: ["SpeedDelta"] },
    };
    const mature = makeRelic({
      key: "four-star:mature",
      definitionId: piece.id,
      setId: piece.set_id,
      rarity: piece.rarity,
      level: piece.max_level,
      mainStat: {
        statId: "HPDelta",
        value: generatedRelicMainStatDisplayValues(
          piece,
          "HPDelta",
          piece.max_level,
          references.properties.properties,
          references.progression.relic_main_affixes
        ).uiRounded,
      },
      substats: [],
    });
    const developing = {
      ...mature,
      key: "four-star:developing",
      level: 0,
      mainStat: {
        statId: "HPDelta",
        value: generatedRelicMainStatDisplayValues(
          piece,
          "HPDelta",
          0,
          references.properties.properties,
          references.progression.relic_main_affixes
        ).uiRounded,
      },
    };
    const account = {
      ...makeAccountSnapshot(),
      relics: [mature, developing],
    };
    const evaluations = evaluateAccountTriage(
      account,
      [build],
      [profile],
      DEFAULT_WORKSPACE.triageRules,
      context
    );

    expect(scoreRelic(mature, profile, context).mainStatScore).toBe(100);
    expect(evaluations).toHaveLength(2);
    expect(
      evaluations.find(({ relic }) => relic.key === mature.key)
    ).toMatchObject({
      score: 100,
      grade: "S",
      matchingBuildIds: [build.id],
      result: { decision: "keep", reasons: ["build-match", "keep-score"] },
    });
    expect(
      evaluations.find(({ relic }) => relic.key === developing.key)
    ).toMatchObject({
      matchingBuildIds: [build.id],
      result: { decision: "review", reasons: ["upgrade-potential"] },
    });
    expect(summarizeAccountTriage(evaluations)).toMatchObject({
      total: 2,
      decisions: { keep: 1, review: 1, "salvage-review": 0 },
    });

    const preview = await createManagerInstructionPreview(
      account,
      evaluations,
      "four-star-regression"
    );
    expect(preview.envelope.instructions).toEqual([
      expect.objectContaining({
        matcher: expect.objectContaining({ rarity: 4, level: 12 }),
        desired: { lock: true },
      }),
    ]);
    expect(preview.actionability.actionableCount).toBe(1);
    expect(account.relics.every(({ locked }) => locked === false)).toBe(true);
  });
});
