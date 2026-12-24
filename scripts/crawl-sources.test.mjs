import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { encodeArtwork, validateEncodedArtwork } from "./artwork-encoding.mjs";
import { sha256 } from "./crawl-common.mjs";
import { nanokaArtworkRequests } from "./nanoka-assets.mjs";
import { sourceAssetVariant } from "./source-assets.mjs";

test("artwork compression bounds each image kind without losing alpha or upscaling", async () => {
  for (const [kind, variant, width, height, expectedWidth, expectedHeight] of [
    ["character", "avatar", 320, 376, 160, 188],
    ["character", "round", 256, 256, 128, 128],
    ["light-cone", "portrait", 904, 1260, 256, 357],
    ["light-cone", "icon", 348, 408, 256, 300],
    ["relic-piece", undefined, 512, 512, 256, 256],
    ["relic-set", undefined, 128, 128, 128, 128],
  ]) {
    const original = await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: 20, g: 100, b: 140, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const result = await encodeArtwork(original, kind, variant);
    const entry = { kind, variant, id: "1001", ...result.fields };
    await validateEncodedArtwork(entry, result.bytes);
    assert.equal(entry.width, expectedWidth);
    assert.equal(entry.height, expectedHeight);
    assert.equal(entry.source_sha256, sha256(original));
    const stats = await sharp(result.bytes).stats();
    assert.equal(stats.channels[3].min, 128);
    assert.equal(stats.channels[3].max, 128);
    await assert.rejects(
      validateEncodedArtwork(
        { ...entry, encoding: "old-policy" },
        result.bytes
      ),
      /Invalid optimized artwork/
    );
  }
});

test("Nanoka gallery variants keep distinct character and Light Cone artwork", () => {
  const character = nanokaArtworkRequests("characters", [{ id: "8005" }]);
  assert.deepEqual(
    character.map((entry) => [entry.variant, entry.source_url]),
    [
      [
        "avatar",
        "https://static.nanoka.cc/assets/hsr/avataricon/avatar/8005.webp",
      ],
      [
        "round",
        "https://static.nanoka.cc/assets/hsr/avatarroundicon/8005.webp",
      ],
    ]
  );
  const cone = nanokaArtworkRequests("light_cones", [{ id: "23001" }]);
  assert.deepEqual(
    cone.map((entry) => [entry.variant, entry.source_url]),
    [
      [
        "portrait",
        "https://static.nanoka.cc/assets/hsr/lightconemaxfigures/23001.webp",
      ],
      [
        "icon",
        "https://static.nanoka.cc/assets/hsr/lightconemediumicon/23001.webp",
      ],
    ]
  );
  const ornament = nanokaArtworkRequests("relic_pieces", [
    {
      id: "63015",
      icon_path: "SpriteOutput/ItemIcon/RelicIcons/IconRelic_301_5.png",
    },
  ]);
  assert.equal(
    ornament[0].source_url,
    "https://static.nanoka.cc/assets/hsr/relicfigures/IconRelic_301_5.webp"
  );
  assert.throws(() => nanokaArtworkRequests("characters", [{ id: "../1001" }]));
  assert.throws(() =>
    sourceAssetVariant({ kind: "character", id: "1001", variant: "portrait" })
  );
  assert.throws(() =>
    sourceAssetVariant({ kind: "relic-piece", id: "31011", variant: "icon" })
  );
});

for (const script of ["sync-hsr-reference.mjs", "sync-hsr-assets.mjs"])
  test(`${script} requires an explicit bundle instead of finding a producer`, () => {
    const result = spawnSync(
      process.execPath,
      [path.join(import.meta.dirname, script)],
      {
        cwd: os.tmpdir(),
        encoding: "utf8",
      }
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--source is required/);
  });
