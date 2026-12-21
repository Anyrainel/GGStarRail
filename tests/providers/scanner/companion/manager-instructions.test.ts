import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RelicTriageEvaluation } from "@/domain/build/evaluation";
import {
  createManagerInstructionPreview,
  matcherForRelic,
  serializeManagerInstructionEnvelope,
} from "@/providers/scanner/companion/instructions";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import { loadBuildReferences } from "@/services/catalog/buildReferences";
import { makeAccountSnapshot, makeRelic } from "../../../fixtures";

describe("manager batch compatibility", () => {
  it("preserves imported stat precision and ID gaps in the GGScanner v1 request", async () => {
    const head = {
      set_id: "101",
      slot: "Head",
      rarity: 5,
      mainstat: "HP",
      location: "",
      lock: false,
      discard: false,
      substats: [
        { key: "SPD", value: 2 },
        { key: "CRIT Rate_", value: 2.592 },
        { key: "ATK", value: 16.935019 },
      ],
    };
    const { account } = await parseVersionedScannerExport({
      source: "HSR-Scanner",
      version: 4,
      build: "v1.2.0",
      metadata: {},
      coverage: {
        characters: "complete",
        lightCones: "complete",
        relics: "complete",
      },
      characters: [],
      light_cones: [],
      relics: [
        {
          ...head,
          set_id: "301",
          slot: "Planar Sphere",
          mainstat: "ATK",
          level: 15,
        },
        // Two distinct copies share a matcher. Both must stay off the wire.
        { ...head, level: 15, discard: true },
        { ...head, level: 15 },
        {
          ...head,
          level: 12,
          // Unrounded display-unit values from synthetic five-star rolls.
          substats: [
            { key: "SPD", value: 4.6 },
            { key: "HP_", value: 3.8880002300000003 },
            { key: "CRIT Rate_", value: 10.367999999999999 },
            { key: "ATK", value: 16.935019 },
          ],
        },
        { ...head, level: 10, lock: true },
        { ...head, level: 0, lock: null, discard: null },
      ],
    });
    const evaluations: RelicTriageEvaluation[] = account.relics.map(
      (relic) => ({
        relic,
        score: 0,
        grade: "D",
        matchingBuildIds: [],
        result: {
          decision:
            relic.locked || relic.slot === "planarSphere"
              ? "salvage-review"
              : "keep",
          reasons: [],
        },
      })
    );
    const references = await loadBuildReferences();
    const preview = await createManagerInstructionPreview(
      account,
      evaluations,
      references,
      "014e33e2404f8cd668bf06fc2ea6db53b6bc3992",
      "website-fractional-batch"
    );
    const serialized = serializeManagerInstructionEnvelope(preview.envelope);
    expect(preview.actionability).toMatchObject({
      actionableCount: 2,
      previewOnlyCount: 4,
      reasonCounts: { "ambiguous-matcher": 2, locked: 1, "unknown-before": 1 },
    });
    expect(preview.omittedInstructionIds).toEqual([
      "hsr-manager-0002-discard",
      "hsr-manager-0004-lock",
      "hsr-manager-0005-discard",
    ]);
    expect(
      account.relics.find((item) => item.level === 12)?.mainStat.value
    ).toBe(587.059);
    expect(preview.envelope.instructions[1].matcher.mainStat.value).toBe(
      587.0592
    );
    // GGScanner parses this same body through /manage and its reference validator.
    expect(serialized).toBe(
      readFileSync(
        "tests/fixtures/scanner/manager-fractional-batch-v1.json",
        "utf8"
      ).trimEnd()
    );
  });

  it("rejects an unrelated main-stat value before creating a matcher", async () => {
    const references = await loadBuildReferences();
    const relic = makeRelic({
      definitionId: "61011",
      setId: "101",
      level: 12,
      mainStat: { statId: "HPDelta", value: 587.058 },
    });
    expect(() => matcherForRelic(relic, null, references)).toThrow(
      /does not match generated value/
    );
  });

  it("keeps ambiguous matches in preview without rejecting the executable batch", async () => {
    const references = await loadBuildReferences();
    const account = makeAccountSnapshot();
    const relic = makeRelic({
      definitionId: "61011",
      setId: "101",
      mainStat: { statId: "HPDelta", value: 705.6 },
      substats: [
        { statId: "CriticalChanceBase", value: 8.7 },
        { statId: "SpeedDelta", value: 5 },
      ],
    });
    const duplicate = {
      ...relic,
      key: "duplicate-a",
      level: 12,
      mainStat: { statId: "HPDelta", value: 587.059 },
    };
    const discarded = {
      ...relic,
      key: "discard",
      substats: [relic.substats[0], { statId: "SpeedDelta", value: 4 }],
    };
    account.relics = [
      relic,
      duplicate,
      {
        ...duplicate,
        key: "duplicate-b",
        mainStat: { statId: "HPDelta", value: 587.0592 },
      },
      discarded,
    ];
    const evaluations: RelicTriageEvaluation[] = account.relics.map((item) => ({
      relic: item,
      score: 0,
      grade: "D",
      matchingBuildIds: [],
      result: {
        decision: item.key === "discard" ? "salvage-review" : "keep",
        reasons: [],
      },
    }));
    const preview = await createManagerInstructionPreview(
      account,
      evaluations,
      references,
      "014e33e2404f8cd668bf06fc2ea6db53b6bc3992",
      "website-mixed-batch"
    );
    expect(preview.actionability).toMatchObject({
      actionableCount: 2,
      previewOnlyCount: 2,
      reasonCounts: { "ambiguous-matcher": 2, locked: 0 },
    });
    expect(preview.omittedInstructionIds).toHaveLength(2);
    expect(preview.envelope.instructions).toHaveLength(2);
    // The identical fixture is exercised by GGScanner's real HTTP /manage test.
    const golden = JSON.parse(
      readFileSync("tests/fixtures/scanner/manager-mixed-batch-v1.json", "utf8")
    );
    expect(
      JSON.parse(serializeManagerInstructionEnvelope(preview.envelope))
    ).toEqual(golden);
    const reordered = await createManagerInstructionPreview(
      account,
      [...evaluations].reverse(),
      references,
      preview.envelope.reference.revision,
      preview.envelope.requestId
    );
    expect(reordered.envelope).toEqual(preview.envelope);
  });
});
