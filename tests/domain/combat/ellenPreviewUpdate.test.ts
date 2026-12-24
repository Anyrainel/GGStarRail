import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DamageModel, unitPanels } from "@/domain/combat/evaluate/damage";
import march from "@/domain/combat/impl/characters/1001-march-7th";
import ellen from "@/domain/combat/impl/characters/1514-ellen";
import astra from "@/domain/combat/impl/characters/1515-astra-yao";
import { defineCharacter } from "@/domain/combat/kit/character";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import type { CombatReferenceData } from "@/domain/combat/model/data";
import { readStat } from "@/domain/combat/model/stats";
import { simulateTeam } from "@/domain/combat/simulate";
import {
  type AssembledTeam,
  assembleTeam,
} from "@/domain/combat/team/assemble";
import { type MemberInput, SCENARIO_PRESETS } from "@/domain/combat/team/input";
import { bonusAbilityTraceId } from "@/domain/game-account/traces";
import { setBetaEnabled } from "@/providers/reference/betaState";
import { loadCombatReferenceData } from "@/services/combat/referenceData";

let data: CombatReferenceData;
beforeAll(async () => {
  setBetaEnabled(true);
  data = await loadCombatReferenceData();
});
afterAll(() => setBetaEnabled(false));

function member(characterId: string, eidolon = 0): MemberInput {
  return {
    characterId,
    eidolon,
    level: 80,
    traces: {},
    lightCone: null,
    relics: { stats: {}, sets: {} },
  };
}
function assemble(eidolon: number, withAstra = false, reference = data) {
  return assembleTeam(
    {
      members: [
        member(ellen.id, eidolon),
        ...(withAstra ? [member(astra.id)] : []),
      ],
      scenario: { ...SCENARIO_PRESETS.bossWithAdds, toughness: 10000 },
    },
    reference,
    createKitRegistry({
      characters: [ellen, astra],
      lightCones: [],
      relicSets: [],
    })
  );
}
function cast(team: AssembledTeam, abilityId: string, slot = 0) {
  const unit = team.members[slot]!.unit;
  const ability = unit.behaviour!.abilities.get(abilityId)!;
  team.battle.execute(unit, ability, team.battle.mainTarget, "queued", 1);
}
function model(team: AssembledTeam) {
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

describe("Astra's 4.7.55 preview", () => {
  function assembleAstra(eidolon: number, reference = data) {
    return assembleTeam(
      {
        members: [member(astra.id, eidolon), member(march.id)],
        scenario: { ...SCENARIO_PRESETS.singleBoss, toughness: 10000 },
      },
      reference,
      createKitRegistry({
        characters: [astra, march],
        lightCones: [],
        relicSets: [],
      })
    );
  }

  it.each([0, 1])(
    "applies Zone True DMG only with E1 unlocked (E%s)",
    (eidolon) => {
      const team = assembleAstra(eidolon);
      cast(team, "enhancedBasic");
      cast(team, "ultimate");
      cast(team, "basic");
      const damage = model(team);
      const panels = unitPanels(team.units());
      const amount = (id: string) =>
        damage.groups
          .filter((group) => group.sample.abilityId === id)
          .reduce((sum, group) => sum + damage.evaluateGroup(group, panels), 0);
      expect(amount("basic")).toBeGreaterThan(0);
      expect(amount("zoneAdditional")).toBeGreaterThan(0);
      expect(amount("e1TrueDamage")).toBeCloseTo(
        eidolon === 1 ? amount("basic") * 0.24 : 0,
        6
      );
    }
  );

  it.each([1, 0.5])(
    "counts a mixed attack with Basic ATK DMG once for E1 at weight %s",
    (weight) => {
      const team = assembleAstra(1);
      cast(team, "ultimate");
      const attacker = team.members[1]!.unit;
      team.battle.execute(
        attacker,
        {
          id: "mixed",
          kind: "followUp",
          hits: [
            { shape: "single", main: 1 },
            { shape: "single", main: 2, tags: ["basic"] },
            { shape: "single", main: 3, tags: ["basic"] },
          ],
        },
        team.battle.mainTarget,
        "queued",
        weight
      );
      cast(team, "ultimate");
      const damage = model(team);
      const panels = unitPanels(team.units());
      const total = damage.groups
        .filter((group) => group.sample.abilityId === "mixed")
        .reduce((sum, group) => sum + damage.evaluateGroup(group, panels), 0);
      const rider = damage.groups.filter(
        (group) => group.sample.abilityId === "e1TrueDamage"
      );
      expect(rider).toHaveLength(1);
      expect(total).toBeGreaterThan(0);
      expect(damage.evaluateGroup(rider[0]!, panels)).toBeCloseTo(
        total * 0.24,
        6
      );
      expect(
        team.battle.hits.some((hit) => hit.abilityId === "zoneAdditional")
      ).toBe(false);
    }
  );

  it.each(["zeroLinkCadenza", "zeroLinkMinuet"])(
    "recovers one SP on %s",
    (id) => {
      const team = assembleAstra(0);
      const before = team.battle.skillPoints;
      cast(team, id);
      expect(team.battle.skillPoints - before).toBe(1);
    }
  );

  it.each([0, 2])(
    "keeps Syncopation's DMG Boost on Basic ATK at E%s",
    (eidolon) => {
      const team = assembleAstra(eidolon);
      cast(team, "enhancedBasic");
      cast(team, "ultimate");
      const damage = model(team);
      const panels = unitPanels(team.units());
      const basic = damage.groups.find(
        (group) => group.sample.abilityId === "enhancedBasic"
      )!;
      const ultimate = damage.groups.find(
        (group) => group.sample.abilityId === "ultimate"
      )!;
      const basicStats = damage.groupStats(basic, panels);
      const ultimateStats = damage.groupStats(ultimate, panels);
      expect(
        readStat(basicStats, "dmgBoost") - readStat(ultimateStats, "dmgBoost")
      ).toBeCloseTo(0.1);
      expect(
        readStat(ultimateStats, "critDmg") - readStat(basicStats, "critDmg")
      ).toBeCloseTo(eidolon >= 2 ? 0.04 : 0);
      expect(ultimate.incoming.vulnerability).toBeCloseTo(0.32);
    }
  );

  it("caps E2 CRIT DMG from its own source parameter and removes it with Syncopation", () => {
    const source = data.characters.get(astra.id)!;
    const characters = new Map(data.characters);
    characters.set(astra.id, {
      ...source,
      ranks: source.ranks.map((rank) =>
        rank.rank === 2 ? { ...rank, parameters: [0.12, 0.04, 0.1] } : rank
      ),
    });
    const team = assembleAstra(2, { ...data, characters });
    const owner = team.members[0]!.unit;
    const recipient = team.members[1]!.unit;
    const initialCrit = owner.currentStat("critDmg");
    const recipientCrit = recipient.currentStat("critDmg");
    for (let action = 0; action < 10; action++) cast(team, "enhancedBasic");
    expect(owner.currentStat("critDmg") - initialCrit).toBeCloseTo(0.1);
    expect(recipient.currentStat("critDmg") - recipientCrit).toBeCloseTo(0.1);
    const syncopation = [...owner.statuses.values()].find(
      (status) => status.def.id === "astra-yao-syncopation"
    )!;
    team.battle.api(owner, 1, owner).removeStatus(owner, syncopation.def);
    expect(owner.currentStat("critDmg")).toBeCloseTo(initialCrit);
    expect(recipient.currentStat("critDmg")).toBeCloseTo(recipientCrit);
  });
});

describe("Ellen's 4.7.54 preview", () => {
  it.each([1, 0.5])(
    "queues a distinct E2 Sharkboo attack for every consecutive dive at weight %s",
    (weight) => {
      const team = assemble(2);
      const owner = team.members[0]!.unit;
      const api = team.battle.api(owner, 1, owner);
      const summon = api.summon(owner, "sharkboo");
      const initialGauge = summon.actionGauge;
      api.setCounter(owner, "ellen-sharks-gotta-bite", 6);
      api.setEnergy(owner, owner.maxEnergy);
      for (const ability of [
        "iceSeaDive",
        "zeroLinkDiveStart",
        "zeroLinkDiveEnd",
      ]) {
        api.queueAction(owner, ability, { weight });
      }
      team.battle.checkUltimates();
      const attacks = team.battle.actions.filter(
        (action) => action.unitId === summon.id && action.abilityId === "attack"
      );
      expect(attacks).toHaveLength(3);
      expect(attacks.every((action) => action.mode === "queued")).toBe(true);
      expect(
        team.battle.hits
          .filter((hit) => hit.attackerId === summon.id)
          .reduce((sum, hit) => sum + hit.weight, 0)
      ).toBeCloseTo(3 * weight);
      expect(summon.actionGauge).toBe(initialGauge);
      expect(owner.counter("ellen-sharks-gotta-bite")).toBeCloseTo(6 * weight);
      expect(owner.energy).toBeCloseTo(5 + 75 * weight);
      cast(team, "iceSeaDive");
      const damage = model(team);
      const lastDive = damage.groups
        .filter((group) => group.sample.abilityId === "iceSeaDive")
        .at(-1)!;
      expect(
        readStat(
          damage.groupStats(lastDive, unitPanels(team.units())),
          "critDmg"
        ) - readStat(owner.panel, "critDmg")
      ).toBeCloseTo(0.4);
    }
  );

  it.each(["iceSeaDive", "zeroLinkDiveStart", "zeroLinkDiveEnd"])(
    "uses fixed E1 RES PEN and E4 DEF ignore throughout %s",
    (abilityId) => {
      const team = assemble(4);
      const owner = team.members[0]!.unit;
      team.battle
        .api(owner, 1, owner)
        .setCounter(owner, "ellen-sharks-gotta-bite", 6);
      cast(team, abilityId);
      const damage = model(team);
      const groups = damage.groups.filter(
        (group) => group.sample.abilityId === abilityId
      );
      expect(groups.length).toBeGreaterThan(1);
      for (const group of groups) {
        const stats = damage.groupStats(group, unitPanels(team.units()));
        expect(readStat(stats, "resPen")).toBeCloseTo(0.2);
        expect(readStat(stats, "defIgnore")).toBeCloseTo(0.24);
      }
      expect(owner.counter("ellen-sharks-gotta-bite")).toBe(
        abilityId === "iceSeaDive" ? 0 : 6
      );
      cast(team, "basic");
      const after = model(team);
      const basic = after.groups.find(
        (group) => group.sample.abilityId === "basic"
      )!;
      expect(
        readStat(after.groupStats(basic, unitPanels(team.units())), "resPen")
      ).toBe(0);
      expect(
        readStat(after.groupStats(basic, unitPanels(team.units())), "defIgnore")
      ).toBe(0);
    }
  );

  it("grants E1 Bite at turn start rather than refunding a six-Bite dive", () => {
    const team = assemble(1);
    const owner = team.members[0]!.unit;
    team.battle.emit({ type: "turnStart", unit: owner, weight: 1 }, null);
    expect(owner.counter("ellen-sharks-gotta-bite")).toBe(4);
    team.battle
      .api(owner, 1, owner)
      .setCounter(owner, "ellen-sharks-gotta-bite", 6);
    cast(team, "iceSeaDive");
    expect(owner.counter("ellen-sharks-gotta-bite")).toBe(0);
  });

  it("uses the new E2 Bite parameter without restoring removed bonus Energy", () => {
    const team = assemble(2);
    const owner = team.members[0]!.unit;
    const api = team.battle.api(owner, 1, owner);
    const summon = api.summon(owner, "sharkboo");
    const attack = team.battle.summons.find((unit) => unit.id === summon.id)!;
    api.setEnergy(owner, 0);
    team.battle.execute(
      attack,
      attack.behaviour!.abilities.get("attack")!,
      team.battle.mainTarget,
      "queued",
      1
    );
    expect(owner.counter("ellen-sharks-gotta-bite")).toBe(2);
    expect(owner.energy).toBe(5);
    cast(team, "zeroLinkDiveStart");
    const damage = model(team);
    const dive = damage.groups.find(
      (group) => group.sample.abilityId === "zeroLinkDiveStart"
    )!;
    expect(
      readStat(damage.groupStats(dive, unitPanels(team.units())), "critDmg") -
        readStat(owner.panel, "critDmg")
    ).toBeCloseTo(0.4);
  });

  it.each([0, 6])(
    "keeps three documented free-dive bounces without obsolete E6 bounces at E%s",
    (eidolon) => {
      const team = assemble(eidolon);
      cast(team, "zeroLinkDiveStart");
      const bounces = team.battle.hits.filter(
        (hit) => hit.abilityId === "zeroLinkDiveStart" && hit.role === "each"
      );
      expect(bounces.length).toBeGreaterThan(0);
      const total = bounces.reduce(
        (sum, hit) => sum + hit.multiplier * hit.weight,
        0
      );
      expect(total).toBeCloseTo(eidolon === 6 ? 6.6 : 6);
    }
  );

  it("holds two Revelry stacks and spends one per extra-turn trigger", () => {
    const team = assemble(6);
    const owner = team.members[0]!.unit;
    cast(team, "ultimate");
    cast(team, "ultimate");
    cast(team, "ultimate");
    expect(owner.counter("ellen-revelry-instant")).toBe(2);
    team.battle.emit({ type: "turnEnd", unit: owner, weight: 1 }, null);
    expect(owner.counter("ellen-revelry-instant")).toBe(1);
    expect(owner.counter("ellen-sharks-gotta-bite")).toBe(6);
  });

  it("does not queue Zero Link attacks for an absent partner", () => {
    const team = assemble(0, true);
    const owner = team.members[0]!.unit;
    team.battle.api(owner, 1, owner).setDeparted(team.members[1]!.unit, true);
    cast(team, "ultimate");
    const log = team.battle.run();
    expect(
      log.actions.filter((action) => action.abilityId.startsWith("zeroLink"))
    ).toHaveLength(0);
  });
  it.each([1, 0.5, 0.25, 0])(
    "caps each excess-Bite occurrence before weighting by %s and respects the turn cap",
    (weight) => {
      const team = assemble(1);
      const owner = team.members[0]!.unit;
      const api = team.battle.api(owner, 1, owner);
      api.setCounter(owner, "ellen-sharks-gotta-bite", 6);
      const initial = owner.actionGauge;
      team.battle.emit({ type: "turnStart", unit: owner, weight }, null);
      expect(owner.counter("ellen-a4-advances")).toBe(2 * weight);
      expect(initial - owner.actionGauge).toBeCloseTo(2000 * weight);
      for (let occurrence = 0; occurrence < 5; occurrence++) {
        team.battle.emit({ type: "turnStart", unit: owner, weight }, null);
      }
      const turnLimit = weight > 0 ? 2 : 0;
      expect(owner.counter("ellen-a4-advances")).toBe(turnLimit);
      expect(initial - owner.actionGauge).toBeCloseTo(1000 * turnLimit);
      team.battle.emit({ type: "turnEnd", unit: owner, weight: 1 }, null);
      team.battle.emit({ type: "turnStart", unit: owner, weight }, null);
      expect(owner.counter("ellen-a4-advances")).toBe(2 * weight);
      expect(initial - owner.actionGauge).toBeCloseTo(
        1000 * turnLimit + 2000 * weight
      );
    }
  );

  it.each([3, 5, 6])(
    "evaluates overflow before weighting the four-Bite grant from %s Bite",
    (bite) => {
      const team = assemble(1);
      const owner = team.members[0]!.unit;
      const api = team.battle.api(owner, 1, owner);
      api.setCounter(owner, "ellen-sharks-gotta-bite", bite);
      const initial = owner.actionGauge;
      team.battle.emit({ type: "turnStart", unit: owner, weight: 0.5 }, null);
      const expectedTriggers = Math.min(bite + 4 - 6, 2) * 0.5;
      expect(owner.counter("ellen-sharks-gotta-bite")).toBe(
        Math.min(6, bite + 2)
      );
      expect(owner.counter("ellen-a4-advances")).toBe(expectedTriggers);
      expect(initial - owner.actionGauge).toBeCloseTo(expectedTriggers * 1000);
    }
  );

  it("adds Zero Link's explicit Bite separately from the Talent without recovering SP", () => {
    const team = assemble(0);
    const before = team.battle.skillPoints;
    cast(team, "zeroLinkBasic");
    expect(team.members[0]!.unit.counter("ellen-sharks-gotta-bite")).toBe(2);
    expect(team.battle.skillPoints).toBe(before);
  });

  it("reads Sharkboo's A6 grant from the source Trace", () => {
    const source = data.characters.get(ellen.id)!;
    const traceId = bonusAbilityTraceId(ellen.id, 3);
    const characters = new Map(data.characters);
    characters.set(ellen.id, {
      ...source,
      traces: source.traces.map((trace) =>
        trace.id === traceId
          ? {
              ...trace,
              levels: trace.levels.map((level) => ({
                ...level,
                parameters: [2],
              })),
            }
          : trace
      ),
    });
    const team = assemble(0, false, { ...data, characters });
    const owner = team.members[0]!.unit;
    const api = team.battle.api(owner, 1, owner);
    const summon = api.summon(owner, "sharkboo");
    const attack = team.battle.summons.find((unit) => unit.id === summon.id)!;
    team.battle.execute(
      attack,
      attack.behaviour!.abilities.get("attack")!,
      team.battle.mainTarget,
      "queued",
      1
    );
    expect(owner.counter("ellen-sharks-gotta-bite")).toBe(2);
  });

  it("expires Astra's Syncopation and linked team bonuses before her fourth action", () => {
    const stacks: number[] = [];
    const linked: boolean[] = [];
    const quietAstra = defineCharacter(astra.id, (k) => {
      astra.build(k);
      k.on(
        "actionEnd",
        "talent",
        { subject: "self", abilityKinds: ["basic"] },
        (ctx) => ctx.addCounter(ctx.self, "test-attacked", 1)
      );
      k.on("actionStart", "talent", { subject: "self" }, (ctx) => {
        stacks.push(
          ctx.self.stacks(
            { id: "astra-yao-syncopation", origin: "talent" },
            ctx.self
          )
        );
        linked.push(
          ctx.self.has(
            { id: "astra-yao-nevernight-tour", origin: "a6" },
            ctx.self
          )
        );
      });
      k.policy({
        turn: (view) =>
          view.self.counter("test-attacked") === 0 ? "basic" : "skill",
        ultimate: () => false,
      });
    });
    simulateTeam(
      {
        members: [member(astra.id)],
        scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 5 },
      },
      data,
      createKitRegistry({
        characters: [quietAstra],
        lightCones: [],
        relicSets: [],
      })
    );
    expect(stacks.slice(0, 4)).toEqual([2, 2, 2, 0]);
    expect(linked.slice(0, 4)).toEqual([true, true, true, false]);
  });
});
