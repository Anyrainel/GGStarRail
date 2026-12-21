import { describe, expect, it } from "vitest";
import type { ScannerResult } from "@/providers/scanner/companion/client";
import {
  createManagerInstructionPreview,
  type ManagerInstructionEnvelope,
  matcherForRelic,
} from "@/providers/scanner/companion/instructions";
import { loadBuildReferences } from "@/services/catalog/buildReferences";
import { reconcileManagerResult } from "@/services/scanner/reconcile";
import { makeAccountSnapshot, makeRelic } from "../../fixtures";
import { createDemoAccount } from "../../fixtures/demoAccount";

describe("verified manager state reconciliation", () => {
  it("clears discard on a unique Keep before requesting a lock in a fresh review", async () => {
    const references = await loadBuildReferences();
    const relic = makeRelic({
      definitionId: "61011",
      setId: "101",
      mainStat: { statId: "HPDelta", value: 705.6 },
      substats: [{ statId: "SpeedDelta", value: 5 }],
      discarded: true,
    });
    const account = {
      ...makeAccountSnapshot(),
      characters: [],
      lightCones: [],
      relics: [relic],
    };
    const preview = (relics: typeof account.relics) =>
      createManagerInstructionPreview(
        { ...account, relics },
        [
          {
            relic: relics[0]!,
            score: 90,
            grade: "S",
            matchingBuildIds: [],
            result: { decision: "keep", reasons: [] },
          },
        ],
        references,
        "fixture"
      );
    const first = await preview(account.relics);
    expect(first.actionability.actionableCount).toBe(1);
    expect(first.clearsDiscardBeforeLock).toBe(true);
    expect(first.envelope.instructions.map(({ desired }) => desired)).toEqual([
      { discard: false },
    ]);
    const result: ScannerResult = {
      kind: "manage",
      jobId: "clear-discard",
      verified: 1,
      skipped: 0,
      needsReview: 0,
      total: 1,
      instructions: [],
      entries: [
        {
          instructionId: first.envelope.instructions[0]!.id,
          status: "verified",
          change: { field: "discard", before: true, desired: false },
        },
      ],
    };
    const pending = reconcileManagerResult(
      account,
      first.envelope,
      {
        ...result,
        verified: 0,
        needsReview: 1,
        entries: [{ ...result.entries[0]!, status: "needsReview" }],
      },
      references
    );
    expect(pending.relics).toEqual([relic]);
    expect((await preview(pending.relics)).envelope.instructions).toEqual(
      first.envelope.instructions
    );

    const cleared = reconcileManagerResult(
      account,
      first.envelope,
      result,
      references
    );
    expect(cleared.relics).toEqual([{ ...relic, discarded: false }]);
    const next = await preview(cleared.relics);
    expect(next.clearsDiscardBeforeLock).toBe(false);
    expect(next.envelope.instructions).toMatchObject([
      {
        before: { lock: false, discard: false },
        desired: { lock: true },
      },
    ]);
    // An identical piece that needs no change still makes the target ambiguous.
    const duplicate = await preview([
      relic,
      {
        ...relic,
        key: "already-kept",
        locked: true,
        discarded: false,
      },
    ]);
    expect(duplicate.actionability.reasonCounts["ambiguous-matcher"]).toBe(1);
    expect(duplicate.clearsDiscardBeforeLock).toBe(false);
    expect(duplicate.envelope.instructions).toEqual([]);
  });

  it("patches only uniquely matched verified changes and preserves all inventory and identity", async () => {
    const base = await createDemoAccount();
    const references = await loadBuildReferences();
    const target = base.relics.find((relic) => !relic.equippedCharacterKey);
    if (!target) throw new Error("fixture must include unequipped gear");
    const relic = {
      ...target,
      definitionId: "61011",
      setId: "101",
      slot: "head" as const,
      level: 12,
      mainStat: { statId: "HPDelta", value: 587.059 },
      locked: false,
      discarded: false,
    };
    const account = {
      ...base,
      relics: base.relics.map((item) =>
        item.key === relic.key ? relic : item
      ),
    };
    const matcher = matcherForRelic(relic, null, references);
    if (!matcher) throw new Error("fixture must have public matcher");
    expect(matcher.mainStat.value).toBe(587.0592);
    const envelope: ManagerInstructionEnvelope = {
      schema: "goodscanner.hsr.manager-instructions",
      schemaVersion: 1,
      requestId: "request-1",
      idempotencyKey: `sha256:${"0".repeat(64)}`,
      reference: {
        schemaVersion: 1,
        provider: "gilore.ggstarrail-reference",
        revision: "fixture",
      },
      privacy: {
        accountIdentifiersIncluded: false,
        rawPacketDataIncluded: false,
        serverItemIdentifiersIncluded: false,
      },
      instructions: [
        {
          id: "lock-1",
          matcher,
          before: { lock: false, discard: false },
          desired: { lock: true },
        },
      ],
    };
    const result: ScannerResult = {
      jobId: "job-1",
      kind: "manage",
      verified: 1,
      skipped: 0,
      needsReview: 0,
      total: 1,
      instructions: [],
      entries: [
        {
          instructionId: "lock-1",
          status: "verified",
          change: { field: "lock", before: false, desired: true },
        },
      ],
    };
    const updated = reconcileManagerResult(
      account,
      envelope,
      result,
      references
    );
    expect(updated.relics.find((item) => item.key === relic.key)).toEqual({
      ...relic,
      locked: true,
    });
    expect(updated.relics.length).toBe(account.relics.length);
    expect(updated.profileId).toEqual(account.profileId);
    expect(updated.uid).toEqual(account.uid);
    expect(account.relics.find((item) => item.key === relic.key)?.locked).toBe(
      false
    );
    for (const status of [
      "pending",
      "mutationStarted",
      "needsReview",
    ] as const) {
      expect(
        reconcileManagerResult(
          account,
          envelope,
          {
            ...result,
            entries: [{ ...result.entries[0], status }],
          },
          references
        )
      ).toEqual(account);
    }
    const ambiguous = {
      ...account,
      relics: [
        ...account.relics,
        {
          ...relic,
          key: `${relic.key}-copy`,
          mainStat: { statId: "HPDelta", value: 587.0592 },
        },
      ],
    };
    expect(
      reconcileManagerResult(ambiguous, envelope, result, references)
    ).toEqual(ambiguous);
    const altered = {
      ...envelope,
      instructions: [
        { ...envelope.instructions[0], desired: { discard: true } },
      ],
    };
    expect(
      reconcileManagerResult(account, altered, result, references)
    ).toEqual(account);
  });
});
