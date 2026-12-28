import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { reconstruct } from "./check-game-data.mjs";
import {
  mergeCatalog,
  validateCurrentReference,
} from "./validate-current-reference.mjs";
import { validateReferenceV2 } from "./validate-reference-v2.mjs";

const game = new URL("../src/generated/catalog/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", game)));
const documents = {};
for (const [member, channels] of Object.entries(manifest.members)) {
  documents[member] = {};
  for (const [channel, parts] of Object.entries(channels)) {
    const values = {};
    for (const [part, descriptor] of Object.entries(parts)) {
      const bytes = await readFile(new URL(descriptor.path, game));
      values[part] = JSON.parse(
        descriptor.path.endsWith(".gz") ? gunzipSync(bytes) : bytes
      );
    }
    documents[member][channel] = reconstruct(
      values.stats,
      values.en,
      values.zh,
      manifest.source_revision
    ).value;
  }
}
const capture = JSON.parse(
  await readFile(
    new URL("../public/good/hsr_scanner_data.json", import.meta.url)
  )
);

test("current published catalog and capture values agree", () => {
  validateCurrentReference(documents, capture, manifest, {
    separateAchievements: true,
  });
  assert.ok(capture.snapshot.characters.some((row) => row.gameId === 1508));
});

test("Nanoka evidence allows only numeric build suffixes", () => {
  function validateVersion(version) {
    const changedManifest = structuredClone(manifest);
    changedManifest.nanoka_evidence.version = version;
    validateCurrentReference(documents, capture, changedManifest, {
      separateAchievements: true,
    });
  }
  validateVersion("1.2.3+456");
  for (const invalid of ["1.2+", "1.2+x", "1.2+3+4", "1.2+3/.."]) {
    assert.throws(() => validateVersion(invalid), /Nanoka version/);
  }
});

test("canonical source previews require exact external membership", () => {
  const changedManifest = structuredClone(manifest);
  changedManifest.external_preview_ids.characters = [];
  assert.throws(
    () =>
      validateCurrentReference(documents, capture, changedManifest, {
        separateAchievements: true,
      }),
    /must not be hidden in previews/
  );
});

test("external membership cannot relabel a production Character", () => {
  const changedManifest = structuredClone(manifest);
  changedManifest.external_preview_ids.characters.push(
    documents.characters.released[0].id
  );
  assert.throws(
    () =>
      validateCurrentReference(documents, capture, changedManifest, {
        separateAchievements: true,
      }),
    /External previews overlap production/
  );
});

test("Scanner catalogs exclude source previews", () => {
  const changed = structuredClone(capture);
  changed.snapshot.characters.push({ gameId: 1514 });
  assert.throws(
    () =>
      validateCurrentReference(documents, changed, manifest, {
        separateAchievements: true,
      }),
    /Capture field mismatch: characters/
  );
});

test("unknown source caps cannot replace production skill caps", () => {
  const changed = structuredClone(documents);
  const skill = changed.characters.released[0].skills[0];
  skill.normal_max_level = null;
  skill.max_level = null;
  skill.source_levels = structuredClone(skill.levels);
  assert.throws(
    () =>
      validateCurrentReference(changed, capture, manifest, {
        separateAchievements: true,
      }),
    /unknown production cap/
  );
});

test("source metadata exceptions cannot remove a production Character icon", () => {
  const changed = structuredClone(documents);
  changed.characters.released[0].icon_path = null;
  assert.throws(
    () =>
      validateCurrentReference(changed, capture, manifest, {
        separateAchievements: true,
      }),
    /missing production icon/
  );
});

test("schema 2.1 retains the independent shop catalog", () => {
  const changed = structuredClone(documents);
  delete changed.currency_war_shop_goods;
  assert.throws(
    () =>
      validateCurrentReference(changed, capture, manifest, {
        separateAchievements: true,
      }),
    /Invalid reference v2 contract/
  );
});

test("unobserved character and Light Cone release versions remain nullable", () => {
  const changed = structuredClone(documents);
  for (const member of ["characters", "light_cones"])
    for (const channel of Object.values(changed[member]))
      for (const entry of channel) entry.release_version = null;
  validateCurrentReference(changed, capture, manifest, {
    separateAchievements: true,
  });
});

for (const member of [
  "characters",
  "light_cones",
  "relic_sets",
  "relic_pieces",
])
  test(`production ${member} cannot silently move into previews`, () => {
    const changed = structuredClone(documents);
    changed[member].beta.push(changed[member].released.shift());
    assert.throws(
      () =>
        validateCurrentReference(changed, capture, manifest, {
          separateAchievements: true,
        }),
      /must not be hidden in previews/
    );
  });

for (const [label, mutate] of [
  [
    "character path",
    (data) => {
      data.snapshot.characters[0].path = "wrong";
    },
  ],
  [
    "Light Cone rarity",
    (data) => {
      data.snapshot.lightCones[0].rarity = 1;
    },
  ],
  [
    "Relic set name",
    (data) => {
      data.snapshot.gearPieces[0].setName.en = "wrong";
    },
  ],
  [
    "main stat progression",
    (data) => {
      data.snapshot.relicMainAffixes[0].levelValues[0] += 1;
    },
  ],
  [
    "substat roll",
    (data) => {
      data.packet.sub[0].step += 1;
    },
  ],
]) {
  test(`rejects unchanged IDs with corrupted ${label}`, () => {
    const changed = structuredClone(capture);
    mutate(changed);
    assert.throws(
      () =>
        validateCurrentReference(documents, changed, manifest, {
          separateAchievements: true,
        }),
      /Capture field mismatch/
    );
  });
}

for (const [label, mutate, expected] of [
  [
    "recipe ingredient",
    (data) => {
      data.currency_war_equipment.released.find(
        (row) => row.recipes.length
      ).recipes[0][0] = "999999999";
    },
    /recipe.*missing referenced ID/,
  ],
  [
    "character bond",
    (data) => {
      data.characters.released.find(
        (row) => row.currency_war.length
      ).currency_war[0].bond_ids[0] = "999999999";
    },
    /bond|Conflicting character.*channels/,
  ],
  [
    "effect parameter",
    (data) => {
      data.currency_war_strategies.released[0].parameters = [null];
    },
    /parameters/,
  ],
  [
    "empty environment catalog",
    (data) => {
      data.currency_war_environments = { released: [], beta: [] };
    },
    /Empty currency_war_environments/,
  ],
]) {
  test(`rejects Currency War ${label} corruption`, () => {
    const changed = structuredClone(documents);
    mutate(changed);
    assert.throws(
      () =>
        validateCurrentReference(changed, capture, manifest, {
          separateAchievements: true,
        }),
      expected
    );
  });
}

for (const [label, mutate, expected] of [
  [
    "missing character release version",
    (data) => {
      delete data.characters[0].release_version;
    },
    /release_version/,
  ],
  [
    "invalid character release version",
    (data) => {
      data.characters[0].release_version = "OSPRODWin4.5.0";
    },
    /release_version/,
  ],
  [
    "invalid Light Cone release version",
    (data) => {
      data.light_cones[0].release_version = "unknown";
    },
    /release_version/,
  ],
  [
    "text provenance",
    (data) => {
      data.characters[0].name.en.provenance = { source_key: "123" };
    },
    /Forbidden public metadata.*provenance/,
  ],
  [
    "source table",
    (data) => {
      data.characters[0].skills[0].source_table = "AvatarSkillConfig";
    },
    /Forbidden public metadata.*source_table/,
  ],
  [
    "Eidolon unlock costs",
    (data) => {
      data.characters[0].ranks[0].unlock_costs = [];
    },
    /Forbidden public metadata.*unlock_costs/,
  ],
  [
    "EXP catalog",
    (data) => {
      data.progression.character_experience = [];
    },
    /Forbidden public metadata.*character_experience/,
  ],
  [
    "unknown nested field",
    (data) => {
      data.light_cones[0].effect.unexpected = true;
    },
    /unrecognized_keys/,
  ],
  [
    "missing skill description",
    (data) => {
      delete data.characters[0].skills[0].description;
    },
    /description/,
  ],
  [
    "missing Chinese text",
    (data) => {
      delete data.characters[0].name["zh-CN"];
    },
    /localized text/,
  ],
  [
    "invalid stat coefficients",
    (data) => {
      data.light_cones[0].stat_scaling[0].stats.hp.base_value = -1;
    },
    /stat_scaling.*nonnegative/,
  ],
  [
    "missing ascension",
    (data) => {
      data.characters[0].stat_scaling.pop();
    },
    /stat_scaling.*sequential/,
  ],
  [
    "zeroed character base stats",
    (data) => {
      data.characters[0].stat_scaling[0].stats.hp.base_value = 0;
    },
    /stat_scaling.*positive/,
  ],
  [
    "zeroed Light Cone base stats",
    (data) => {
      data.light_cones[0].stat_scaling[0].stats.attack.base_value = 0;
    },
    /stat_scaling.*positive/,
  ],
  [
    "skill level gap",
    (data) => {
      data.characters[0].skills[0].levels.pop();
    },
    /skill.*sequential/,
  ],
  [
    "invalid normal skill cap",
    (data) => {
      const skill = data.characters[0].skills[0];
      skill.normal_max_level = skill.max_level + 1;
    },
    /invalid normal level cap/,
  ],
  [
    "unknown aggregated trace stat",
    (data) => {
      data.characters[0].trace_stats[0].property_id = "missing";
    },
    /trace stat property.*unknown reference/,
  ],
  [
    "duplicate aggregated trace stat",
    (data) => {
      data.characters[0].trace_stats.push(data.characters[0].trace_stats[0]);
    },
    /trace stats.*duplicate/,
  ],
  [
    "trace prerequisite cycle",
    (data) => {
      const trace = data.characters[0].traces[0];
      trace.prerequisite_ids = [trace.id];
    },
    /prerequisite cycle/,
  ],
  [
    "broken enhancement change",
    (data) => {
      data.characters.find(
        (row) => row.enhancements.length
      ).enhancements[0].skill_changes[0].skill_id = "missing";
    },
    /skill change.*unknown reference/,
  ],
  [
    "broken relic group",
    (data) => {
      data.relic_pieces[0].main_affix_group = 999999;
    },
    /main affix group/,
  ],
  [
    "main-affix formula drift",
    (data) => {
      data.progression.relic_main_affixes[0].level_values[0] += 1;
    },
    /Main affix formula/,
  ],
  [
    "sub-affix formula drift",
    (data) => {
      data.progression.relic_sub_affixes[0].roll_values[0] += 1;
    },
    /Sub affix formula/,
  ],
  [
    "scoring join drift",
    (data) => {
      data.progression.relic_scoring.main_affix_character_weights[0].character_exported = false;
    },
    /Scoring character_exported/,
  ],
]) {
  test(`v2 rejects ${label}`, () => {
    const catalog = mergeCatalog(structuredClone(documents));
    mutate(catalog);
    assert.throws(
      () =>
        validateReferenceV2(
          catalog,
          manifest.reference_manifest.schema_version,
          {
            separateAchievements: true,
            externalPreviewIds: manifest.external_preview_ids,
          }
        ),
      expected
    );
  });
}

test("current validator refuses legacy schema versions", () => {
  assert.throws(
    () => validateReferenceV2(mergeCatalog(documents), "1.3.0"),
    /Unsupported current reference schema/
  );
});
