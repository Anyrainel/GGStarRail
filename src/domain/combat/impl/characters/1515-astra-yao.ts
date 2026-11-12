import type { BattleApi, UnitView } from "../../kit/api";
import { defineCharacter } from "../../kit/character";
import type { StatusDef } from "../../kit/model";

const ULTIMATES = "astra-yao-ultimates";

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
    modifiers: k.e(2)
      ? [
          {
            stat: "dmgBoost",
            value: k.rankParam(2, 2),
            filter: { tags: ["additional"] },
          },
        ]
      : [],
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
    duration: { turns: k.param("04", 2) },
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
  const allAttackBoost = k.status({
    id: "astra-yao-syncopation-all-attacks",
    origin: "e1",
    maxStacks: k.param("04", 3),
    modifiers: k.e(1)
      ? [
          { stat: "dmgBoost", value: k.param("04", 1) },
          { stat: "defIgnore", value: k.rankParam(1, 1) },
        ]
      : [],
  });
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
    const expanded = k.e(1) && ctx.self.has(zone);
    for (const ally of ctx.allies) {
      setStacks(
        ctx,
        ally,
        basicBoost,
        !expanded && ally.kind === "character" ? stacks : 0
      );
      setStacks(ctx, ally, allAttackBoost, expanded ? stacks : 0);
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
        k.a(3) &&
        event.unit.kind === "character" &&
        event.abilityKind === "basic"
          ? k.traceParam(3, 2)
          : 0;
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
    if (k.e(1)) ctx.gainEnergy(ctx.self, k.rankParam(1, 3));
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
  for (const [id, skillPoints] of [
    ["enhancedBasic", 1],
    ["zeroLinkCadenza", 0],
  ] as const) {
    k.ability({
      id,
      kind: "basic",
      energy: cadenzaEnergy,
      skillPoints,
      hits: [
        { shape: "aoe", each: cadenzaMultiplier, toughness: { each: 20 } },
      ],
    });
  }
  k.ability({
    id: "zeroLinkMinuet",
    kind: "basic",
    energy: 10,
    skillPoints: 0,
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
