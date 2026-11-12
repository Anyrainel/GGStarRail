import {
  type ActionContext,
  type BattleApi,
  isEnemy,
  type UnitView,
} from "../../kit/api";
import { defineCharacter } from "../../kit/character";

const BITE = "ellen-sharks-gotta-bite";
const HEAT_OVERFLOW = "ellen-heat-overflow";
const REVELRY = "ellen-revelry-instant";

/** Ellen — Destruction, Ice. */
export default defineCharacter("1514", (k) => {
  if (k.a(1)) {
    k.stat("a2", {
      stat: "critDmg",
      scaling: {
        source: "holder",
        stat: "buffProviders",
        ratio: k.traceParam(1, 1),
        cap: 2 * k.traceParam(1, 1),
      },
    });
    k.stat("a2", {
      stat: "dmgBoost",
      scaling: {
        source: "holder",
        stat: "buffProviders",
        atLeast: 2,
        ratio: k.traceParam(1, 2),
      },
    });
  }
  const hasAstra = k.team.some((member) => member.characterId === "1515");
  const biteMark = k.status({
    id: "ellen-bite-mark",
    origin: "skill",
    debuff: true,
    modifiers: [
      {
        stat: "vulnerability",
        value: k.param("02", 5),
        filter: { tags: ["basic"] },
      },
    ],
  });
  const nextDive = k.status({ id: "ellen-next-dive", origin: "ultimate" });
  const diveBoost = k.status({
    id: "ellen-dive-ultimate-boost",
    origin: "ultimate",
    modifiers: [{ stat: "dmgBoost", value: k.param("03", 3) }],
  });
  const nextDiveCrit = k.status({ id: "ellen-next-dive-crit", origin: "e2" });
  const diveCrit = k.status({
    id: "ellen-dive-crit",
    origin: "e2",
    modifiers: k.e(2) ? [{ stat: "critDmg", value: k.rankParam(2, 2) }] : [],
  });
  const sixBiteIgnore = k.status({
    id: "ellen-six-bite-def-ignore",
    origin: "e1",
    modifiers: k.e(1) ? [{ stat: "defIgnore", value: k.rankParam(1, 3) }] : [],
  });
  const biteResPen = k.status({
    id: "ellen-bite-res-pen",
    origin: "e4",
    // The Talent states a six-point cap without a parameter.
    maxStacks: 6,
    modifiers: k.e(4)
      ? [
          {
            stat: "resPen",
            value: k.rankParam(4, 1),
            filter: { combatTypes: ["Ice"] },
          },
        ]
      : [],
  });
  const revelryResPen = k.status({
    id: "ellen-revelry-res-pen",
    origin: "e6",
    modifiers: k.e(6)
      ? [
          {
            stat: "resPen",
            value: k.rankParam(6, 4),
            filter: { combatTypes: ["Ice"] },
          },
        ]
      : [],
  });

  const gainBite = (ctx: BattleApi, owner: UnitView, amount: number) => {
    // Six Bite, two excess points per Heat, and two Heat maximum are
    // stated directly by the Talent and Diving Status.
    const overflow = Math.max(0, owner.counter(BITE) + amount * ctx.weight - 6);
    ctx.addCounter(owner, BITE, amount, 6);
    if (k.a(2) && overflow > 0) {
      ctx.addCounter(owner, HEAT_OVERFLOW, overflow / ctx.weight, 4);
    }
  };
  const priorityTarget = (ctx: {
    enemies: BattleApi["enemies"];
    mainTarget: BattleApi["mainTarget"];
  }) => ctx.enemies.find((enemy) => enemy.has(biteMark)) ?? ctx.mainTarget;
  const ensureMark = (ctx: BattleApi) => {
    if (ctx.enemies.some((enemy) => enemy.has(biteMark))) return;
    // Scenarios have equal, untracked enemy HP; the designated main
    // target breaks the highest-HP tie.
    if (ctx.mainTarget) ctx.applyStatus(ctx.mainTarget, biteMark);
  };
  k.on("turnStart", "skill", { subject: "ally" }, ensureMark);
  k.on("actionStart", "skill", { subject: "ally" }, ensureMark);

  const sharkboo = k.summon({
    id: "sharkboo",
    speed: k.param("04", 1),
    abilities: [
      {
        id: "attack",
        kind: "followUp",
        energy: 5,
        hits: [
          { shape: "single", main: k.param("04", 2), toughness: { main: 10 } },
        ],
        after: (ctx) => {
          const ellen = ctx.self.owner;
          if (!ellen) return;
          if (k.a(3)) gainBite(ctx, ellen, 1);
          if (k.e(2)) {
            ctx.gainEnergy(ellen, k.rankParam(2, 1));
            gainBite(ctx, ellen, k.rankParam(2, 3));
            ctx.applyStatus(ellen, nextDiveCrit);
          }
        },
      },
    ],
    policy: (view) => {
      const target = priorityTarget(view);
      return target ? { ability: "attack", target } : "attack";
    },
  });
  k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
    ctx.summon(ctx.self, sharkboo.id);
    if (k.a(2)) gainBite(ctx, ctx.self, 3);
  });
  k.on(
    "actionEnd",
    "talent",
    {
      subject: "ally",
      abilityKinds: ["basic", "skill", "ultimate"],
      attack: true,
      when: (event) =>
        event.unit.kind === "character" &&
        !["iceSeaDive", "zeroLinkDiveStart", "zeroLinkDiveEnd"].includes(
          event.abilityId ?? ""
        ),
    },
    (ctx) => gainBite(ctx, ctx.self, k.param("04", 3))
  );

  const consumeRevelry = (ctx: BattleApi) => {
    if (!k.e(6) || ctx.self.counter(REVELRY) <= 0) return;
    ctx.addCounter(ctx.self, REVELRY, -1);
    gainBite(ctx, ctx.self, k.rankParam(6, 3));
    ctx.grantExtraTurn(ctx.self);
  };
  if (k.e(6)) k.on("turnEnd", "e6", {}, consumeRevelry);

  for (const [id, skillPoints] of [
    ["basic", 1],
    ["zeroLinkBasic", 0],
  ] as const) {
    k.ability({
      id,
      kind: "basic",
      skillPoints,
      hits: [
        { shape: "single", main: k.param("01", 1), toughness: { main: 10 } },
      ],
    });
  }
  k.ability({
    id: "skill",
    kind: "skill",
    before: (ctx) => {
      gainBite(ctx, ctx.self, k.param("02", 3));
      if (ctx.target && isEnemy(ctx.target))
        ctx.applyStatus(ctx.target, biteMark);
    },
    hits: [
      {
        shape: "blast",
        main: k.param("02", 1),
        adjacent: k.param("02", 2),
        toughness: { main: 20, adjacent: 10 },
      },
    ],
  });

  const startDive = (ctx: ActionContext, consumesBite: boolean) => {
    const spent = consumesBite ? ctx.self.counter(BITE) : 0;
    ctx.scratch.set("biteSpent", spent);
    if (consumesBite) ctx.setCounter(ctx.self, BITE, 0);
    if (ctx.target && isEnemy(ctx.target))
      ctx.applyStatus(ctx.target, biteMark);
    if (ctx.self.has(nextDive)) {
      ctx.applyStatus(ctx.self, diveBoost);
      ctx.removeStatus(ctx.self, nextDive);
    }
    if (k.e(2) && ctx.self.has(nextDiveCrit)) {
      ctx.applyStatus(ctx.self, diveCrit);
      ctx.removeStatus(ctx.self, nextDiveCrit);
    }
    if (k.e(1) && spent >= 6) ctx.applyStatus(ctx.self, sixBiteIgnore);
    if (k.e(4) && spent > 0)
      ctx.applyStatus(ctx.self, biteResPen, { setStacks: spent });
    if (k.e(6)) ctx.applyStatus(ctx.self, revelryResPen);
  };
  const finishDive = (ctx: ActionContext, finishesLink: boolean) => {
    const spent = Number(ctx.scratch.get("biteSpent") ?? 0);
    const bounces = Math.max(0, spent - 3) + (k.e(6) ? k.rankParam(6, 5) : 0);
    if (bounces > 0) {
      // The source prioritizes the primary target and its adjacent targets.
      ctx.deal(
        { shape: "bounce", each: k.param("08", 3), bounces },
        { targets: ctx.targetsHit(), abilityId: ctx.abilityId }
      );
    }
    for (const status of [
      diveBoost,
      diveCrit,
      sixBiteIgnore,
      biteResPen,
      revelryResPen,
    ]) {
      ctx.removeStatus(ctx.self, status);
    }
    const summoned = ctx.findSummon(ctx.self, sharkboo.id);
    if (spent >= 6) {
      if (k.a(2)) {
        const overflow = ctx.self.counter(HEAT_OVERFLOW);
        const heat = Math.floor(overflow / 2);
        ctx.setCounter(ctx.self, HEAT_OVERFLOW, overflow - 2 * heat);
        gainBite(ctx, ctx.self, heat);
        if (k.a(3) && summoned) {
          ctx.advanceAction(summoned, heat * k.traceParam(3, 1));
        }
      }
      if (k.e(1)) {
        ctx.advanceAction(ctx.self, k.rankParam(1, 1));
        gainBite(ctx, ctx.self, k.rankParam(1, 2));
      }
    }
    // E2 explicitly states 100% action advance without a parameter.
    if (k.e(2) && summoned) ctx.advanceAction(summoned, 1);
    if (finishesLink) consumeRevelry(ctx);
  };
  for (const [id, consumesBite, finishesLink] of [
    ["iceSeaDive", true, false],
    ["zeroLinkDiveStart", false, false],
    ["zeroLinkDiveEnd", false, true],
  ] as const) {
    k.ability({
      id,
      kind: "basic",
      skillPoints: 0,
      before: (ctx) => startDive(ctx, consumesBite),
      hits: [
        {
          shape: "blast",
          main: k.param("08", 1),
          adjacent: k.param("08", 2),
          toughness: { main: 20, adjacent: 10 },
        },
      ],
      after: (ctx) => finishDive(ctx, finishesLink),
    });
  }
  k.ability({
    id: "ultimate",
    kind: "ultimate",
    hits: [{ shape: "aoe", each: k.param("03", 1), toughness: { each: 20 } }],
    after: (ctx) => {
      const marked = ctx.enemies.filter((enemy) => enemy.has(biteMark));
      if (marked.length > 0) {
        ctx.deal(
          { shape: "aoe", each: k.param("03", 2) },
          { targets: marked, abilityId: "ultimate" }
        );
      }
      ctx.applyStatus(ctx.self, nextDive);
      if (k.e(6)) {
        ctx.addCounter(ctx.self, REVELRY, k.rankParam(6, 1), k.rankParam(6, 2));
      }
      if (hasAstra) {
        const astra = ctx.allies.find(
          (ally) => ally.kind === "character" && ally.definitionId === "1515"
        );
        if (astra) {
          const target = priorityTarget(ctx) ?? undefined;
          ctx.queueAction(ctx.self, "zeroLinkDiveStart", { target });
          ctx.queueAction(astra, "zeroLinkMinuet", { target });
        }
      }
    },
  });

  if (hasAstra) {
    // Ellen owns both Zero Link sequences. Astra exposes the named Basic
    // ATK variants, so the duplicated descriptions cannot queue them twice.
    k.on(
      "actionEnd",
      "talent",
      {
        subject: "otherAlly",
        abilityKinds: ["ultimate"],
        when: (event) => event.unit.definitionId === "1515",
      },
      (ctx, event) => {
        const target = priorityTarget(ctx) ?? undefined;
        ctx.queueAction(event.unit, "zeroLinkCadenza", { target });
        ctx.queueAction(ctx.self, "zeroLinkBasic", { target });
        ctx.queueAction(ctx.self, "zeroLinkDiveEnd", { target });
      }
    );
    if (k.e(6)) {
      k.on(
        "actionEnd",
        "e6",
        {
          subject: "otherAlly",
          when: (event) =>
            event.unit.definitionId === "1515" &&
            event.abilityId === "zeroLinkMinuet",
        },
        consumeRevelry
      );
    }
  }
  k.policy({
    turn: (view) => {
      const bite = view.self.counter(BITE);
      const ability =
        bite >= 6 || (bite >= 3 && view.skillPoints < 1)
          ? "iceSeaDive"
          : view.skillPoints >= 1
            ? "skill"
            : "basic";
      const target = priorityTarget(view);
      return target ? { ability, target } : ability;
    },
  });
});
