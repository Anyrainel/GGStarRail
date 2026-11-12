import { describe, expect, it } from "vitest";
import { unitPanels } from "@/domain/combat/evaluate/damage";
import { defineCharacter } from "@/domain/combat/kit/character";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import { scaledStat } from "@/domain/combat/model/data";
import { finalStat, readStat } from "@/domain/combat/model/stats";
import { simulateTeam } from "@/domain/combat/simulate";
import { SCENARIO_PRESETS } from "@/domain/combat/team/input";
import { loadCombatReferenceData } from "@/services/combat/referenceData";

describe("Light Cone base SPD", () => {
  it.each([1, 5])(
    "scales S%s base SPD through percentages, timing and conversions",
    async (superimposition) => {
      const data = await loadCombatReferenceData();
      const character = data.characters.get("1502");
      const cone = data.lightCones.get("23065");
      if (!character || !cone) throw new Error("Missing current Elation data");
      const bonus = cone.effect.superimpositions[
        superimposition - 1
      ]?.properties?.find(
        (property) => property.property_id === "BaseSpeed"
      )?.value;
      if (bonus === undefined)
        throw new Error("Missing source BaseSpeed property");
      const kit = defineCharacter("1502", (k) => {
        k.stat("talent", {
          stat: "critDmg",
          scaling: { source: "holder", stat: "spd", ratio: 0.01 },
        });
        const faster = k.status({
          id: "test-spd",
          origin: "skill",
          duration: { turns: 1 },
          modifiers: [{ stat: "spdPct", value: 0.15 }],
        });
        k.ability({
          id: "basic",
          kind: "basic",
          before: (ctx) => ctx.applyStatus(ctx.self, faster),
          hits: [{ shape: "single", main: 1, stat: "spd" }],
        });
        k.policy({ turn: () => "basic", ultimate: () => false });
      });
      const result = simulateTeam(
        {
          members: [
            {
              characterId: "1502",
              level: 80,
              eidolon: 0,
              traces: {},
              lightCone: { id: "23065", level: 80, superimposition },
              relics: {
                stats: { SpeedAddedRatio: 0.25, SpeedDelta: 7 },
                sets: {},
              },
            },
          ],
          scenario: { ...SCENARIO_PRESETS.singleBoss, cycles: 1 },
        },
        data,
        createKitRegistry({ characters: [kit], lightCones: [], relicSets: [] })
      );
      const unit = [...result.team.units().values()].find(
        (entry) => entry.definitionId === "1502"
      );
      if (!unit) throw new Error("Missing wearer");
      const expectedBase =
        scaledStat(character.stat_scaling, "speed", 80, 6) + bonus;
      expect(readStat(unit.panel, "spdBase")).toBeCloseTo(expectedBase, 8);
      const flat = readStat(unit.panel, "spdFlat");
      const percent = readStat(unit.panel, "spdPct");
      const initialSpeed = expectedBase * (1 + percent) + flat;
      expect(finalStat(unit.panel, "spd")).toBeCloseTo(initialSpeed, 8);
      const firstTurn = result.log.actions.find(
        (action) => action.unitId === unit.id && action.mode === "turn"
      );
      expect(firstTurn?.time).toBeCloseTo(10000 / initialSpeed, 8);
      const group = result.model.groups.find(
        (entry) => entry.sample.abilityId === "basic"
      );
      if (!group) throw new Error("Missing SPD-scaled hit");
      const stats = result.model.groupStats(
        group,
        unitPanels(result.team.units())
      );
      const liveSpeed = expectedBase * (1 + percent + 0.15) + flat;
      expect(readStat(stats, "critDmg")).toBeCloseTo(
        readStat(unit.panel, "critDmg") + liveSpeed * 0.01,
        8
      );
    }
  );
});
