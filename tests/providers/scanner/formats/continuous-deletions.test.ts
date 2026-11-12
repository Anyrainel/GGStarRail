import { describe, expect, it } from "vitest";
import { parseContinuousInventoryDeletions } from "@/providers/scanner/formats/continuousDeletions";
import { parseVersionedScannerExport } from "@/providers/scanner/formats/schema";
import { makeAccountSnapshot } from "../../../fixtures";

const relicId = "a".repeat(64);
const coneId = "b".repeat(64);

function payload() {
  return {
    source: "HSR-Scanner",
    version: 4,
    build: "v1.2.0",
    metadata: { uid: "600000001" },
    generator: {
      name: "GOODScanner",
      version: "1",
      itemIdentity: "account-instance-v1",
      deletedInstanceIds: { relics: [relicId], lightCones: [coneId] },
    },
    characters: [],
    relics: [],
    light_cones: [],
  };
}

describe("continuous capture deletion observations", () => {
  it("reads a real parsed v4 capture and keeps deletion metadata ephemeral", async () => {
    const wire = payload();
    const { account } = await parseVersionedScannerExport(wire);
    expect(parseContinuousInventoryDeletions(wire, account)).toEqual({
      uid: wire.metadata.uid,
      relics: [relicId],
      lightCones: [coneId],
    });
    expect(JSON.stringify(account)).not.toContain("deletedInstanceIds");
    expect(
      parseContinuousInventoryDeletions(
        { ...wire, metadata: { uid: 600000001 } },
        account
      )
    ).toMatchObject({ uid: "600000001" });
  });

  it("leaves older scanner and ordinary file import contracts alone", async () => {
    expect(
      parseContinuousInventoryDeletions({}, makeAccountSnapshot())
    ).toBeUndefined();
    const wire = payload();
    const { deletedInstanceIds: _deleted, ...generator } = wire.generator;
    expect(
      parseContinuousInventoryDeletions(
        { ...wire, generator },
        makeAccountSnapshot()
      )
    ).toBeUndefined();
    // The extension is live-only; ordinary reviewed file imports ignore it.
    const { account } = await parseVersionedScannerExport({
      ...wire,
      generator: { ...wire.generator, deletedInstanceIds: "future-extension" },
    });
    expect(account.relics).toEqual([]);
  });

  it.each([
    { source: "Reliquary" },
    { version: 3 },
    { metadata: { uid: null } },
    { metadata: { uid: "600000002" } },
    { metadata: { uid: "bad-uid" } },
    { generator: { ...payload().generator, name: "OtherScanner" } },
    { generator: { ...payload().generator, itemIdentity: undefined } },
  ])("rejects unsupported protocol or account identity %#", (change) => {
    expect(() =>
      parseContinuousInventoryDeletions(
        { ...payload(), ...change },
        makeAccountSnapshot()
      )
    ).toThrow();
  });

  it.each([
    null,
    { relics: [], lightCones: [], other: [] },
    { relics: [] },
    { relics: [relicId, relicId], lightCones: [] },
    { relics: [], lightCones: [coneId, coneId] },
    { relics: [relicId.toUpperCase()], lightCones: [] },
    { relics: [123], lightCones: [] },
    { relics: [`capture-v1:relic:600000001:${relicId}`], lightCones: [] },
    {
      relics: Array.from({ length: 50_001 }, (_, i) =>
        i.toString(16).padStart(64, "0")
      ),
      lightCones: [],
    },
  ])(
    "rejects malformed or unbounded deletion lists %#",
    (deletedInstanceIds) => {
      const wire = payload();
      expect(() =>
        parseContinuousInventoryDeletions(
          {
            ...wire,
            generator: { ...wire.generator, deletedInstanceIds },
          },
          makeAccountSnapshot()
        )
      ).toThrow();
    }
  );

  it("rejects a deleted ID that is still present in the same inventory family", () => {
    const current = makeAccountSnapshot();
    current.relics[0]!.key = `capture-v1:relic:${current.uid}:${relicId}`;
    expect(() => parseContinuousInventoryDeletions(payload(), current)).toThrow(
      "CAPTURE_DELETED_INSTANCE_STILL_PRESENT"
    );
    current.relics = [];
    current.lightCones[0]!.key =
      `capture-v1:light-cone:${current.uid}:${coneId}`;
    expect(() => parseContinuousInventoryDeletions(payload(), current)).toThrow(
      "CAPTURE_DELETED_INSTANCE_STILL_PRESENT"
    );
  });
});
