import type { BattleApi, UnitView } from "../../kit/api";
import { defineCharacter } from "../../kit/character";
import type { StatusDef } from "../../kit/model";

const ULTIMATES = "astra-yao-ultimates";
const E1_TALLY_START = "astra-yao-e1-tally-start";
const E1_BASIC_HIT = "astra-yao-e1-basic-hit";

/** Astra Yao — Harmony, Quantum. */
export default defineCharacter("1515", (k) => {
  const hasEllen = k.team.some((member) => member.characterId === "1514");
  const skillDuration = {
    turns: k.param("02", 2),
    countdown: "turnStart" as const,
    clock: "applier" as const,
  };
  const skillBuff = k.status({
    id: "astra-yao-rainbow-light",
    origin: "skill",
    duration: skillDuration,
    modifiers: [
      {
        stat: "atkFlat",
        value: k.param("02", 3),
        scaling: {
          source: "applier",
          stat: "atk",
          ratio: k.param("02", 1) + (k.e(2) ? k.rankParam(2, 1) : 0),
        },
      },
    ],
  });
  const zoneDuration = {
    turns: k.param("03", 2),
    countdown: "turnStart" as const,
    clock: "applier" as const,
  };
  const zone = k.status({
    id: "astra-yao-zone",
    origin: "ultimate",
    duration: zoneDuration,
  });
  const vulnerability = k.status({
    id: "astra-yao-zone-vulnerability",
    origin: "ultimate",
    duration: zoneDuration,
    debuff: true,
    modifiers: [{ stat: "vulnerability", value: k.param("03", 3) }],
  });
  const zoneResPen = k.status({
    id: "astra-yao-zone-res-pen",
    origin: "e6",
    duration: zoneDuration,
    modifiers: k.e(6) ? [{ stat: "resPen", value: k.rankParam(6, 1) }] : [],
  });
  const syncopation = k.status({
    id: "astra-yao-syncopation",
    origin: "talent",
    duration: { turns: k.param("04", 2), countdown: "turnStart" },
    maxStacks: k.param("04", 3),
  });
  const basicBoost = k.status({
    id: "astra-yao-syncopation-basic",
    origin: "talent",
    maxStacks: k.param("04", 3),
    modifiers: [
      {
        stat: "dmgBoost",
        value: k.param("04", 1),
        filter: { tags: ["basic"] },
      },
    ],
  });
  const syncopationCrit = k.e(2)
    ? k.status({
        id: "astra-yao-syncopation-crit",
        origin: "e2",
        maxStacks: k.rankParam(2, 3) / k.rankParam(2, 2),
        modifiers: [{ stat: "critDmg", value: k.rankParam(2, 2) }],
      })
    : null;
  const nevernight = k.status({
    id: "astra-yao-nevernight-tour",
    origin: "a6",
    modifiers: k.a(3) ? [{ stat: "dmgBoost", value: k.traceParam(3, 1) }] : [],
  });
  const setStacks = (
    ctx: BattleApi,
    ally: UnitView,
    status: StatusDef,
    stacks: number
  ) => {
    if (stacks <= 0) ctx.removeStatus(ally, status);
    else if (ally.has(status)) ctx.setStatusStacks(ally, status, stacks);
    else ctx.applyStatus(ally, status, { setStacks: stacks });
  };
  const syncBuffs = (ctx: BattleApi) => {
    const stacks = ctx.self.stacks(syncopation);
    for (const ally of ctx.allies) {
      setStacks(ctx, ally, basicBoost, stacks);
      if (syncopationCrit) setStacks(ctx, ally, syncopationCrit, stacks);
      setStacks(ctx, ally, nevernight, k.a(3) && stacks > 0 ? 1 : 0);
    }
  };
  const gainSyncopation = (ctx: BattleApi, count: number) => {
    ctx.applyStatus(ctx.self, syncopation, { stacks: count * ctx.weight });
    syncBuffs(ctx);
  };
  k.on(
    "actionStart",
    "talent",
    { subject: "ally", attack: true },
    (ctx, event) => {
      const basicBonus =
        k.a(3) && event.abilityKind === "basic" ? k.traceParam(3, 2) : 0;
      // Both descriptions name their counts directly: one per attack,
      // plus A6's parameterized amount for a Character's Basic ATK.
      gainSyncopation(ctx, 1 + basicBonus);
    }
  );
  k.on(
    "statusRemoved",
    "talent",
    {
      when: (event) =>
        event.status?.id === syncopation.id || event.status?.id === zone.id,
    },
    syncBuffs
  );
  k.on("summoned", "talent", { subject: "ally" }, (ctx, event) => {
    const skillTurns = ctx.self.remainingTurns(skillBuff);
    if (skillTurns)
      ctx.applyStatus(event.unit, skillBuff, { turns: skillTurns });
    const zoneTurns = ctx.self.remainingTurns(zone);
    if (k.e(6) && zoneTurns) {
      ctx.applyStatus(event.unit, zoneResPen, { turns: zoneTurns });
    }
    syncBuffs(ctx);
  });

  if (k.a(1)) {
    k.stat("a2", { stat: "critRate", value: k.traceParam(1, 1) });
    k.stat("a2", {
      stat: "critDmg",
      scaling: {
        source: "holder",
        stat: "atk",
        inputPhase: "afterConversions",
        threshold: k.traceParam(1, 2),
        step: k.traceParam(1, 3),
        ratio: k.traceParam(1, 4),
        cap: k.traceParam(1, 5),
      },
    });
  }
  k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
    if (k.e(6)) gainSyncopation(ctx, k.rankParam(6, 4));
  });

  k.ability({
    id: "basic",
    kind: "basic",
    hits: [
      { shape: "single", main: k.param("01", 1), toughness: { main: 10 } },
    ],
  });
  const cadenzaEnergy =
    30 + (k.a(2) ? (k.e(1) ? k.rankParam(1, 2) : k.traceParam(2, 1)) : 0);
  const cadenzaMultiplier =
    k.param("08", 1) * (k.e(4) ? 1 + k.rankParam(4, 2) : 1);
  // Both Cadenza variants and Minuet restore the default Basic ATK point.
  for (const id of ["enhancedBasic", "zeroLinkCadenza"]) {
    k.ability({
      id,
      kind: "basic",
      energy: cadenzaEnergy,
      hits: [
        { shape: "aoe", each: cadenzaMultiplier, toughness: { each: 20 } },
      ],
    });
  }
  k.ability({
    id: "zeroLinkMinuet",
    kind: "basic",
    energy: 10,
    hits: [
      {
        shape: "blast",
        main: k.param("12", 1),
        adjacent: k.param("12", 2),
        toughness: { main: 20, adjacent: 10 },
      },
    ],
    after: (ctx) => ctx.grantExtraTurn(ctx.self),
  });
  k.ability({
    id: "skill",
    kind: "skill",
    target: "allies",
    before: (ctx) => {
      for (const ally of ctx.allies) ctx.applyStatus(ally, skillBuff);
    },
  });
  k.ability({
    id: "ultimate",
    kind: "ultimate",
    before: (ctx) => {
      ctx.applyStatus(ctx.self, zone);
      for (const enemy of ctx.enemies) ctx.applyStatus(enemy, vulnerability);
      if (k.e(6)) {
        for (const ally of ctx.allies) ctx.applyStatus(ally, zoneResPen);
      }
      syncBuffs(ctx);
    },
    hits: [
      {
        shape: "aoe",
        each: k.param("03", 1) * (k.e(4) ? 1 + k.rankParam(4, 1) : 1),
        toughness: { each: 20 },
      },
    ],
    after: (ctx) => {
      if (!hasEllen) ctx.gainEnergy(ctx.self, k.param("05", 1));
      if (k.e(6)) {
        ctx.addCounter(ctx.self, ULTIMATES, 1);
        const used = Math.round(ctx.self.counter(ULTIMATES));
        if ((used - 1) % k.rankParam(6, 3) === 0) {
          ctx.gainEnergy(ctx.self, k.rankParam(6, 2), { fixed: true });
        }
      }
    },
  });
  if (k.e(1)) {
    // E1 checks damage type, unlike the Zone's own Basic ATK action trigger.
    const attacks = { subject: "ally" as const, attack: true };
    k.on("actionStart", "e1", attacks, (ctx) => {
      ctx.setCounter(ctx.self, E1_BASIC_HIT, 0);
      ctx.setCounter(ctx.self, E1_TALLY_START, ctx.beginDamageTally());
    });
    k.on("hit", "e1", { subject: "ally", tags: ["basic"] }, (ctx, event) => {
      if (event.unit.kind === "character" && ctx.self.has(zone))
        ctx.setCounter(ctx.self, E1_BASIC_HIT, 1);
    });
    k.on("actionEnd", "e1", attacks, (ctx, event) => {
      if (event.unit.kind !== "character" || !ctx.self.counter(E1_BASIC_HIT))
        return;
      // The tally's source hits already include the attack's probability.
      // Cancel the duplicate weight added by the actionEnd release.
      ctx.releaseDamageTally(
        ctx.self.counter(E1_TALLY_START),
        k.rankParam(1, 1) / ctx.weight,
        {
          abilityId: "e1TrueDamage",
        }
      );
    });
  }
  k.on(
    "actionEnd",
    "ultimate",
    {
      subject: "ally",
      abilityKinds: ["basic"],
      attack: true,
      when: (event, self) => event.unit.kind === "character" && self.has(zone),
    },
    (ctx, event) => {
      const targets = event.targetsHit ?? [];
      if (targets.length === 0) return;
      ctx.deal(
        { shape: "aoe", each: k.param("03", 4), onlyTags: ["additional"] },
        { targets, abilityId: "zoneAdditional" }
      );
    }
  );
  k.policy({
    turn: (view) =>
      view.self.has(skillBuff)
        ? "enhancedBasic"
        : view.skillPoints >= 1
          ? "skill"
          : "basic",
  });
});
