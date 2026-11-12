import { beforeAll, describe, expect, it } from "vitest";
import type { CombatUnit } from "@/domain/combat/battle/units";
import { DamageModel, unitPanels } from "@/domain/combat/evaluate/damage";
import sparxieKit from "@/domain/combat/impl/characters/1501-sparxie";
import yaoKit from "@/domain/combat/impl/characters/1502-yao-guang";
import pearlKit from "@/domain/combat/impl/characters/1503-pearl";
import evanesciaKit from "@/domain/combat/impl/characters/1505-evanescia";
import wolfKit from "@/domain/combat/impl/characters/1506-silver-wolf-lv999";
import ahaKit from "@/domain/combat/impl/characters/1511-aeon-aha";
import aventurineKit from "@/domain/combat/impl/characters/1513-aventurine-waveflair";
import trailblazerKit from "@/domain/combat/impl/characters/8009-trailblazer-elation";
import coneKit from "@/domain/combat/impl/lightCones/23065-upon-the-first-echo-of-aha";
import {
  CharacterKitBuilder,
  defineCharacter,
} from "@/domain/combat/kit/character";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import type { CombatReferenceData } from "@/domain/combat/model/data";
import { combineStat } from "@/domain/combat/model/stats";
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
import { loadCombatReferenceData } from "@/services/combat/referenceData";

let data: CombatReferenceData;
beforeAll(async () => {
  data = await loadCombatReferenceData();
});
const real = [
  ahaKit,
  sparxieKit,
  yaoKit,
  pearlKit,
  evanesciaKit,
  wolfKit,
  aventurineKit,
  trailblazerKit,
];
const registry = (characters = real) =>
  createKitRegistry({ characters, lightCones: [coneKit], relicSets: [] });
const member = (characterId: string, eidolon = 0): MemberInput => ({
  characterId,
  level: 80,
  eidolon,
  traces: {},
  lightCone: null,
  relics: { stats: {}, sets: {} },
});
function setup(ids: string[], eidolon = 0) {
  const input: TeamInput = {
    members: ids.map((id) => member(id, id === "1511" ? eidolon : 0)),
    scenario: { ...SCENARIO_PRESETS.bossWithAdds, cycles: 2, toughness: 10000 },
  };
  const kits = registry();
  const team = assembleTeam(input, data, kits);
  team.battle.emit(
    { type: "battleStart", unit: team.members[0]!.unit, weight: 1 },
    null
  );
  return { team, input, kits };
}
function cast(
  team: AssembledTeam,
  slot: number,
  id: string,
  target: CombatUnit | null = null
) {
  const unit = team.members[slot]!.unit;
  const ability = unit.behaviour?.abilities.get(id);
  if (!ability) throw new Error(`Missing test ability ${id}`);
  team.battle.execute(
    unit,
    ability,
    target ?? team.battle.mainTarget,
    "queued",
    1
  );
}
function activate(team: AssembledTeam) {
  const slot = team.members.findIndex((entry) => entry.data.id === "1511");
  cast(team, slot, "ultimate");
}
function deactivate(team: AssembledTeam) {
  const unit = team.members.find((entry) => entry.data.id === "1511")!.unit;
  const face = [...unit.statuses.values()].find(
    (state) => state.def.id === "aeon-aha-faces-of-elation"
  )!;
  team.battle.api(unit, 1, unit).removeStatus(unit, face.def);
}
function model(team: AssembledTeam) {
  return new DamageModel(
    {
      hits: team.battle.hits,
      actions: team.battle.actions,
      duration: 250,
      cycles: 2,
      warnings: [],
    },
    team.units(),
    team.enemyMap()
  );
}

describe("conditional Elation source rows and lifecycle", () => {
  it.each([0, 6])(
    "advances the pre-existing Aha by 20%%, with E6's first-use full advance at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1501"], eidolon);
      const aha = team.battle.aha!;
      expect(aha.inActionOrder).toBe(false);
      activate(team);
      expect(aha.distance).toBe(eidolon === 6 ? 0 : 8000);
      aha.distance = 10000;
      activate(team);
      expect(aha.distance).toBe(8000);
    }
  );

  it("expires Faces at the playable Aeon's third turn start, with active rows visible to the normal timeline", () => {
    const observed: {
      time: number;
      row: number;
      speed: number;
      action: string;
    }[] = [];
    const once = defineCharacter("1511", (k) => {
      ahaKit.build(k);
      k.policy({
        turn: () => "basic",
        ultimate: (view) => view.self.counter("aeon-aha-ultimates") < 1,
      });
      k.on("actionStart", "talent", {}, (ctx, event) =>
        observed.push({
          time: ctx.time,
          row: ctx.elationAscension,
          speed: ctx.self.speed,
          action: event.abilityId ?? "",
        })
      );
    });
    const support = defineCharacter("1501", (k) => {
      k.ability({ id: "basic", kind: "basic", hits: [] });
      k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
        const owner = ctx.allies.find((unit) => unit.definitionId === "1511")!;
        ctx.setCounter(owner, "aeon-aha-wishpower", 8);
        ctx.addTeamResource("punchline", 50);
      });
      k.policy({ turn: () => "basic", ultimate: () => false });
    });
    const input: TeamInput = {
      members: [member("1511", 2), member("1501")],
      scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 5 },
    };
    const result = simulateTeam(input, data, registry([once, support]));
    const basics = observed.filter((entry) => entry.action === "basic");
    expect(basics.length).toBeGreaterThanOrEqual(3);
    expect(basics.slice(0, 3).map((entry) => entry.row)).toEqual([2, 2, 0]);
    expect(result.team.battle.elationAscension).toBe(0);
    expect(
      observed.filter((entry) => entry.action === "elationSkill").length
    ).toBeGreaterThan(0);
  });
  it.each([
    "1501",
    "1502",
    "1503",
    "1505",
    "1506",
    "1511",
    "1513",
    "8009",
    "8010",
  ])(
    "reads both %s29 rows independently of ordinary Trace/Eidolon levels",
    (id) => {
      const character = data.characters.get(id)!;
      expect(character).toBeDefined();
      const builder = new CharacterKitBuilder(character, {
        eidolon: 6,
        traces: {},
      });
      const skill = character.skills.find((entry) => entry.id === `${id}29`)!;
      for (const row of [1, 2] as const)
        for (const [index, value] of skill.levels
          .find((entry) => entry.level === row)!
          .parameters.entries()) {
          expect(builder.pathAscensionParam(row, index + 1)).toBe(value);
        }
      expect(builder.ascensionParam({ elationAscension: 0 }, 1)).toBe(0);
      expect(() => builder.pathAscensionParam(1, 999)).toThrow();
    }
  );

  it.each([0, 2])(
    "activates row %s through the real Ultimate and removes every conditional modifier with Faces",
    (eidolon) => {
      const { team } = setup(["1511", "1501", "1506"], eidolon);
      const aha = team.members[0]!.unit;
      const sparxie = team.members[1]!.unit;
      const wolf = team.members[2]!.unit;
      expect(team.battle.elationAscension).toBe(0);
      expect(team.battle.api(aha, 1, aha).aha).toBe(team.battle.aha);
      const baseCrit = wolf.currentStat("critDmg");
      activate(team);
      expect(team.battle.elationAscension).toBe(eidolon === 2 ? 2 : 1);
      expect(
        aha.currentStat("critRate") - aha.panelStat("critRate")
      ).toBeCloseTo(eidolon === 2 ? 0.2 : 0.12);
      expect(sparxie.currentStat("defIgnore")).toBeCloseTo(
        eidolon === 2 ? 0.2 : 0.15
      );
      expect(wolf.currentStat("critDmg") - baseCrit).toBeCloseTo(0.4);
      deactivate(team);
      expect(team.battle.elationAscension).toBe(0);
      expect(sparxie.currentStat("defIgnore")).toBe(0);
      expect(wolf.currentStat("critDmg")).toBeCloseTo(baseCrit);
    }
  );

  it.each([0, 2])(
    "Sparxie uses conditional multiplier, team DEF ignore and capped expected Straight Fire Bliss at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1501"], eidolon);
      const unit = team.members[1]!.unit;
      const api = team.battle.api(unit, 1, unit);
      const start = team.battle.hits.length;
      cast(team, 1, "elationSkill");
      const normal = team.battle.hits[start]!.multiplier;
      activate(team);
      const boosted = team.battle.hits.length;
      cast(team, 1, "elationSkill");
      expect(team.battle.hits[boosted]!.multiplier / normal).toBeCloseTo(
        eidolon === 2 ? 2.2 : 1.5
      );
      api.grantCertifiedBanger(unit, 1000);
      const before = api.teamResource("punchline");
      cast(team, 1, "farm");
      const skill = data.characters
        .get("1501")!
        .skills.find((entry) => entry.id === "150109")!
        .levels.find((entry) => entry.level === 10)!;
      expect(api.teamResource("punchline") - before).toBeCloseTo(
        (skill.parameters[2]! + skill.parameters[1]!) / 2 +
          (eidolon === 2 ? 6 : 4)
      );
    }
  );

  it.each([0, 2])(
    "Yao Guang gains the correct Great Boon multiplier and fixed Ultimate resources at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1502"], eidolon);
      const unit = team.members[1]!.unit;
      const api = team.battle.api(unit, 1, unit);
      api.grantCertifiedBanger(unit, 20);
      cast(team, 0, "basic");
      const normal = team.battle.hits.find(
        (hit) => hit.abilityId === "greatBoon"
      )!.multiplier;
      activate(team);
      const start = team.battle.hits.length;
      cast(team, 0, "basic");
      expect(
        team.battle.hits
          .slice(start)
          .find((hit) => hit.abilityId === "greatBoon")!.multiplier / normal
      ).toBeCloseTo(eidolon === 2 ? 1.4 : 1.2);
      unit.energy = 0;
      const before = api.teamResource("punchline");
      cast(team, 1, "ultimate");
      expect(unit.energy).toBeCloseTo(eidolon === 2 ? 35 : 17);
      expect(api.teamResource("punchline") - before).toBeCloseTo(15);
    }
  );

  it.each([0, 2])(
    "Pearl caps all grants at 75 during ascension and trims to the normal cap on expiry at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1503"], eidolon);
      const unit = team.members[1]!.unit;
      const api = team.battle.api(unit, 1, unit);
      api.grantCertifiedBanger(unit, 1000);
      const normalCap = unit.certifiedBanger();
      expect(normalCap).toBeLessThan(75);
      activate(team);
      api.grantCertifiedBanger(unit, 1000);
      expect(unit.certifiedBanger()).toBe(75);
      deactivate(team);
      expect(unit.certifiedBanger()).toBe(normalCap);
    }
  );

  it.each([0, 2])(
    "Pearl retains the conditional fraction of the extra turn's temporary resources at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1503", "1501", "1502"], eidolon);
      activate(team);
      cast(team, 1, "ultimate", team.members[2]!.unit);
      const chosen = team.members[2]!.unit;
      const before = chosen.certifiedBanger();
      team.battle.emit(
        { type: "turnStart", unit: chosen, extraTurn: true, weight: 1 },
        chosen
      );
      const temporaryBanger = chosen.certifiedBanger() - before;
      const grant = chosen.bangers.at(-1)!;
      const remaining = grant.remaining;
      const punchline = team.battle.teamResources.get("punchline") ?? 0;
      const temporary = team.members[1]!.unit.counter(
        "archetype-extra-punchline"
      );
      expect(temporary).toBeGreaterThan(0);
      team.battle.emit(
        { type: "turnEnd", unit: chosen, extraTurn: true, weight: 1 },
        chosen
      );
      const retained = eidolon === 2 ? 0.2 : 0.1;
      expect(
        (team.battle.teamResources.get("punchline") ?? 0) - punchline
      ).toBeCloseTo(-temporary * (1 - retained));
      expect(chosen.certifiedBanger() - before).toBeCloseTo(
        temporaryBanger * retained
      );
      expect(
        chosen.bangers.find((entry) => entry.id === grant.id)?.remaining
      ).toBe(remaining);
    }
  );

  it.each([0, 2])(
    "Evanescia stores capped overflow, refunds without Talent Banger, and consumes one nonstacking multiplier at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1505"], eidolon);
      activate(team);
      const unit = team.members[1]!.unit;
      const api = team.battle.api(unit, 1, unit);
      unit.energy = unit.maxEnergy;
      api.gainEnergy(unit, 1000, { fixed: true });
      const cap = eidolon === 2 ? 240 : 60;
      expect(unit.counter("path-ascension-overflow")).toBe(cap);
      api.grantCertifiedBanger(unit, 480);
      const banger = unit.certifiedBanger();
      unit.energy = 0;
      const start = team.battle.hits.length;
      cast(team, 1, "ultimate");
      expect(unit.energy).toBe(cap + 5);
      // The Ultimate's ordinary 5 Energy still triggers the Talent; the
      // stored 60/240 refund must not be converted to Certified Banger.
      expect(unit.certifiedBanger()).toBe(banger + 5);
      expect(unit.counter("path-ascension-overflow")).toBe(0);
      const first = team.battle.hits[start]!.multiplier;
      const next = team.battle.hits.length;
      cast(team, 1, "ultimate");
      expect(first / team.battle.hits[next]!.multiplier).toBeCloseTo(
        eidolon === 2 ? 2.5 : 1.75
      );
      expect(unit.currentStat("defIgnore")).toBeCloseTo(
        eidolon === 2 ? 0.24 : 0.1
      );
      deactivate(team);
      expect(unit.counter("path-ascension-overflow")).toBe(0);
      expect(unit.currentStat("defIgnore")).toBe(0);
    }
  );

  it.each([0, 2])(
    "Silver Wolf receives actual Party Trick gains as Hidden MMR with the conditional cap at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1506"], eidolon);
      activate(team);
      const wolf = team.members[1]!.unit;
      const api = team.battle.api(wolf, 1, wolf);
      api.grantCertifiedBanger(wolf, 100);
      expect(wolf.counter("hidden-mmr")).toBeCloseTo(eidolon === 2 ? 40 : 20);
      api.grantCertifiedBanger(wolf, 10000);
      expect(wolf.counter("hidden-mmr")).toBe(eidolon === 2 ? 1059 : 420);
      deactivate(team);
      expect(wolf.counter("hidden-mmr")).toBe(300);
      api.grantCertifiedBanger(wolf, 100);
      expect(wolf.counter("hidden-mmr")).toBe(300);
    }
  );

  it.each([0, 2])(
    "Waveflair grants active team SPD and solo A4 benefits alongside only Aeon Aha at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1513"], eidolon);
      const wave = team.members[1]!.unit;
      const aha = team.battle.aha!;
      const normal = wave.speed;
      activate(team);
      expect(wave.speed - normal).toBeCloseTo(
        wave.currentStat("spdBase") * (eidolon === 2 ? 0.25 : 0.15)
      );
      const fervor = wave.counter("fervor");
      const banger = wave.certifiedBanger();
      const punchline = team.battle.teamResources.get("punchline") ?? 0;
      const speed = aha.speed;
      cast(team, 0, "basic");
      expect(wave.counter("fervor") - fervor).toBe(eidolon === 2 ? 5 : 4);
      expect(wave.certifiedBanger() - banger).toBe(2);
      expect(
        (team.battle.teamResources.get("punchline") ?? 0) - punchline
      ).toBe(eidolon === 2 ? 4 : 3);
      expect(aha.speed - speed).toBe(25);
      const start = team.battle.hits.length;
      cast(team, 1, "elationSkill");
      expect(team.battle.hits[start]!.tags).toContain("followUp");
      team.battle.emit({ type: "ahaInstantEnd", unit: aha, weight: 1 }, null);
      expect(aha.currentStat("spdFlat")).toBe(0);
      deactivate(team);
      expect(wave.speed).toBeCloseTo(normal);
    }
  );
});

describe("deferred True DMG, ownership and timeline", () => {
  it.each([0, 4])(
    "refunds only the consumed ordinary Instant pool and records the correct E%s tally ratio",
    (eidolon) => {
      const seen: { extra: boolean; before: number; after: number }[] = [];
      let before = 0;
      const observedAha = defineCharacter("1511", (k) => {
        k.on("ahaInstantEnd", "talent", { subject: "any" }, (ctx) => {
          before = ctx.teamResource("punchline");
        });
        ahaKit.build(k);
        k.on("ahaInstantEnd", "talent", { subject: "any" }, (ctx, event) =>
          seen.push({
            extra: event.extraTurn === true,
            before,
            after: ctx.teamResource("punchline"),
          })
        );
        k.policy({
          turn: () => "basic",
          ultimate: (view) => view.self.counter("aeon-aha-ultimates") < 1,
        });
      });
      const helper = defineCharacter("1501", (k) => {
        k.ability({ id: "basic", kind: "basic", hits: [] });
        k.ability({
          id: "elationSkill",
          kind: "elationSkill",
          hits: [{ shape: "single", main: 1 }],
        });
        k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
          ctx.setCounter(ctx.allies[0]!, "aeon-aha-wishpower", 8);
          ctx.addTeamResource("punchline", 40);
          ctx.ahaExtraTurn(20);
        });
        k.policy({ turn: () => "basic", ultimate: () => false });
      });
      const result = simulateTeam(
        {
          members: [member("1511", eidolon), member("1501")],
          scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 },
        },
        data,
        registry([observedAha, helper])
      );
      expect(
        seen.some((entry) => entry.extra && entry.before === entry.after)
      ).toBe(true);
      expect(
        seen.some(
          (entry) => !entry.extra && entry.before === 0 && entry.after === 4
        )
      ).toBe(true);
      for (const hit of result.log.hits.filter((entry) => entry.damageTally))
        expect(hit.damageTally!.ratio).toBeCloseTo(eidolon === 4 ? 0.25 : 0.2);
    }
  );

  it.each([1, 5])(
    "LC S%s triggers through real single-ally Skill events for Characters and memosprites only",
    (superimposition) => {
      const wearerKit = defineCharacter("1502", (k) => {
        k.ability({ id: "basic", kind: "basic", hits: [] });
        k.ability({ id: "skill", kind: "skill", target: "ally", hits: [] });
        k.ability({
          id: "teamSkill",
          kind: "skill",
          target: "allies",
          hits: [],
        });
        k.memosprite({
          servantId: "test-memo",
          speed: { flat: 100 },
          presentAtStart: true,
          abilities: [{ id: "basic", kind: "memospriteSkill", hits: [] }],
        });
      });
      for (const targetKind of [
        "character",
        "memosprite",
        "self",
        "enemy",
        "allies",
      ] as const) {
        const input: TeamInput = {
          members: [
            {
              ...member("1502"),
              lightCone: { id: "23065", level: 80, superimposition },
            },
            member("1511"),
          ],
          scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 },
        };
        const team = assembleTeam(input, data, registry([wearerKit, ahaKit]));
        const wearer = team.members[0]!.unit;
        const target =
          targetKind === "memosprite"
            ? team.battle.allies.find((unit) => unit.kind === "memosprite")!
            : targetKind === "character"
              ? team.members[1]!.unit
              : targetKind === "enemy"
                ? team.enemies[0]!
                : wearer;
        cast(team, 0, targetKind === "allies" ? "teamSkill" : "skill", target);
        const positive =
          targetKind === "character" || targetKind === "memosprite";
        const expected = superimposition === 5 ? 18 : 10;
        expect(team.battle.teamResources.get("punchline") ?? 0).toBe(
          positive ? expected : 0
        );
        for (const ally of team.battle.allies)
          expect(ally.currentStat("defIgnore")).toBeCloseTo(
            positive ? (superimposition === 5 ? 0.24 : 0.16) : 0
          );
        cast(team, 0, "skill", target);
        expect(team.battle.teamResources.get("punchline") ?? 0).toBe(
          positive ? expected : 0
        );
      }
    }
  );
  it("evaluates only the bounded non-True damage, includes Break and Super Break, and evenly releases without a second formula", () => {
    const { team } = setup(["1511", "1501"]);
    const owner = team.members[0]!.unit;
    const ally = team.members[1]!.unit;
    const api = team.battle.api(ally, 1, ally);
    const trueStatus = {
      id: "test-other-true-damage",
      origin: "talent" as const,
      modifiers: [
        { stat: "trueDmg" as const, value: 0.5 },
        { stat: "superBreakDmg" as const, value: 1 },
      ],
    };
    api.applyStatus(ally, trueStatus);
    const start = api.beginDamageTally();
    api.deal({ shape: "single", main: 1 });
    api.deal({ shape: "single", main: 1, kind: "break" });
    api.deal({ shape: "single", main: 1, kind: "superBreak" });
    const end = api.beginDamageTally();
    team.battle
      .api(owner, 1, owner)
      .releaseDamageTally(start, 0.2, { end, abilityId: "elationSkillTally" });
    // Damage after the closed window is excluded, as are prior True releases.
    api.deal({ shape: "single", main: 100 });
    const evaluated = model(team);
    const panels = unitPanels(team.units());
    const bounded = new DamageModel(
      {
        hits: team.battle.hits.slice(start, end),
        actions: [],
        duration: 250,
        cycles: 2,
        warnings: [],
      },
      team.units(),
      team.enemyMap()
    );
    const base = bounded.groups.reduce(
      (sum, group) =>
        sum + bounded.evaluateGroup(group, panels, undefined, false),
      0
    );
    const release = evaluated.groups.filter(
      (group) => group.sample.damageTally !== undefined
    );
    expect(release).toHaveLength(3);
    for (const group of release) {
      expect(group.sample.attackerId).toBe(owner.id);
      expect(evaluated.evaluateGroup(group, panels)).toBeCloseTo(
        (base * 0.2) / 3
      );
    }
    const candidate = ally.panel.slice();
    combineStat(candidate, "atkPct", 1);
    const swapped = {
      panel: (id: string) => (id === ally.id ? candidate : panels.panel(id)),
    };
    expect(
      release.reduce(
        (sum, group) => sum + evaluated.evaluateGroup(group, swapped),
        0
      )
    ).toBeGreaterThan(base * 0.2);
    expect(() => api.releaseDamageTally(end + 100, 0.2)).toThrow(
      "Invalid damage tally window"
    );
  });

  it.each([0, 4])(
    "A2 uses the actual Emanator's panel, combat type, Party Trick and ownership at E%s",
    (eidolon) => {
      const { team } = setup(["1511", "1501", "1502"], eidolon);
      if (eidolon > 0) activate(team);
      const selected = team.members[2]!.unit;
      team.battle.api(selected, 1, selected).grantCertifiedBanger(selected, 79);
      cast(team, 0, "skill", selected);
      cast(team, 0, "skillFollowUp");
      const hits = team.battle.hits.filter((hit) => hit.origin === "a2");
      expect(hits).toHaveLength(3);
      for (const hit of hits) {
        expect(hit.attackerId).toBe(selected.id);
        expect(hit.statUnitId).toBe(selected.id);
        expect(hit.combatType).toBe(selected.combatType);
        expect(hit.punchline).toBe(79);
        expect(hit.hit.silent).toBe(true);
      }
      const evaluated = model(team);
      const group = evaluated.groups.find(
        (entry) => entry.sample.origin === "a2"
      )!;
      expect(evaluated.groupStats(group, unitPanels(team.units()))).not.toEqual(
        team.members[0]!.unit.panel
      );
      expect(group.statUnitId).toBe(selected.id);
    }
  );

  it.each([0, 1, 2, 3])(
    "resolves Aeon Aha last from slot %s in ordinary and extra Instants, after queued reactions",
    (ahaSlot) => {
      const ids = ["1501", "1502", "1503"];
      ids.splice(ahaSlot, 0, "1511");
      const characters = ids.map((id) =>
        id === "1511"
          ? ahaKit
          : defineCharacter(id, (k) => {
              k.ability({ id: "basic", kind: "basic", hits: [] });
              k.ability({
                id: "elationSkill",
                kind: "elationSkill",
                hits: [{ shape: "single", main: 1 }],
                after: (ctx) => ctx.queueAction(ctx.self, "reaction"),
              });
              k.ability({
                id: "reaction",
                kind: "followUp",
                hits: [{ shape: "single", main: 0.2 }],
              });
              if (id === "1501")
                k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
                  ctx.addTeamResource("punchline", 40);
                  ctx.ahaExtraTurn(20);
                });
              k.policy({ turn: () => "basic", ultimate: () => false });
            })
      );
      const input: TeamInput = {
        members: ids.map((id) => member(id)),
        scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 2 },
      };
      const result = simulateTeam(input, data, registry(characters));
      const tally = result.log.hits.filter((hit) => hit.damageTally);
      expect(tally.length).toBeGreaterThanOrEqual(2);
      for (const hit of tally) {
        const records = result.log.hits.slice(
          hit.damageTally!.start,
          hit.damageTally!.end
        );
        const elationActors = records
          .filter((record) => record.abilityId === "elationSkill")
          .map(
            (record) => result.team.units().get(record.attackerId)!.definitionId
          );
        expect(elationActors).toEqual([
          ...ids.filter((id) => id !== "1511"),
          "1511",
        ]);
        expect(
          records.filter((record) => record.abilityId === "reaction")
        ).toHaveLength(3);
      }
      expect(result.log.warnings).toEqual([]);
    }
  );

  it.each([
    ["8009", 0],
    ["8009", 2],
    ["8010", 0],
    ["8010", 2],
  ] as const)(
    "%s at E%s applies all-ally CD and replaces the triggered Aeon's tally with its preceding boosted skill",
    (trailblazer, eidolon) => {
      const { team } = setup(["1511", trailblazer, "1501"], eidolon);
      activate(team);
      const tb = team.members[1]!.unit;
      const source = team.members[2]!.unit;
      team.battle.api(source, 1, source).grantCertifiedBanger(source, 123);
      tb.energy = tb.maxEnergy;
      team.battle.checkUltimates();
      const hits = team.battle.hits.filter(
        (hit) => hit.abilityId === "ascendedUltimateElationSkill"
      );
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((hit) => hit.punchline === 123)).toBe(true);
      const builder = new CharacterKitBuilder(
        data.characters.get(trailblazer)!,
        { eidolon: 0, traces: {} }
      );
      expect(hits[0]!.multiplier).toBeCloseTo(
        builder.param("20", 2) * (eidolon === 2 ? 4 : 3)
      );
      const tally = team.battle.hits.filter((hit) => hit.damageTally);
      expect(tally).toHaveLength(3);
      for (const release of tally) {
        expect(release.attackerId).toBe(team.members[0]!.unit.id);
        const window = team.battle.hits.slice(
          release.damageTally!.start,
          release.damageTally!.end
        );
        expect(window.every((hit) => hit.attackerId === tb.id)).toBe(true);
        expect(
          window.some((hit) => hit.abilityId === "ascendedUltimateElationSkill")
        ).toBe(true);
      }
      for (const ally of team.battle.allies)
        expect(
          [...ally.statuses.values()].some(
            (state) =>
              state.def.id ===
              `starward-ascended-crit-dmg-${eidolon === 2 ? 2 : 1}`
          )
        ).toBe(true);
    }
  );

  it("keeps the normal simulator, team objective and member objective consistent after panel changes", () => {
    const input: TeamInput = {
      members: [member("1511", 4), member("1501")],
      scenario: { ...SCENARIO_PRESETS.bossWithAdds, cycles: 3 },
    };
    const kits = registry();
    const battle = { punchlinePerElationCharacter: 20 };
    const objective = new TeamObjective(input, 1, data, kits, { battle });
    const memberObjective = new TeamObjective(input, 1, data, kits, {
      battle,
      target: 0,
    });
    const loadouts: RelicLoadout[] = [
      { stats: {}, sets: {} },
      { stats: { AttackAddedRatio: 0.8, CriticalDamageBase: 0.4 }, sets: {} },
    ];
    for (const loadout of loadouts) {
      const changed = {
        ...input,
        members: input.members.map((entry, index) =>
          index === 1 ? { ...entry, relics: loadout } : entry
        ),
      };
      const result = simulateTeam(changed, data, kits, { battle });
      expect(objective.evaluate(loadout)).toBeCloseTo(result.report.total);
      expect(memberObjective.evaluate(loadout)).toBeCloseTo(
        result.report.members.find((entry) => entry.slot === 0)!.damage
      );
    }
    expect(objective.simulations).toBe(1);
  });
});
