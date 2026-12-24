import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

const currentRevision = "a".repeat(40);
const legacyRevision = "b".repeat(40);

async function dossierFixture(t, skillOverrides = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "hsr-dossier-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const save = async (relative, value) => {
    const target = path.join(directory, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify(value));
  };
  await mkdir(path.join(directory, "scripts"));
  await cp(
    new URL("./combat-dossier.mjs", import.meta.url),
    path.join(directory, "scripts/combat-dossier.mjs")
  );
  await mkdir(path.join(directory, "src/providers/reference"), {
    recursive: true,
  });
  await cp(
    new URL("../src/providers/reference/gameDataUtil.ts", import.meta.url),
    path.join(directory, "src/providers/reference/gameDataUtil.ts")
  );
  await save("src/generated/catalog/manifest.json", {
    source_revision: currentRevision,
  });
  await save("data-bundle.lock.json", { sourceRevision: legacyRevision });
  await save("src/generated/catalog/characters_stats.json", {
    value: [
      {
        id: "1511",
        name: { en: "Test", zh: "Test" },
        rarity: 5,
        path_id: "Elation",
        combat_type_id: "Quantum",
        max_energy: 8,
        release_version: "4.7",
        trace_stats: [],
        traces: [],
        ranks: [],
        servants: [],
        skills: [
          {
            id: "151129",
            name: { en: "Variant", zh: "Variant" },
            description: { en: "Deals #1[i]% damage.", zh: "Test" },
            normal_max_level: 2,
            max_level: 2,
            levels: [
              { level: 1, parameters: [0.1] },
              { level: 2, parameters: [0.2] },
            ],
            ...skillOverrides,
          },
        ],
      },
    ],
  });
  for (const locale of ["en", "zh"])
    await save(`src/generated/catalog/characters_${locale}.json`, {});
  for (const [revision, energy] of [
    [currentRevision, 27],
    [legacyRevision, 99],
  ]) {
    for (const table of [
      "AvatarSkillConfig",
      "AvatarSkillConfigLD",
      "AvatarServantSkillConfig",
    ])
      await save(`.cache/combat-facts/${revision}/${table}.json`, [
        { SkillID: 151129, Level: 1, SPBase: { Value: energy } },
      ]);
  }
  const run = () =>
    spawnSync(process.execPath, ["scripts/combat-dossier.mjs", "C", "1511"], {
      cwd: directory,
      encoding: "utf8",
      timeout: 10000,
    });
  const previewOnly = async () => {
    for (const part of ["stats", "en", "zh"]) {
      const filename = `src/generated/catalog/characters_${part}.json`;
      const bytes = await readFile(path.join(directory, filename));
      await writeFile(
        path.join(
          directory,
          `src/generated/catalog/characters_beta_${part}.json.gz`
        ),
        gzipSync(bytes)
      );
      await save(filename, part === "stats" ? { value: [] } : {});
    }
  };
  return { directory, save, run, previewOnly };
}

test("dossier uses current catalog facts and the variant's declared level cap", async (t) => {
  const { run } = await dossierFixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /energy=27/);
  assert.doesNotMatch(result.stdout, /energy=99/);
  assert.match(result.stdout, /normal max 2/);
  assert.match(result.stdout, /L2:.*20%/);
  assert.match(result.stdout, /params L2: \[0\.2\]/);
});

test("dossier rejects an invalid current source revision", async (t) => {
  const { save, run } = await dossierFixture(t);
  await save("src/generated/catalog/manifest.json", {
    source_revision: "invalid",
  });
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Generated catalog source revision/);
});

test("preview dossier uses supplied combat facts and preserves unknown caps", async (t) => {
  const { run, previewOnly } = await dossierFixture(t, {
    normal_max_level: null,
    max_level: null,
    combat_facts: {
      energy_regeneration: 11,
      battle_point_requirement: -1,
      battle_point_gain: 1,
      toughness_reduction: [30, 0, 0],
      kind: "Normal",
    },
  });
  await previewOnly();
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /normal max unknown \(base row shown\)/);
  assert.match(result.stdout, /L1:.*10%/);
  assert.match(result.stdout, /energy=11 SP-cost=0 SP-gain=1/);
  assert.match(result.stdout, /toughness main=10/);
  assert.match(result.stdout, /source row, cap unknown/);
});

test("missing current facts cannot fall back to another revision or a network download", async (t) => {
  const { directory, run } = await dossierFixture(t);
  await rm(
    path.join(
      directory,
      ".cache/combat-facts",
      currentRevision,
      "AvatarSkillConfig.json"
    )
  );
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing combat facts.*data:refresh/);
});
