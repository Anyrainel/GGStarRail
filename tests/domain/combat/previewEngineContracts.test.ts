import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CombatUnit } from "@/domain/combat/battle/units";
import { DamageModel, unitPanels } from "@/domain/combat/evaluate/damage";
import ellen from "@/domain/combat/impl/characters/1514-ellen";
import astra from "@/domain/combat/impl/characters/1515-astra-yao";
import {
  type CharacterKitDefinition,
  defineCharacter,
} from "@/domain/combat/kit/character";
import type { StatusDef } from "@/domain/combat/kit/model";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import type { CombatReferenceData } from "@/domain/combat/model/data";
import { combineStat, finalStat, readStat } from "@/domain/combat/model/stats";
import { TeamObjective } from "@/domain/combat/optimize/objective";
import { simulateTeam } from "@/domain/combat/simulate";
import {
  type AssembledTeam,
  assembleTeam,
} from "@/domain/combat/team/assemble";
import {
  type MemberInput,
  type RelicLoadout,
  SCENARIO_PRESETS,
  type TeamInput,
} from "@/domain/combat/team/input";
import { setBetaEnabled } from "@/providers/reference/betaState";
import { loadCombatReferenceData } from "@/services/combat/referenceData";

let data: CombatReferenceData;
beforeAll(async () => {
  setBetaEnabled(true);
  data = await loadCombatReferenceData();
});
afterAll(() => setBetaEnabled(false));

const member = (
  characterId: string,
  overrides: Partial<MemberInput> = {}
): MemberInput => ({
  characterId,
  level: 80,
  eidolon: 0,
  traces: {},
  lightCone: null,
  relics: { stats: {}, sets: {} },
  ...overrides,
});
const kits = (characters: CharacterKitDefinition[]) =>
  createKitRegistry({ characters, lightCones: [], relicSets: [] });
const scenario = {
  ...SCENARIO_PRESETS.singleBoss,
  cycles: 5,
  toughness: 10000,
};
function assemble(
  members: MemberInput[],
  characters: CharacterKitDefinition[]
) {
  return assembleTeam({ members, scenario }, data, kits(characters));
}
function cast(team: AssembledTeam, slot: number, abilityId: string) {
  const unit = team.members[slot]!.unit;
  const ability = unit.behaviour?.abilities.get(abilityId);
  if (!ability) throw new Error(`Missing test ability ${abilityId}`);
  team.battle.execute(unit, ability, team.battle.mainTarget, "queued", 1);
}
function compile(team: AssembledTeam) {
  return new DamageModel(
    {
      hits: team.battle.hits,
      actions: team.battle.actions,
      duration: 550,
      cycles: 5,
      warnings: [],
    },
    team.units(),
    team.enemyMap()
  );
}
function attackStats(team: AssembledTeam, slot = 0) {
  const start = team.battle.hits.length;
  cast(team, slot, "basic");
  const record = team.battle.hits
    .slice(start)
    .find((hit) => hit.abilityId === "basic" && hit.kind === "direct");
  if (!record) throw new Error("Missing basic test record");
  const model = compile(team);
  const group = model.groups.find((entry) => entry.records.includes(record));
  if (!group) throw new Error("Missing test hit group");
  return {
    model,
    group,
    stats: model.groupStats(group, unitPanels(team.units())),
  };
}
function skillStatus(unit: CombatUnit) {
  const state = [...unit.statuses.values()].find(
    (status) => status.def.id === "astra-yao-rainbow-light"
  );
  if (!state) throw new Error("Missing Astra Skill state");
  return state.def;
}
const a2Crit = (attack: number) =>
  0.5 + Math.min(2, Math.floor(Math.max(0, attack - 2000) / 200 + 1e-9) * 0.2);

describe("Astra Yao's ordered ATK conversion", () => {
  const isolatedA2 = defineCharacter(astra.id, (k) => {
    astra.build(k);
    // These contracts isolate A2's ATK conversion from E2's independent
    // CRIT DMG. Remove each Syncopation grant before its linked buffs sync.
    k.on(
      "statusApplied",
      "a2",
      {
        subject: "self",
        when: (event) => event.status?.id === "astra-yao-syncopation",
      },
      (ctx, event) => {
        if (event.status) ctx.removeStatus(ctx.self, event.status);
      }
    );
  });
  it.each([0, 2])(
    "includes the own Skill's full ATK grant before A2 at E%s",
    (eidolon) => {
      const team = assemble(
        [
          member("1515", {
            eidolon,
            relics: { stats: { AttackDelta: 1000 }, sets: {} },
          }),
        ],
        [isolatedA2]
      );
      const unit = team.members[0]!.unit;
      expect(finalStat(unit.panel, "atk")).toBeCloseTo(1778.48848, 8);
      expect(readStat(attackStats(team).stats, "critDmg")).toBeCloseTo(0.5, 8);
      cast(team, 0, "skill");
      const active = attackStats(team).stats;
      const expectedAttack = eidolon === 2 ? 2718.7443328 : 2505.3257152;
      expect(finalStat(active, "atk")).toBeCloseTo(expectedAttack, 8);
      expect(readStat(active, "critDmg")).toBeCloseTo(
        eidolon === 2 ? 1.1 : 0.9,
        8
      );
      expect(unit.currentStat("critDmg")).toBeCloseTo(
        eidolon === 2 ? 1.1 : 0.9,
        8
      );
      // Refreshing cannot let the output of the Skill feed its own input.
      cast(team, 0, "skill");
      expect(finalStat(attackStats(team).stats, "atk")).toBeCloseTo(
        expectedAttack,
        8
      );
      const api = team.battle.api(unit, 1, unit);
      api.removeStatus(unit, skillStatus(unit));
      expect(readStat(attackStats(team).stats, "critDmg")).toBeCloseTo(0.5, 8);
      expect(unit.currentStat("critDmg")).toBeCloseTo(0.5, 8);
      cast(team, 0, "skill");
      expect(readStat(attackStats(team).stats, "critDmg")).toBeCloseTo(
        eidolon === 2 ? 1.1 : 0.9,
        8
      );
    }
  );

  it.each([0, 2])(
    "reevaluates floors, cap and later timed ATK for each candidate at E%s",
    (eidolon) => {
      const team = assemble(
        [
          member("1515", {
            eidolon,
            relics: { stats: { AttackDelta: 1000 }, sets: {} },
          }),
        ],
        [isolatedA2]
      );
      const unit = team.members[0]!.unit;
      cast(team, 0, "skill");
      const { model, group } = attackStats(team);
      const panels = unitPanels(team.units());
      const ratio = eidolon === 2 ? 0.36 : 0.24;
      for (const targetAttack of [
        2199.99, 2200, 2399.99, 2400, 3999.99, 4000, 9000,
      ]) {
        const candidate = unit.panel.slice();
        const unconverted = (targetAttack - 300) / (1 + ratio);
        combineStat(
          candidate,
          "atkFlat",
          unconverted - finalStat(candidate, "atk")
        );
        const scored = model.groupStats(group, {
          panel: (id) => (id === unit.id ? candidate : panels.panel(id)),
        });
        expect(finalStat(scored, "atk")).toBeCloseTo(targetAttack, 6);
        expect(readStat(scored, "critDmg")).toBeCloseTo(
          a2Crit(targetAttack),
          8
        );
      }
      const timed: StatusDef = {
        id: "test-later-atk",
        origin: "skill",
        duration: { turns: 1 },
        modifiers: [{ stat: "atkFlat", value: 1000 }],
      };
      const api = team.battle.api(unit, 1, unit);
      api.applyStatus(unit, timed);
      const boosted = attackStats(team).stats;
      expect(readStat(boosted, "critDmg")).toBeCloseTo(
        a2Crit(finalStat(boosted, "atk")),
        8
      );
      expect(readStat(boosted, "critDmg")).toBeGreaterThan(
        eidolon === 2 ? 1.1 : 0.9
      );
      api.removeStatus(unit, timed);
      expect(readStat(attackStats(team).stats, "critDmg")).toBeCloseTo(
        eidolon === 2 ? 1.1 : 0.9,
        8
      );
    }
  );

  it("uses the live snapshot for every Astra damage entry point", () => {
    const team = assemble(
      [member("1515", { relics: { stats: { AttackDelta: 1000 }, sets: {} } })],
      [astra]
    );
    cast(team, 0, "skill");
    for (const id of [
      "basic",
      "enhancedBasic",
      "zeroLinkCadenza",
      "zeroLinkMinuet",
      "ultimate",
      "basic",
    ])
      cast(team, 0, id);
    const model = compile(team);
    const groups = model.groups.filter(
      (group) =>
        group.sample.attackerId === "ally:0" && group.sample.kind === "direct"
    );
    expect(new Set(groups.map((group) => group.sample.abilityId))).toEqual(
      new Set([
        "basic",
        "enhancedBasic",
        "zeroLinkCadenza",
        "zeroLinkMinuet",
        "ultimate",
        "zoneAdditional",
      ])
    );
    for (const group of groups)
      expect(
        readStat(model.groupStats(group, unitPanels(team.units())), "critDmg")
      ).toBeCloseTo(0.9, 8);
  });

  it("expires the ordered input with the actual applier turn-start clock", () => {
    const once = defineCharacter("1515", (k) => {
      astra.build(k);
      k.on("actionEnd", "skill", { abilityKinds: ["skill"] }, (ctx) =>
        ctx.setCounter(ctx.self, "test-used-skill", 1)
      );
      k.policy({
        turn: (view) =>
          view.self.counter("test-used-skill") > 0 ? "basic" : "skill",
        ultimate: () => false,
      });
    });
    const result = simulateTeam(
      {
        members: [
          member("1515", {
            relics: { stats: { AttackDelta: 1000 }, sets: {} },
          }),
        ],
        scenario,
      },
      data,
      kits([once])
    );
    const panels = unitPanels(result.team.units());
    const groups = result.model.groups
      .filter((group) => group.sample.abilityId === "basic")
      .sort((left, right) => left.sample.time - right.sample.time);
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(
      readStat(result.model.groupStats(groups[0]!, panels), "critDmg")
    ).toBeCloseTo(0.9, 8);
    expect(
      readStat(result.model.groupStats(groups.at(-1)!, panels), "critDmg")
    ).toBeCloseTo(0.5, 8);
  });

  it("keeps cached objective scores equal to full simulations for changing ATK panels", () => {
    const input: TeamInput = { members: [member("1515")], scenario };
    const registry = kits([astra]);
    const objective = new TeamObjective(input, 0, data, registry);
    const loadouts: RelicLoadout[] = [
      { stats: { AttackDelta: 1000 }, sets: {} },
      { stats: { AttackDelta: 1600, CriticalDamageBase: 0.4 }, sets: {} },
      { stats: { AttackDelta: 2500 }, sets: {} },
    ];
    for (const relics of loadouts) {
      const result = simulateTeam(
        { ...input, members: [{ ...input.members[0]!, relics }] },
        data,
        registry
      );
      expect(objective.evaluate(relics)).toBeCloseTo(result.report.total, 6);
      expect(objective.report(relics).total).toBeCloseTo(
        result.report.total,
        6
      );
    }
    expect(objective.simulations).toBe(1);
  });

  it("preserves the existing default non-chaining conversion phase", () => {
    const defaultConversion = defineCharacter("1515", (k) => {
      k.stat("talent", {
        stat: "atkFlat",
        scaling: { source: "holder", stat: "atk", ratio: 1 },
      });
      k.stat("a2", {
        stat: "critDmg",
        scaling: { source: "holder", stat: "atk", ratio: 0.001 },
      });
      k.ability({
        id: "basic",
        kind: "basic",
        hits: [{ shape: "single", main: 1 }],
      });
    });
    const team = assemble([member("1515")], [defaultConversion]);
    const initial = finalStat(team.members[0]!.unit.panel, "atk");
    const stats = attackStats(team).stats;
    expect(finalStat(stats, "atk")).toBeCloseTo(initial * 2, 8);
    expect(readStat(stats, "critDmg")).toBeCloseTo(0.5 + initial * 0.001, 8);
  });
});

const support = (
  id: string,
  build?: (k: Parameters<CharacterKitDefinition["build"]>[0]) => void
) =>
  defineCharacter(id, (k) => {
    k.ability({ id: "basic", kind: "basic", energy: 0, hits: [] });
    k.policy({ turn: () => "basic", ultimate: () => false });
    build?.(k);
  });
const benefit = (id: string, value = 0.1): StatusDef => ({
  id,
  origin: "skill",
  duration: { turns: 1 },
  modifiers: [{ stat: "critRate", value }],
});
function expectEllenTier(team: AssembledTeam, providers: number) {
  const stats = attackStats(team).stats;
  const target = team.members[0]!.unit;
  const sources = team.battle.api(target, 1, target).buffProviders(target);
  expect(sources).toHaveLength(providers);
  expect(
    sources.every((unit) => unit.kind === "character" && unit !== target)
  ).toBe(true);
  expect(readStat(stats, "critDmg")).toBeCloseTo(
    0.5 + Math.min(2, providers) * 0.64,
    8
  );
  const traceBoost = data.characters
    .get("1514")!
    .trace_stats.filter((entry) => entry.property_id === "IceAddedRatio")
    .reduce((total, entry) => total + entry.value, 0);
  expect(readStat(stats, "dmgBoost")).toBeCloseTo(
    traceBoost + (providers >= 2 ? 0.48 : 0),
    8
  );
}

describe("Ellen's distinct active buff providers", () => {
  it("keeps an active Ultimate-only benefit as a provider during a Basic attack", () => {
    const team = assemble(
      [member("1514"), member("1309")],
      [ellen, support("1309")]
    );
    const target = team.members[0]!.unit;
    const source = team.members[1]!.unit;
    team.battle.api(source, 1, source).applyStatus(target, {
      id: "ultimate-only-benefit",
      origin: "skill",
      modifiers: [
        { stat: "dmgBoost", value: 0.2, filter: { tags: ["ultimate"] } },
      ],
    });
    expectEllenTier(team, 1);
  });
  it("counts zero, one, two and three other Characters and deduplicates their effects", () => {
    const team = assemble(
      [member("1514"), member("1309"), member("1102"), member("1005")],
      [ellen, support("1309"), support("1102"), support("1005")]
    );
    const target = team.members[0]!.unit;
    expectEllenTier(team, 0);
    for (let slot = 1; slot <= 3; slot++) {
      const source = team.members[slot]!.unit;
      const api = team.battle.api(source, 1, source);
      api.applyStatus(target, benefit(`provider-${slot}`));
      api.applyStatus(target, benefit(`another-provider-${slot}`));
      expectEllenTier(team, slot);
    }
  });

  it("includes permanent aura plus timed status from one provider and removes a provider only after its final benefit ends", () => {
    const first = support("1309", (k) =>
      k.teamStat("talent", { stat: "critRate", value: 0.1 })
    );
    const team = assemble(
      [member("1514"), member("1309"), member("1102")],
      [ellen, first, support("1102")]
    );
    const target = team.members[0]!.unit;
    const one = team.members[1]!.unit;
    const two = team.members[2]!.unit;
    const oneApi = team.battle.api(one, 1, one);
    const twoApi = team.battle.api(two, 1, two);
    const firstBuff = benefit("first-status");
    const secondBuff = benefit("second-status");
    expectEllenTier(team, 1);
    oneApi.applyStatus(target, firstBuff);
    expectEllenTier(team, 1);
    twoApi.applyStatus(target, secondBuff);
    expectEllenTier(team, 2);
    oneApi.removeStatus(target, firstBuff);
    expectEllenTier(team, 2);
    twoApi.removeStatus(target, secondBuff);
    expectEllenTier(team, 1);
    twoApi.applyStatus(target, secondBuff);
    twoApi.applyStatus(target, secondBuff);
    expectEllenTier(team, 2);
  });

  it("ignores self, enemy, zero, inactive and target-ineligible benefits", () => {
    const first = support("1309", (k) =>
      k.teamStat("talent", { stat: "critRate", value: 0.1 }, "allies", {
        combatTypes: ["Quantum"],
      })
    );
    const team = assemble(
      [member("1514"), member("1309"), member("1102")],
      [ellen, first, support("1102")]
    );
    const target = team.members[0]!.unit;
    const selfApi = team.battle.api(target, 1, target);
    selfApi.applyStatus(target, benefit("self-only"));
    const source = team.members[1]!.unit;
    const api = team.battle.api(source, 1, source);
    api.applyStatus(target, benefit("zero", 0));
    api.applyStatus(target, {
      id: "inactive-threshold",
      origin: "skill",
      modifiers: [
        {
          stat: "critRate",
          scaling: { source: "holder", stat: "atk", atLeast: 1e9, ratio: 0.1 },
        },
      ],
    });
    api.applyStatus(target, { ...benefit("debuff-on-ally"), debuff: true });
    api.applyStatus(team.enemies[0]!, benefit("enemy-debuff"));
    const enemy = team.enemies[0]!;
    team.battle
      .api(enemy, 1, enemy)
      .applyStatus(target, benefit("enemy-provider"));
    expectEllenTier(team, 0);
  });

  it("counts an active shield marker but not an arbitrary empty marker", () => {
    const team = assemble(
      [member("1514"), member("1309")],
      [ellen, support("1309")]
    );
    const target = team.members[0]!.unit;
    const source = team.members[1]!.unit;
    const api = team.battle.api(source, 1, source);
    api.applyStatus(target, { id: "empty-marker", origin: "skill" });
    expectEllenTier(team, 0);
    const shield: StatusDef = {
      id: "active-shield",
      origin: "skill",
      family: "shield",
      duration: { turns: 1 },
    };
    api.applyStatus(target, shield);
    expectEllenTier(team, 1);
    api.removeStatus(target, shield);
    expectEllenTier(team, 0);
  });

  it("drops the timed provider when its real holder-clock duration expires", () => {
    const first = support("1309", (k) => {
      const timed = k.status(benefit("initial-timed-benefit"));
      k.on("battleStart", "skill", { subject: "any" }, (ctx) =>
        ctx.applyStatus(ctx.allies[0]!, timed)
      );
    });
    const basicEllen = defineCharacter("1514", (k) => {
      ellen.build(k);
      k.policy({ turn: () => "basic", ultimate: () => false });
    });
    const result = simulateTeam(
      { members: [member("1514"), member("1309")], scenario },
      data,
      kits([basicEllen, first])
    );
    const panels = unitPanels(result.team.units());
    const groups = result.model.groups
      .filter(
        (group) =>
          group.sample.attackerId === "ally:0" &&
          group.sample.abilityId === "basic"
      )
      .sort((left, right) => left.sample.time - right.sample.time);
    expect(groups.length).toBeGreaterThanOrEqual(2);
    expect(
      readStat(result.model.groupStats(groups[0]!, panels), "critDmg")
    ).toBeCloseTo(1.14, 8);
    expect(
      readStat(result.model.groupStats(groups.at(-1)!, panels), "critDmg")
    ).toBeCloseTo(0.5, 8);
  });

  it("normalizes a summoned or memosprite applier to its Character without double counting the owner", () => {
    const first = support("1309", (k) => {
      k.memosprite({
        servantId: "test-memo",
        speed: { flat: 100 },
        presentAtStart: true,
        abilities: [{ id: "basic", kind: "memospriteSkill", hits: [] }],
      });
      k.summon({
        id: "test-summon",
        speed: 100,
        abilities: [{ id: "basic", kind: "followUp", hits: [] }],
        policy: () => "basic",
      });
    });
    const team = assemble([member("1514"), member("1309")], [ellen, first]);
    const target = team.members[0]!.unit;
    const owner = team.members[1]!.unit;
    const ownerApi = team.battle.api(owner, 1, owner);
    const memo = team.battle.allies.find((unit) => unit.kind === "memosprite")!;
    const summon = ownerApi.summon(owner, "test-summon") as CombatUnit;
    team.battle.api(memo, 1, memo).applyStatus(target, benefit("memo-benefit"));
    expectEllenTier(team, 1);
    team.battle
      .api(summon, 1, summon)
      .applyStatus(target, benefit("summon-benefit"));
    ownerApi.applyStatus(target, benefit("owner-benefit"));
    expectEllenTier(team, 1);
  });

  it("reevaluates a conditionally effective aura for each optimized candidate", () => {
    const first = support("1309", (k) =>
      k.teamStat("talent", {
        stat: "critRate",
        scaling: {
          source: "holder",
          stat: "atk",
          threshold: 2000,
          ratio: 0.0001,
        },
      })
    );
    const input: TeamInput = {
      members: [member("1514"), member("1309")],
      scenario,
    };
    const registry = kits([ellen, first]);
    const objective = new TeamObjective(input, 0, data, registry);
    const loadouts: RelicLoadout[] = [
      { stats: {}, sets: {} },
      { stats: { AttackDelta: 2000 }, sets: {} },
    ];
    for (const [index, relics] of loadouts.entries()) {
      const result = simulateTeam(
        {
          ...input,
          members: [{ ...input.members[0]!, relics }, input.members[1]!],
        },
        data,
        registry
      );
      const group = result.model.groups.find(
        (entry) =>
          entry.sample.attackerId === "ally:0" &&
          entry.sample.abilityId === "iceSeaDive"
      )!;
      expect(group).toBeDefined();
      const stats = result.model.groupStats(
        group,
        unitPanels(result.team.units())
      );
      expect(readStat(stats, "critDmg")).toBeCloseTo(
        index === 0 ? 0.5 : 1.14,
        8
      );
      expect(objective.evaluate(relics)).toBeCloseTo(result.report.total, 6);
    }
    expect(objective.simulations).toBe(1);
  });
});
