import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unitPanels } from "@/domain/combat/evaluate/damage";
import ellen from "@/domain/combat/impl/characters/1514-ellen";
import astra from "@/domain/combat/impl/characters/1515-astra-yao";
import rain from "@/domain/combat/impl/lightCones/23066-no-shifts-on-rainy-days";
import shine from "@/domain/combat/impl/lightCones/23067-shine-bright-like-her";
import {
  type CharacterKitDefinition,
  defineCharacter,
} from "@/domain/combat/kit/character";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import type { CombatReferenceData } from "@/domain/combat/model/data";
import { readStat } from "@/domain/combat/model/stats";
import { simulateTeam } from "@/domain/combat/simulate";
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

function member(id: string, overrides: Partial<MemberInput> = {}): MemberInput {
  return {
    characterId: id,
    level: 80,
    eidolon: 0,
    traces: {},
    lightCone: null,
    relics: { stats: {}, sets: {} },
    ...overrides,
  };
}

function fullEnergy(kit: CharacterKitDefinition): CharacterKitDefinition {
  return defineCharacter(kit.id, (k) => {
    kit.build(k);
    k.startingEnergy(1);
  });
}

function attacker(id: string, startsFull = false): CharacterKitDefinition {
  return defineCharacter(id, (k) => {
    k.ability({
      id: "basic",
      kind: "basic",
      energy: 0,
      hits: [{ shape: "single", main: 1 }],
    });
    k.ability({
      id: "ultimate",
      kind: "ultimate",
      hits: [{ shape: "single", main: 1 }],
    });
    k.startingEnergy(startsFull ? 1 : 0);
    k.policy({ turn: () => "basic" });
  });
}

describe("Nanoka Zenless combat previews", () => {
  it.each([1, 5])(
    "applies signature Light Cone properties exactly once at S%s",
    (superimposition) => {
      const run = (equipped: boolean) =>
        simulateTeam(
          {
            members: [ellen, astra].map(({ id }) =>
              member(id, {
                lightCone: equipped
                  ? {
                      id: id === ellen.id ? rain.id : shine.id,
                      level: 80,
                      superimposition,
                    }
                  : null,
              })
            ),
            scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 },
          },
          data,
          createKitRegistry({
            characters: [ellen, astra],
            lightCones: [rain, shine],
            relicSets: [],
          })
        ).team.members;
      const base = run(false);
      const equipped = run(true);
      const delta = (
        slot: number,
        stat: "critDmg" | "energyRegen" | "atkPct"
      ) =>
        readStat(equipped[slot]!.unit.panel, stat) -
        readStat(base[slot]!.unit.panel, stat);
      expect(delta(0, "critDmg")).toBeCloseTo(
        superimposition === 1 ? 0.24 : 0.4,
        8
      );
      expect(delta(0, "energyRegen")).toBeCloseTo(
        superimposition === 1 ? 0.12 : 0.2,
        8
      );
      expect(delta(1, "atkPct")).toBeCloseTo(
        superimposition === 1 ? 0.36 : 0.72,
        8
      );
    }
  );
  it.each([0, 6])(
    "runs each Zero Link sequence once at E%s with only Astra recovering SP",
    (eidolon) => {
      const result = simulateTeam(
        {
          members: [
            member(ellen.id, { eidolon }),
            member(astra.id, { eidolon }),
          ],
          scenario: { ...SCENARIO_PRESETS.bossWithAdds, cycles: 3 },
        },
        data,
        createKitRegistry({
          characters: [fullEnergy(ellen), fullEnergy(astra)],
          lightCones: [],
          relicSets: [],
        })
      );
      expect(result.log.warnings).toEqual([]);
      expect(Number.isFinite(result.report.total)).toBe(true);
      const actions = result.log.actions;
      const count = (unitId: string, abilityId: string) =>
        actions.filter(
          (action) => action.unitId === unitId && action.abilityId === abilityId
        ).length;
      const ellenUlts = count("ally:0", "ultimate");
      const astraUlts = count("ally:1", "ultimate");
      expect(ellenUlts).toBeGreaterThan(0);
      expect(astraUlts).toBeGreaterThan(0);
      expect(count("ally:0", "zeroLinkDiveStart")).toBe(ellenUlts);
      expect(count("ally:1", "zeroLinkMinuet")).toBe(ellenUlts);
      expect(count("ally:1", "zeroLinkCadenza")).toBe(astraUlts);
      expect(count("ally:0", "zeroLinkBasic")).toBe(astraUlts);
      expect(count("ally:0", "zeroLinkDiveEnd")).toBe(astraUlts);
      for (const [index, action] of actions.entries()) {
        if (action.abilityId !== "ultimate") continue;
        const sequence =
          action.unitId === "ally:0"
            ? [
                "zeroLinkDiveStart",
                ...(eidolon >= 2 ? ["attack"] : []),
                "zeroLinkMinuet",
              ]
            : [
                "zeroLinkCadenza",
                "zeroLinkBasic",
                "zeroLinkDiveEnd",
                ...(eidolon >= 2 ? ["attack"] : []),
              ];
        expect(
          actions
            .slice(index + 1, index + 1 + sequence.length)
            .map((next) => next.abilityId)
        ).toEqual(sequence);
      }
      for (let index = 1; index < actions.length; index += 1) {
        const action = actions[index];
        if (action.abilityId.startsWith("zeroLink")) {
          expect(action.mode).toBe("queued");
          expect(action.skillPointsAfter).toBeCloseTo(
            Math.min(
              5,
              actions[index - 1].skillPointsAfter +
                (action.unitId === "ally:1" ? 1 : 0)
            ),
            8
          );
        }
      }
      expect(
        result.report.abilities.some(
          (ability) => ability.abilityId === "attack"
        )
      ).toBe(true);
      const dives = actions.filter(
        (action) =>
          action.unitId === "ally:0" &&
          ["iceSeaDive", "zeroLinkDiveStart", "zeroLinkDiveEnd"].includes(
            action.abilityId
          )
      );
      const triggeredSharkboo = actions.filter(
        (action) => action.abilityId === "attack" && action.mode === "queued"
      );
      expect(triggeredSharkboo).toHaveLength(eidolon >= 2 ? dives.length : 0);
      if (eidolon >= 2) {
        for (const [index, action] of actions.entries()) {
          if (!dives.includes(action)) continue;
          expect(actions[index + 1]?.abilityId).toBe("attack");
          expect(actions[index + 1]?.unitId).toContain("summon:sharkboo");
        }
      }
    }
  );

  it("applies Astra's source CRIT Rate without assuming missing property rows", () => {
    const run = (unlocked: boolean) =>
      simulateTeam(
        {
          members: [
            member(astra.id, {
              traces: { [bonusAbilityTraceId(astra.id, 1)]: unlocked ? 1 : 0 },
            }),
          ],
          scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 },
        },
        data,
        createKitRegistry({
          characters: [astra],
          lightCones: [],
          relicSets: [],
        })
      );
    const withTrace = run(true).team.units().get("ally:0");
    const withoutTrace = run(false).team.units().get("ally:0");
    if (!withTrace || !withoutTrace) throw new Error("Missing Astra unit");
    const source = data.characters
      .get(astra.id)
      ?.traces.find((trace) => trace.id === bonusAbilityTraceId(astra.id, 1))
      ?.levels[0]?.parameters[0];
    expect(source).toBe(0.5);
    expect(
      readStat(withTrace.panel, "critRate") -
        readStat(withoutTrace.panel, "critRate")
    ).toBeCloseTo(source ?? 0, 8);
  });

  it.each([1, 5])(
    "keeps Snack/Iced Drink overlap scoped to Basic and Ultimate at S%s",
    (superimposition) => {
      const result = simulateTeam(
        {
          members: [
            member(ellen.id, {
              lightCone: { id: rain.id, level: 80, superimposition },
            }),
          ],
          scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 6 },
        },
        data,
        createKitRegistry({
          characters: [attacker(ellen.id, true)],
          lightCones: [rain],
          relicSets: [],
        })
      );
      const parameters = data.lightCones.get(rain.id)?.effect.superimpositions[
        superimposition - 1
      ]?.parameters;
      if (!parameters) throw new Error("Missing Rainy Days parameters");
      const panels = unitPanels(result.team.units());
      const basics = result.model.groups
        .filter(
          (group) =>
            group.sample.abilityId === "basic" && group.sample.kind === "direct"
        )
        .sort((left, right) => left.sample.time - right.sample.time);
      const firstUltimate = result.model.groups.find(
        (group) =>
          group.sample.abilityId === "ultimate" &&
          group.sample.kind === "direct"
      );
      if (!firstUltimate || !basics[0] || !basics.at(-1))
        throw new Error("Missing test attacks");
      expect(
        readStat(result.model.groupStats(firstUltimate, panels), "defIgnore")
      ).toBeCloseTo(parameters[2], 8);
      expect(
        readStat(result.model.groupStats(basics[0], panels), "defIgnore")
      ).toBeCloseTo(parameters[2] + parameters[3], 8);
      expect(
        readStat(result.model.groupStats(basics.at(-1)!, panels), "defIgnore")
      ).toBe(0);
    }
  );

  it.each([
    ["1515", 1, true],
    ["1515", 0, true],
    ["1309", 1, true],
  ] as const)(
    "applies Shine Bright's Ultimate effects to every ally for %s in slot%s",
    (wearerId, wearerSlot, hasMelody) => {
      const recipient = member(ellen.id);
      const wearer = member(wearerId, {
        lightCone: { id: shine.id, level: 80, superimposition: 1 },
      });
      const members =
        wearerSlot === 0 ? [wearer, recipient] : [recipient, wearer];
      const result = simulateTeam(
        { members, scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 } },
        data,
        createKitRegistry({
          characters: [attacker(ellen.id), attacker(wearerId, true)],
          lightCones: [shine],
          relicSets: [],
        })
      );
      const recipientId = wearerSlot === 0 ? "ally:1" : "ally:0";
      const unit = result.team.units().get(recipientId);
      const group = result.model.groups.find(
        (entry) =>
          entry.sample.attackerId === recipientId &&
          entry.sample.abilityId === "basic"
      );
      if (!unit || !group) throw new Error("Missing recipient hit");
      const stats = result.model.groupStats(
        group,
        unitPanels(result.team.units())
      );
      expect(
        readStat(stats, "critDmg") - readStat(unit.panel, "critDmg")
      ).toBeCloseTo(hasMelody ? 0.4 : 0, 8);
    }
  );
});
