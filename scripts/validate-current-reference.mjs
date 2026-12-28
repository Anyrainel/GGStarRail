import assert from "node:assert/strict";
import { validateCurrencyWarCatalog } from "./validate-currency-war.mjs";
import { validateReferenceV2 } from "./validate-reference-v2.mjs";

// Reassemble the complete source catalog before checking joins. Enhanced
// characters occur in both channels; the beta copy retains their enhancements.
export function mergeCatalog(documents) {
  const merge = (left, right, trail) => {
    if (Array.isArray(left)) {
      const rows = new Map(left.map((row) => [row.id, row]));
      if ([...left, ...right].some((row) => row.id === undefined)) {
        // Progression tables have composite keys, checked by the domain
        // validator; character scoring weights can span both channels.
        return [...left, ...right];
      }
      assert.equal(rows.size, left.length, `Duplicate IDs: ${trail}`);
      const betaIds = new Set();
      for (const row of right) {
        assert.ok(
          !betaIds.has(row.id),
          `Duplicate beta ID: ${trail}/${row.id}`
        );
        betaIds.add(row.id);
        if (rows.has(row.id)) {
          assert.equal(trail, "characters", `Overlapping catalog: ${trail}`);
          assert.deepEqual(
            { ...rows.get(row.id), enhancements: [], currency_war: [] },
            { ...row, enhancements: [], currency_war: [] },
            `Conflicting character channels: ${row.id}`
          );
          for (const mode of rows.get(row.id).currency_war ?? []) {
            assert.deepEqual(
              row.currency_war?.find((candidate) => candidate.id === mode.id),
              mode,
              `Conflicting character Currency War channels: ${row.id}/${mode.id}`
            );
          }
        }
        rows.set(row.id, row);
      }
      return [...rows.values()];
    }
    return Object.fromEntries(
      Object.entries(left).map(([key, value]) => [
        key,
        right[key] === undefined
          ? value
          : merge(value, right[key], `${trail}.${key}`),
      ])
    );
  };
  return Object.fromEntries(
    Object.entries(documents)
      .filter(([key]) => !key.startsWith("nanoka_"))
      .map(([key, value]) => [key, merge(value.released, value.beta, key)])
  );
}

export function validateCurrentReference(
  documents,
  capture,
  manifest,
  { separateAchievements = false } = {}
) {
  const schemaVersion = manifest.reference_manifest.schema_version;
  const externalPreviewIds =
    schemaVersion === "2.1.0"
      ? manifest.external_preview_ids
      : { characters: [], light_cones: [] };
  assert.deepEqual(Object.keys(externalPreviewIds).sort(), [
    "characters",
    "light_cones",
  ]);
  for (const [member, ids] of Object.entries(externalPreviewIds)) {
    assert.ok(
      Array.isArray(ids),
      `Invalid external preview membership: ${member}`
    );
    assert.equal(
      new Set(ids).size,
      ids.length,
      `Duplicate external preview ID: ${member}`
    );
    for (const id of ids)
      assert.match(id, /^\d+$/, `Invalid preview ID: ${member}`);
    assert.ok(
      documents[member].released.every((entry) => !ids.includes(entry.id)),
      `External previews overlap production ${member}`
    );
  }
  if (Object.values(externalPreviewIds).some((ids) => ids.length)) {
    assert.match(
      manifest.nanoka_evidence?.version ?? "",
      /^\d+(?:\.\d+){1,3}(?:\+\d+)?$/,
      "Invalid Nanoka version"
    );
    assert.match(manifest.nanoka_evidence?.sha256 ?? "", /^[a-f0-9]{64}$/);
  }
  if (/^OSPRODWin\d+\.\d+\.\d+(?:_|$)/.test(manifest.game_version)) {
    for (const member of [
      "characters",
      "light_cones",
      "relic_sets",
      "relic_pieces",
    ]) {
      const { released, beta } = documents[member];
      assert.deepEqual(
        new Set(released.map((entry) => entry.id)),
        new Set(
          [...released, ...beta]
            .filter(
              (entry) => !(externalPreviewIds[member] ?? []).includes(entry.id)
            )
            .map((entry) => entry.id)
        ),
        `Production ${member} must not be hidden in previews`
      );
      assert.deepEqual(
        new Set(
          beta
            .filter((entry) => !released.some((row) => row.id === entry.id))
            .map((entry) => entry.id)
        ),
        new Set(externalPreviewIds[member] ?? []),
        `Unverified external previews: ${member}`
      );
    }
  }
  const catalog = mergeCatalog(documents);
  // Splitting released/beta records changes their interleaving, so restore the
  // source display order before applying the full catalog validator.
  if (!separateAchievements) {
    const categoryOrder = new Map(
      catalog.achievement_categories.map((row, index) => [row.id, index])
    );
    catalog.achievements.sort(
      (a, b) =>
        categoryOrder.get(a.category_id) - categoryOrder.get(b.category_id) ||
        b.order - a.order ||
        Number(a.id) - Number(b.id)
    );
  }
  validateReferenceV2(catalog, manifest.reference_manifest.schema_version, {
    separateAchievements,
    externalPreviewIds,
  });
  validateCurrencyWarCatalog(
    catalog,
    manifest.reference_manifest.schema_version
  );
  const name = (text) => ({ en: text.en.value, zhCn: text["zh-CN"].value });
  const compare = (actual, expected, label) => {
    const stable = (value) =>
      Array.isArray(value)
        ? value.map(stable)
        : value !== null && typeof value === "object"
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((key) => [key, stable(value[key])])
            )
          : value;
    const sort = (rows) =>
      rows
        .map(stable)
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    assert.deepEqual(
      sort(actual),
      sort(expected),
      `Capture field mismatch: ${label}`
    );
  };
  for (const [member, field] of [
    ["characters", "characters"],
    ["light_cones", "lightCones"],
  ])
    compare(
      capture.snapshot[field],
      catalog[member]
        .filter((row) => !externalPreviewIds[member].includes(row.id))
        .map((row) => ({
          gameId: Number(row.id),
          key: row.id,
          name: name(row.name),
          rarity: row.rarity,
          path: row.path_id,
        })),
      field
    );
  const sets = new Map(catalog.relic_sets.map((row) => [row.id, row]));
  const slots = {
    HEAD: "Head",
    HAND: "Hands",
    BODY: "Body",
    FOOT: "Feet",
    NECK: "PlanarSphere",
    OBJECT: "LinkRope",
  };
  compare(
    capture.snapshot.gearPieces,
    catalog.relic_pieces.map((row) => ({
      gameId: Number(row.id),
      key: row.id,
      name: name(row.name),
      iconPath: row.icon_path,
      setKey: row.set_id,
      setName: name(sets.get(row.set_id).name),
      rarity: row.rarity,
      category: ["NECK", "OBJECT"].includes(row.slot)
        ? "planarOrnament"
        : "relic",
      slot: slots[row.slot],
      mainAffixGroup: row.main_affix_group,
      maxLevel: row.max_level,
    })),
    "gearPieces"
  );
  compare(
    capture.snapshot.stats,
    catalog.property_tables.properties
      .filter((row) => row.relic_name !== null)
      .map((row) => ({
        key: row.id,
        name: name(row.relic_name),
        valueKind: row.value_kind,
      })),
    "stats"
  );
  compare(
    capture.snapshot.relicMainAffixes,
    catalog.progression.relic_main_affixes.map((row) => ({
      groupId: row.group_id,
      propertyId: row.property_id,
      maxLevel: row.max_level,
      levelValues: row.level_values,
    })),
    "relicMainAffixes"
  );
  compare(
    capture.packet.main,
    catalog.progression.relic_main_affixes.map((row) => ({
      group: row.group_id,
      id: row.affix_id,
      property: row.property_id,
    })),
    "packet.main"
  );
  compare(
    capture.packet.sub,
    catalog.progression.relic_sub_affixes.map((row) => ({
      group: row.group_id,
      id: row.affix_id,
      property: row.property_id,
      base: row.base_value,
      step: row.step_value,
    })),
    "packet.sub"
  );
}
