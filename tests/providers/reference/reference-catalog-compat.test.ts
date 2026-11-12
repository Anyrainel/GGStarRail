import { afterEach, describe, expect, it, vi } from "vitest";
import websiteManifest from "@/generated/catalog/manifest.json";

const mockedModuleIds = [
  "@/generated/catalog/manifest.json",
  "@/providers/reference/gameDataLoader",
  "@/providers/reference/assets",
] as const;

afterEach(() => {
  for (const moduleId of mockedModuleIds) vi.doUnmock(moduleId);
  vi.resetModules();
});

function mockMember(
  schemaVersion: string,
  collection?: string,
  runtimeSchema = websiteManifest.reference_manifest.schema_version
) {
  const counts: Record<string, number> = {
    ...websiteManifest.reference_manifest.counts,
  };
  delete counts.currency_war_shop_goods;
  vi.doMock("@/generated/catalog/manifest.json", () => ({
    default: {
      ...websiteManifest,
      reference_manifest: {
        ...websiteManifest.reference_manifest,
        schema_version: runtimeSchema,
        counts:
          runtimeSchema === "2.1.0"
            ? { ...counts, currency_war_shop_goods: 0 }
            : counts,
      },
    },
  }));
  vi.doMock("@/providers/reference/gameDataLoader", () => ({
    loadGameMember: async (member: string) => ({
      schema_version: schemaVersion,
      collection: collection ?? member,
      value: [],
    }),
  }));
  vi.doMock("@/providers/reference/assets", () => ({
    loadCatalogAssetLookup: vi.fn(async () => new Map()),
  }));
}

describe("current reference producer runtime schema boundary", () => {
  it.each(["1.0.0", "1.1.0", "1.2.0", "1.3.0", "2.2.0"])(
    "rejects an obsolete %s runtime manifest",
    async (schemaVersion) => {
      vi.doMock("@/generated/catalog/manifest.json", () => ({
        default: {
          ...websiteManifest,
          reference_manifest: {
            ...websiteManifest.reference_manifest,
            schema_version: schemaVersion,
          },
        },
      }));
      await expect(import("@/providers/reference/catalog")).rejects.toThrow();
    }
  );

  it.each([
    "loadCharacters",
    "loadLightCones",
    "loadProgression",
    "loadPropertyTables",
  ] as const)("rejects obsolete members at %s", async (load) => {
    mockMember("1.3.0");
    const catalog = await import("@/providers/reference/catalog");
    await expect(catalog[load]()).rejects.toThrow(/Invalid .* catalog schema/);
  });

  it("rejects mismatched member identities even with the current schema", async () => {
    mockMember("2.0.0", "light_cones");
    const catalog = await import("@/providers/reference/catalog");
    await expect(catalog.loadCharacters()).rejects.toThrow(
      "Invalid characters catalog schema"
    );
  });

  it("rejects obsolete Currency War members", async () => {
    mockMember("1.3.0");
    const { loadCurrencyWarCatalog } = await import(
      "@/providers/reference/currencyWar"
    );
    await expect(loadCurrencyWarCatalog()).rejects.toThrow(
      "Invalid Currency War catalog"
    );
  });

  it.each(["2.0.0", "2.1.0"])(
    "accepts supported %s catalog shapes",
    async (schemaVersion) => {
      mockMember(schemaVersion, undefined, schemaVersion);
      const catalog = await import("@/providers/reference/catalog");
      const characters = await catalog.loadCharacters();
      expect(characters.schemaVersion).toBe(schemaVersion);
      expect(characters.values).toEqual([]);
      expect(characters.byId.size).toBe(0);
      expect(catalog.HSR_REFERENCE_REVISION).toBe(
        websiteManifest.source_revision
      );
    }
  );
});
