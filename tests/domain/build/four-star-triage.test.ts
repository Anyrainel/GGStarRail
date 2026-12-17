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
  it("keeps four-star progression available to scoring while protecting triage and manager actions", async () => {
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
      locked: true,
    });
    const developing = {
      ...mature,
      key: "four-star:developing",
      level: 0,
      locked: false,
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
      {
        ...DEFAULT_WORKSPACE.triageRules,
        protectLocked: false,
        protectEquipped: false,
      },
      context
    );

    expect(scoreRelic(mature, profile, context).mainStatScore).toBe(100);
    expect(evaluations).toHaveLength(2);
    expect(
      evaluations.find(({ relic }) => relic.key === mature.key)
    ).toMatchObject({
      score: 0,
      grade: null,
      matchingBuildIds: [],
      result: { decision: "protected", reasons: ["unsupported-rarity"] },
    });
    expect(
      evaluations.find(({ relic }) => relic.key === developing.key)
    ).toMatchObject({
      matchingBuildIds: [],
      result: { decision: "protected", reasons: ["unsupported-rarity"] },
    });
    expect(summarizeAccountTriage(evaluations)).toMatchObject({
      total: 2,
      decisions: { keep: 0, review: 0, "salvage-review": 0, protected: 2 },
    });

    const preview = await createManagerInstructionPreview(
      account,
      evaluations,
      references,
      "four-star-regression"
    );
    expect(preview.envelope.instructions).toEqual([]);
    expect(preview.actionability.actionableCount).toBe(0);

    // Manager safety also holds if a caller supplies a stale keep decision.
    const staleKeeps = evaluations.map((evaluation) => ({
      ...evaluation,
      result: { decision: "keep" as const, reasons: [] },
    }));
    const stalePreview = await createManagerInstructionPreview(
      account,
      staleKeeps,
      references,
      "four-star-stale-result"
    );
    expect(stalePreview.envelope.instructions).toEqual([]);
    expect(account.relics.map(({ locked }) => locked)).toEqual([true, false]);
  });
});
