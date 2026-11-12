import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CombatUnit } from "@/domain/combat/battle/units";
import sparxie from "@/domain/combat/impl/characters/1501-sparxie";
import wolf from "@/domain/combat/impl/characters/1506-silver-wolf-lv999";
import aha from "@/domain/combat/impl/characters/1511-aeon-aha";
import trailblazer from "@/domain/combat/impl/characters/8009-trailblazer-elation";
import {
  type CharacterKitDefinition,
  defineCharacter,
} from "@/domain/combat/kit/character";
import { createKitRegistry } from "@/domain/combat/kit/registry";
import type { CombatReferenceData } from "@/domain/combat/model/data";
import {
  type AssembledTeam,
  assembleTeam,
} from "@/domain/combat/team/assemble";
import { type MemberInput, SCENARIO_PRESETS } from "@/domain/combat/team/input";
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
function setup(
  members: MemberInput[],
  characters: CharacterKitDefinition[] = [aha, trailblazer, sparxie, wolf]
) {
  return assembleTeam(
    {
      members,
      scenario: {
        ...SCENARIO_PRESETS.bossWithAdds,
        cycles: 4,
        toughness: 10000,
      },
    },
    data,
    createKitRegistry({ characters, lightCones: [], relicSets: [] })
  );
}
function ultimate(team: AssembledTeam, slot: number) {
  const unit = team.members[slot]!.unit;
  if (unit.definitionId === "1511")
    team.battle.api(unit, 1, unit).setCounter(unit, "aeon-aha-wishpower", 8);
  else unit.energy = unit.maxEnergy;
  team.battle.checkUltimates();
}
function cast(team: AssembledTeam, slot: number, abilityId: string) {
  const unit = team.members[slot]!.unit;
  const ability = unit.behaviour?.abilities.get(abilityId);
  if (!ability) throw new Error(`Missing ability ${abilityId}`);
  team.battle.execute(unit, ability, team.battle.mainTarget, "queued", 1);
}
/** Advance the actual production turn method without replaying battleStart. */
function normalTurn(team: AssembledTeam, slot: number) {
  const battle = team.battle as unknown as {
    takeTurn(unit: CombatUnit, mode: "turn"): void;
  };
  battle.takeTurn(team.members[slot]!.unit, "turn");
}
function status(unit: CombatUnit, id: string) {
  return [...unit.statuses.values()].find((entry) => entry.def.id === id);
}
function baseBuff(unit: CombatUnit) {
  return status(unit, "starward-crit-dmg");
}
function rider(unit: CombatUnit, row: 1 | 2) {
  return status(unit, `starward-ascended-crit-dmg-${row}`);
}
function removeFaces(team: AssembledTeam, slot = 0) {
  const unit = team.members[slot]!.unit;
  const state = status(unit, "aeon-aha-faces-of-elation");
  if (!state) throw new Error("Missing Faces state");
  team.battle.api(unit, 1, unit).removeStatus(unit, state.def);
}

describe("fixed Punchline is the receiver's base input", () => {
  it.each([false, true])(
    "retains E4 Aeon Aha's allied 79 addition on a real TB Ultimate with Faces %s",
    (faces) => {
      const team = setup([member("1511", 4), member("8009"), member("1501")]);
      if (faces) ultimate(team, 0);
      const ally = team.members[2]!.unit;
      team.battle.api(ally, 1, ally).grantCertifiedBanger(ally, 79);
      const start = team.battle.hits.length;
      ultimate(team, 1);
      const hits = team.battle.hits
        .slice(start)
        .filter(
          (hit) =>
            hit.attackerId === "ally:0" && hit.abilityId === "elationSkill"
        );
      expect(hits).toHaveLength(3);
      expect(hits.map((hit) => hit.punchline)).toEqual([99, 99, 99]);
      expect(
        team.battle.api(team.members[0]!.unit, 1, null).elationPunchline
      ).toBeNull();
    }
  );

  it("retains Silver Wolf E4's sixfold calculation after entering Godmode through checkUltimates", () => {
    const team = setup([member("1506", 4), member("8009")]);
    const receiver = team.members[0]!.unit;
    const api = team.battle.api(receiver, 1, receiver);
    api.setCounter(receiver, "hidden-mmr", 60);
    team.battle.checkUltimates();
    expect(status(receiver, "godmode-player")).toBeDefined();
    // Deliberately use a different ordinary pool, so reading that pool and
    // merely reversing final record precedence cannot pass this regression.
    api.addTeamResource("punchline", 7);
    const start = team.battle.hits.length;
    ultimate(team, 1);
    const hits = team.battle.hits
      .slice(start)
      .filter(
        (hit) =>
          hit.attackerId === receiver.id && hit.abilityId === "elationSkill"
      );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.punchline === 120)).toBe(true);
    expect(api.elationPunchline).toBeNull();
  });

  it("keeps an unadjusted receiver's forced base at 20", () => {
    const team = setup([member("1501"), member("8009")]);
    const receiver = team.members[0]!.unit;
    team.battle.api(receiver, 1, receiver).addTeamResource("punchline", 73);
    ultimate(team, 1);
    const hits = team.battle.hits.filter(
      (hit) =>
        hit.attackerId === receiver.id && hit.abilityId === "elationSkill"
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.punchline === 20)).toBe(true);
  });

  it("keeps ordinary unforced Aha and Silver Wolf bases unchanged", () => {
    const team = setup([member("1511", 4), member("1501")]);
    const owner = team.members[0]!.unit;
    const ally = team.members[1]!.unit;
    team.battle.api(owner, 1, owner).grantCertifiedBanger(owner, 37);
    team.battle.api(ally, 1, ally).grantCertifiedBanger(ally, 79);
    cast(team, 0, "elationSkill");
    expect(
      team.battle.hits
        .filter((hit) => hit.abilityId === "elationSkill")
        .map((hit) => hit.punchline)
    ).toEqual([116, 116, 116]);
    const wolfTeam = setup([member("1506", 4)]);
    const receiver = wolfTeam.members[0]!.unit;
    const api = wolfTeam.battle.api(receiver, 1, receiver);
    api.setCounter(receiver, "hidden-mmr", 60);
    wolfTeam.battle.checkUltimates();
    api.addTeamResource("punchline", 7);
    const start = wolfTeam.battle.hits.length;
    cast(wolfTeam, 0, "elationSkill");
    const hits = wolfTeam.battle.hits
      .slice(start)
      .filter((hit) => hit.abilityId === "elationSkill");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.punchline === 42)).toBe(true);
  });
});

describe("Trailblazer's ascension rider shares the original Ultimate lifetime", () => {
  it.each(["8009", "8010"])(
    "%s preserves a one-turn grant through Faces off/on and both row changes",
    (variant) => {
      const team = setup([member("1511", 2), member(variant)]);
      const holder = team.members[0]!.unit;
      ultimate(team, 1);
      expect(baseBuff(holder)?.remaining).toBe(3);
      expect(rider(holder, 1)).toBeUndefined();
      expect(rider(holder, 2)).toBeUndefined();
      normalTurn(team, 0);
      normalTurn(team, 0);
      expect(baseBuff(holder)?.remaining).toBe(1);
      ultimate(team, 0);
      expect(rider(holder, 2)?.remaining).toBe(1);
      const api = team.battle.api(holder, 1, holder);
      api.setElationAscension(1);
      expect(rider(holder, 1)?.remaining).toBe(1);
      expect(rider(holder, 2)).toBeUndefined();
      api.setElationAscension(2);
      expect(rider(holder, 2)?.remaining).toBe(1);
      removeFaces(team);
      expect(baseBuff(holder)?.remaining).toBe(1);
      expect(rider(holder, 2)).toBeUndefined();
      ultimate(team, 0);
      expect(rider(holder, 2)?.remaining).toBe(1);
      normalTurn(team, 0);
      expect(baseBuff(holder)).toBeUndefined();
      expect(rider(holder, 1)).toBeUndefined();
      expect(rider(holder, 2)).toBeUndefined();
      expect(team.battle.elationAscension).toBe(2);
    }
  );

  it.each(["8009", "8010"])(
    "%s copies the base grant's countdown skip flag when Faces activates during its holder's turn",
    (variant) => {
      let team: AssembledTeam;
      let turns = 0;
      let observed: {
        base: number | null | undefined;
        rider: number | null | undefined;
        skip: boolean | undefined;
      } | null = null;
      const observedAha = defineCharacter("1511", (k) => {
        aha.build(k);
        k.policy({ turn: () => "basic" });
        k.on("actionEnd", "talent", { abilityKinds: ["basic"] }, () => {
          turns++;
          if (turns !== 3) return;
          ultimate(team, 0);
          const holder = team.members[0]!.unit;
          observed = {
            base: baseBuff(holder)?.remaining,
            rider: rider(holder, 2)?.remaining,
            skip: rider(holder, 2)?.skipNextTurnEnd,
          };
        });
      });
      team = setup(
        [member("1511", 2), member(variant)],
        [observedAha, trailblazer]
      );
      ultimate(team, 1);
      for (let turn = 0; turn < 3; turn++) normalTurn(team, 0);
      expect(observed).toEqual({ base: 1, rider: 1, skip: false });
      const holder = team.members[0]!.unit;
      expect(baseBuff(holder)).toBeUndefined();
      expect(rider(holder, 2)).toBeUndefined();
    }
  );

  it.each(["8009", "8010"])(
    "%s refreshes both effects only on a genuine new Ultimate and removes the rider with the base",
    (variant) => {
      const team = setup([member("1511", 2), member(variant)]);
      const holder = team.members[0]!.unit;
      ultimate(team, 0);
      ultimate(team, 1);
      expect(baseBuff(holder)?.remaining).toBe(3);
      expect(rider(holder, 2)?.remaining).toBe(3);
      normalTurn(team, 0);
      expect(baseBuff(holder)?.remaining).toBe(2);
      expect(rider(holder, 2)?.remaining).toBe(2);
      ultimate(team, 1);
      expect(baseBuff(holder)?.remaining).toBe(3);
      expect(rider(holder, 2)?.remaining).toBe(3);
      const base = baseBuff(holder)!;
      team.battle
        .api(team.members[1]!.unit, 1, null)
        .removeStatus(holder, base.def);
      expect(baseBuff(holder)).toBeUndefined();
      expect(rider(holder, 2)).toBeUndefined();
    }
  );
});
