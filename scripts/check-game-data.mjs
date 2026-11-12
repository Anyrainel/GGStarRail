import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { validateEncodedArtwork } from "./artwork-encoding.mjs";
import { checkAchievementData } from "./check-achievement-data.mjs";
import { root, sha256 } from "./crawl-common.mjs";
import { validateHoyowikiAvatarFallback } from "./hoyowiki-avatar-fallback.mjs";
import { currencyWarMembersForSchema } from "./validate-currency-war.mjs";
import { validateCurrentReference } from "./validate-current-reference.mjs";

const baseMembers = [
  "quests",
  "characters",
  "light_cones",
  "relic_sets",
  "relic_pieces",
  "progression",
  "property_tables",
];
const previewMembers = [
  "nanoka_characters",
  "nanoka_light_cones",
  "nanoka_relic_sets",
];

export function reconstruct(stats, en, zh, revision) {
  const pointers = new Set();
  const hydrate = (value) => {
    if (Array.isArray(value)) return value.map(hydrate);
    if (value === null || typeof value !== "object") return value;
    if (Object.hasOwn(value, "$text")) {
      assert.deepEqual(
        Object.keys(value),
        ["$text"],
        "Text marker must have exactly one key"
      );
      const pointer = value.$text;
      assert.equal(typeof pointer, "string");
      assert.ok(
        pointer.startsWith("/value/"),
        `Invalid text pointer ${pointer}`
      );
      let target = stats;
      for (const token of pointer.slice(1).split("/"))
        target = target?.[token.replace(/~1/g, "/").replace(/~0/g, "~")];
      assert.deepEqual(
        target,
        value,
        `Text pointer does not identify its marker: ${pointer}`
      );
      pointers.add(pointer);
      for (const [locale, map] of [
        ["en", en],
        ["zh-CN", zh],
      ]) {
        assert.ok(
          Object.hasOwn(map, pointer),
          `Missing ${locale} text ${pointer}`
        );
        assert.equal(typeof map[pointer].value, "string");
        assert.deepEqual(
          Object.keys(map[pointer]),
          ["value"],
          "Public text must contain only its value"
        );
      }
      return { en: hydrate(en[pointer]), "zh-CN": hydrate(zh[pointer]) };
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (key === "source_revision" && child === "$source_revision")
          return [key, revision];
        return [key, hydrate(child)];
      })
    );
  };
  const result = hydrate(stats);
  assert.deepEqual(
    Object.keys(en).sort(),
    [...pointers].sort(),
    "Unused English locale entries"
  );
  assert.deepEqual(
    Object.keys(zh).sort(),
    [...pointers].sort(),
    "Unused Chinese locale entries"
  );
  return result;
}

export async function checkGameData(repositoryRoot = root) {
  const gameRoot = path.join(repositoryRoot, "src/generated/catalog");
  const manifest = JSON.parse(
    await readFile(path.join(gameRoot, "manifest.json"), "utf8")
  );
  assert.equal(manifest.schema_version, "1.0.0");
  assert.match(manifest.source_revision, /^[a-f0-9]{40}$/);
  const referenceSchema = manifest.reference_manifest.schema_version;
  assert.ok(
    ["2.0.0", "2.1.0"].includes(referenceSchema),
    "Unsupported current reference schema"
  );
  const currencyWarMembers = currencyWarMembersForSchema(referenceSchema);
  assert.deepEqual(Object.keys(manifest.reference_manifest).sort(), [
    "bundle_id",
    "counts",
    "game_id",
    "locales",
    "schema_version",
  ]);
  assert.deepEqual(
    Object.keys(manifest.members).sort(),
    [...baseMembers, ...currencyWarMembers, ...previewMembers].sort()
  );
  const sourceAssets = JSON.parse(
    await readFile(
      path.join(repositoryRoot, "data/source-assets/manifest.json"),
      "utf8"
    )
  );
  assert.equal(sourceAssets.schema_version, "3.0.0");
  assert.equal(sourceAssets.source_revision, manifest.source_revision);
  const assetPaths = new Set();
  const artworkKeys = new Set();
  const expectedArtworkKeys = new Set();
  for (const asset of sourceAssets.entries) {
    const hoyowiki = asset.source_provider === "hoyowiki";
    if (hoyowiki)
      await validateHoyowikiAvatarFallback(
        asset,
        path.join(repositoryRoot, "data/source-assets")
      );
    else
      assert.ok(
        asset.source_url.startsWith("https://static.nanoka.cc/assets/hsr/")
      );
    const key = `${asset.kind}:${asset.id}:${asset.variant ?? ""}`;
    assert.equal(
      artworkKeys.has(key),
      false,
      `Duplicate source artwork: ${key}`
    );
    artworkKeys.add(key);
    if (asset.availability === "unavailable") {
      assert.equal(asset.source_http_status, 404);
      assert.equal(asset.path, undefined);
      continue;
    }
    assert.match(asset.path, /^webp\/[a-f0-9]{64}\.webp$/);
    assert.equal(path.basename(asset.path, ".webp"), asset.sha256);
    const bytes = await readFile(
      path.join(repositoryRoot, "data/source-assets", asset.path)
    );
    assert.equal(bytes.length, asset.byte_count);
    assert.equal(sha256(bytes), asset.sha256);
    if (
      ["character", "light-cone", "relic-set", "relic-piece"].includes(
        asset.kind
      )
    )
      await validateEncodedArtwork(asset, bytes);
    assetPaths.add(`/assets/ggstarrail/${asset.path}`);
  }
  const documents = {};
  let totalBytes = 0;
  for (const [member, channels] of Object.entries(manifest.members)) {
    documents[member] = {};
    for (const channel of ["released", "beta"]) {
      assert.deepEqual(Object.keys(channels[channel]).sort(), [
        "en",
        "stats",
        "zh",
      ]);
      const values = {};
      for (const part of ["stats", "en", "zh"]) {
        const descriptor = channels[channel][part];
        const expected = `${member}_${channel === "beta" ? "beta_" : ""}${part}.json${channel === "beta" ? ".gz" : ""}`;
        assert.equal(descriptor.path, expected, "Unexpected transport path");
        assert.match(descriptor.sha256, /^[a-f0-9]{64}$/);
        const bytes = await readFile(path.join(gameRoot, expected));
        assert.equal(
          bytes.length,
          descriptor.byte_count,
          `Size mismatch: ${expected}`
        );
        assert.equal(
          sha256(bytes),
          descriptor.sha256,
          `Checksum mismatch: ${expected}`
        );
        totalBytes += bytes.length;
        if (channel === "beta")
          assert.deepEqual(
            [...bytes.subarray(4, 8)],
            [0, 0, 0, 0],
            "Beta gzip timestamp must be deterministic"
          );
        values[part] = JSON.parse(
          channel === "beta" ? gunzipSync(bytes) : bytes
        );
      }
      assert.equal(values.stats.source_revision, "$source_revision");
      assert.equal(values.stats.collection, member);
      assert.equal(values.stats.game_id, "honkai_star_rail");
      assert.equal(values.stats.schema_version, referenceSchema);
      const document = reconstruct(
        values.stats,
        values.en,
        values.zh,
        manifest.source_revision
      );
      assert.equal(document.source_revision, manifest.source_revision);
      documents[member][channel] = document.value;
      if (Array.isArray(document.value)) {
        assert.equal(
          new Set(document.value.map((record) => record.id)).size,
          document.value.length,
          `Duplicate ${member}/${channel} IDs`
        );
        const kind = {
          characters: "character",
          light_cones: "light-cone",
          relic_sets: "relic-set",
          relic_pieces: "relic-piece",
          nanoka_characters: "character",
          nanoka_light_cones: "light-cone",
          nanoka_relic_sets: "relic-set",
        }[member];
        if (kind)
          for (const record of document.value)
            for (const variant of kind === "character"
              ? ["avatar", "round"]
              : kind === "light-cone"
                ? ["portrait", "icon"]
                : [""]) {
              const key = `${kind}:${record.id}:${variant}`;
              expectedArtworkKeys.add(key);
              assert.ok(
                artworkKeys.has(key),
                `Catalog artwork absent from tracked assets: ${key}`
              );
            }
        if (member.startsWith("nanoka_")) {
          if (channel === "released") assert.equal(document.value.length, 0);
          for (const preview of document.value) {
            const kind =
              member === "nanoka_characters"
                ? "character"
                : member === "nanoka_light_cones"
                  ? "light-cone"
                  : "relic-set";
            for (const variant of kind === "character"
              ? ["avatar", "round"]
              : kind === "light-cone"
                ? ["portrait", "icon"]
                : [""])
              assert.ok(
                artworkKeys.has(`${kind}:${preview.id}:${variant}`),
                `Preview artwork absent from tracked assets: ${member}:${preview.id}:${variant}`
              );
            assert.equal(Object.hasOwn(preview, "source_url"), false);
            assert.equal(Object.hasOwn(preview, "source_version"), false);
            assert.ok(
              preview.sections.length > 0,
              `Empty source preview ${member}:${preview.id}`
            );
          }
        }
      }
    }
  }
  const catalogKeys = [...artworkKeys].filter((key) =>
    /^(character|light-cone|relic-set|relic-piece):/.test(key)
  );
  assert.deepEqual(
    new Set(catalogKeys),
    expectedArtworkKeys,
    "Tracked artwork contains stale catalog IDs or variants"
  );
  for (const key of [
    "characters",
    "light_cones",
    "relic_sets",
    ...currencyWarMembers,
  ])
    assert.equal(
      documents[key].released.length,
      manifest.reference_manifest.counts[key],
      `Released count mismatch: ${key}`
    );
  for (const [key, value] of Object.entries(manifest.reference_manifest.counts))
    assert.ok(
      Number.isSafeInteger(value) && value >= 0,
      `Invalid released count ${key}`
    );
  for (const member of previewMembers) {
    const base = documents[member.slice("nanoka_".length)];
    const known = new Set(
      [...base.released, ...base.beta].map((record) => record.id)
    );
    for (const preview of documents[member].beta)
      assert.equal(
        known.has(preview.id),
        false,
        `Preview duplicates complete data: ${preview.id}`
      );
  }
  // The executable consumes this stable public endpoint, independent of a web
  // asset hash or executable release. Catch stale publications at build time.
  const capture = JSON.parse(
    await readFile(
      path.join(repositoryRoot, "public/good/hsr_scanner_data.json"),
      "utf8"
    )
  );
  const achievementIds = await checkAchievementData(repositoryRoot, manifest);
  const questIds = new Set();
  for (const quest of documents.quests.released) {
    assert.ok(Number.isInteger(quest.id) && quest.id > 0, "Invalid Quest ID");
    assert.ok(!questIds.has(quest.id), "Duplicate Quest ID");
    assert.ok(
      !achievementIds.has(quest.id),
      "Achievement leaked into Quest archive"
    );
    questIds.add(quest.id);
  }
  assert.equal(Object.hasOwn(capture.snapshot, "achievementIds"), false);
  validateCurrentReference(documents, capture, manifest, {
    separateAchievements: true,
  });
  assert.equal(capture.formatVersion, 2);
  assert.equal(capture.snapshot.revision, manifest.source_revision);
  assert.equal(capture.packet.sourceRevision, manifest.source_revision);
  for (const [collection, field] of [
    ["characters", "characters"],
    ["light_cones", "lightCones"],
    ["relic_pieces", "gearPieces"],
  ]) {
    const expected = new Set(
      [...documents[collection].released, ...documents[collection].beta]
        .filter(
          (record) =>
            !(manifest.external_preview_ids?.[collection] ?? []).includes(
              record.id
            )
        )
        .map((record) => Number(record.id))
    );
    const actual = capture.snapshot[field].map((record) =>
      typeof record === "number" ? record : record.gameId
    );
    assert.equal(
      new Set(actual).size,
      actual.length,
      `Duplicate capture ${field}`
    );
    assert.deepEqual(new Set(actual), expected, `Stale capture ${field}`);
  }
  assert.ok(capture.packet.main.length > 0 && capture.packet.sub.length > 0);
  assert.ok(Object.keys(capture.packet.baseAvatars).length > 0);
  console.log(
    `Website data verified: ${Object.keys(documents).length} members, ${totalBytes} transport bytes, ${assetPaths.size} source WebPs`
  );
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await checkGameData();
