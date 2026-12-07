import {
  type ActionContext,
  type BattleApi,
  isEnemy,
  type UnitView,
} from "../../kit/api";
import { defineCharacter } from "../../kit/character";

const BITE = "ellen-sharks-gotta-bite";
const A4_ADVANCES = "ellen-a4-advances";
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
  const nextDiveCrit = k.status({ id: "ellen-next-dive-crit", origin: "e2" });
  const diveCrit = k.status({
    id: "ellen-dive-crit",
    origin: "e2",
    modifiers: k.e(2) ? [{ stat: "critDmg", value: k.rankParam(2, 2) }] : [],
  });
  const diveResPen = k.status({
    id: "ellen-dive-res-pen",
    origin: "e1",
    modifiers: k.e(1)
      ? [
          {
            stat: "resPen",
            value: k.rankParam(1, 3),
            filter: { combatTypes: ["Ice"] },
          },
        ]
      : [],
  });
  const diveDefIgnore = k.status({
    id: "ellen-dive-def-ignore",
    origin: "e4",
    modifiers: k.e(4) ? [{ stat: "defIgnore", value: k.rankParam(4, 1) }] : [],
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
    const overflow = Math.max(0, owner.counter(BITE) + amount - 6);
    ctx.addCounter(owner, BITE, amount, 6);
    if (
      k.a(2) &&
      ctx.weight > 0 &&
      overflow > 0 &&
      owner.counter(A4_ADVANCES) < k.traceParam(2, 3)
    ) {
      const triggers = Math.min(
        Math.min(overflow, k.traceParam(2, 3)) * ctx.weight,
        k.traceParam(2, 3) - owner.counter(A4_ADVANCES)
      );
      // Cap each occurrence before weighting, then enforce the turn's expected limit.
      ctx.advanceAction(owner, (triggers * k.traceParam(2, 2)) / ctx.weight);
      ctx.addCounter(owner, A4_ADVANCES, triggers / ctx.weight);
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
          if (k.a(3)) gainBite(ctx, ellen, k.traceParam(3, 1));
          if (k.e(2)) {
            gainBite(ctx, ellen, k.rankParam(2, 1));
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
    if (k.a(2)) gainBite(ctx, ctx.self, k.traceParam(2, 1));
  });
  if (k.e(1)) {
    k.on("turnStart", "e1", { subject: "self" }, (ctx) =>
      gainBite(ctx, ctx.self, k.rankParam(1, 2))
    );
  }
  k.on("turnEnd", "a4", { subject: "self" }, (ctx) => {
    ctx.setCounter(ctx.self, A4_ADVANCES, 0);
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
      // ZH explicitly grants an additional Bite beyond the Talent's point.
      after:
        id === "zeroLinkBasic"
          ? (ctx) => {
              gainBite(ctx, ctx.self, 1);
              if (hasAstra)
                ctx.queueAction(ctx.self, "zeroLinkDiveEnd", {
                  target: priorityTarget(ctx) ?? undefined,
                });
            }
          : undefined,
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
    if (k.e(2) && ctx.self.has(nextDiveCrit)) {
      ctx.applyStatus(ctx.self, diveCrit);
      ctx.removeStatus(ctx.self, nextDiveCrit);
    }
    if (k.e(1)) ctx.applyStatus(ctx.self, diveResPen);
    if (k.e(4)) ctx.applyStatus(ctx.self, diveDefIgnore);
    if (k.e(6)) ctx.applyStatus(ctx.self, revelryResPen);
  };
  const finishDive = (ctx: ActionContext, finishesLink: boolean) => {
    const spent = Number(ctx.scratch.get("biteSpent") ?? 0);
    const zeroLink = ctx.abilityId !== "iceSeaDive";
    const bounces = zeroLink ? k.param("05", 2) : Math.max(0, spent - 3);
    if (bounces > 0) {
      // The source prioritizes the primary target and its adjacent targets.
      ctx.deal(
        {
          shape: "bounce",
          each: k.param(zeroLink ? "05" : "08", zeroLink ? 1 : 3),
          bounces,
        },
        { targets: ctx.targetsHit(), abilityId: ctx.abilityId }
      );
    }
    for (const status of [diveCrit, diveResPen, diveDefIgnore, revelryResPen]) {
      ctx.removeStatus(ctx.self, status);
    }
    if (k.e(1) && spent >= 6) {
      ctx.advanceAction(ctx.self, k.rankParam(1, 1));
    }
    const summoned = ctx.findSummon(ctx.self, sharkboo.id);
    if (k.e(2) && summoned) {
      ctx.queueAction(summoned, "attack", {
        target: priorityTarget(ctx) ?? undefined,
      });
    }
    if (ctx.abilityId === "zeroLinkDiveStart" && hasAstra) {
      const astra = ctx.allies.find(
        (ally) => ally.kind === "character" && ally.definitionId === "1515"
      );
      if (astra)
        ctx.queueAction(astra, "zeroLinkMinuet", {
          target: priorityTarget(ctx) ?? undefined,
        });
    }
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
      if (k.e(6)) {
        ctx.addCounter(ctx.self, REVELRY, k.rankParam(6, 1), k.rankParam(6, 2));
      }
      if (hasAstra) {
        const astra = ctx.allies.find(
          (ally) => ally.kind === "character" && ally.definitionId === "1515"
        );
        if (
          astra &&
          !astra.departed &&
          astra.inActionOrder &&
          !ctx.self.departed
        ) {
          const target = priorityTarget(ctx) ?? undefined;
          ctx.queueAction(ctx.self, "zeroLinkDiveStart", { target });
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
        if (ctx.self.departed || !ctx.self.inActionOrder || event.unit.departed)
          return;
        const target = priorityTarget(ctx) ?? undefined;
        ctx.queueAction(event.unit, "zeroLinkCadenza", { target });
      }
    );
    k.on(
      "actionEnd",
      "talent",
      {
        subject: "otherAlly",
        when: (event) =>
          event.unit.definitionId === "1515" &&
          event.abilityId === "zeroLinkCadenza",
      },
      (ctx) =>
        ctx.queueAction(ctx.self, "zeroLinkBasic", {
          target: priorityTarget(ctx) ?? undefined,
        })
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
