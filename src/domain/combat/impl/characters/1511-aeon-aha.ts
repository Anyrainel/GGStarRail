import { type BattleApi, isEnemy, type UnitView } from "../../kit/api";
import { defineCharacter } from "../../kit/character";

const WISHPOWER = "aeon-aha-wishpower";
const AID_TRIGGERS = "aeon-aha-aid-triggers";
const THRESHOLD_USED = "aeon-aha-threshold-used";
const AHA_ACTIVE = "aeon-aha-instant-active";
const AHA_PUNCHLINE = "aeon-aha-instant-punchline";
const ULTIMATES = "aeon-aha-ultimates";

/** Aeon ★ Aha — Elation, Quantum. */
export default defineCharacter("1511", (k) => {
  // LineupPrepare adds one SkillAha level when 1511 E2 is in the team.
  // These are conditional source rows, separate from raised Trace levels.
  const innate = (index: number) => {
    return k.pathAscensionParam(k.e(2) ? 2 : 1, index);
  };
  const gainWishpower = (ctx: BattleApi, amount: number) =>
    ctx.addCounter(ctx.self, WISHPOWER, amount, k.param("04", 11));

  const emanator = k.status({
    id: "aeon-aha-emanator",
    origin: "skill",
    modifiers: [{ stat: "elation", value: k.param("02", 1) }],
  });
  const faces = k.status({
    id: "aeon-aha-faces-of-elation",
    origin: "ultimate",
    duration: { turns: k.param("03", 6), countdown: "turnStart" },
    modifiers: [
      { stat: "critRate", value: innate(3) },
      { stat: "defIgnore", value: innate(2) },
    ],
  });
  const wonders = k.status({
    id: "aeon-aha-work-wonders",
    origin: "talent",
    duration: { turns: k.param("04", 10) },
    modifiers: [{ stat: "critDmg", value: k.param("04", 9) }],
  });
  const TALLY_START = "aeon-aha-tally-start";
  const syncAscension = (ctx: BattleApi) =>
    ctx.setElationAscension(ctx.self.has(faces) ? (k.e(2) ? 2 : 1) : 0);
  k.on("statusApplied", "elationSkill", { status: faces }, syncAscension);
  // Removal events identify the holder, including expiration at turn start.
  k.on("statusRemoved", "elationSkill", { status: faces }, syncAscension);

  const chosenMember = k.ally(
    "emanator",
    "skill",
    (candidates) =>
      candidates.find((member) => member.pathId === "Elation") ?? candidates[0]
  );
  const chosenAlly = (allies: readonly UnitView[]) =>
    allies.find(
      (ally) => ally.kind === "character" && ally.slot === chosenMember?.slot
    );
  const punchline = (ctx: BattleApi) => {
    const own =
      ctx.elationPunchline ??
      (ctx.self.counter(AHA_ACTIVE) > 0
        ? ctx.teamResource("punchline")
        : ctx.self.certifiedBanger());
    const otherBangers = k.e(4)
      ? ctx.allies
          .filter((ally) => ally !== ctx.self)
          .reduce((total, ally) => total + ally.certifiedBanger(), 0)
      : 0;
    return own + otherBangers * (k.e(4) ? k.rankParam(4, 1) : 0);
  };

  if (k.a(3)) {
    k.stat("a6", {
      stat: "elation",
      scaling: {
        source: "holder",
        stat: "spd",
        atLeast: k.traceParam(3, 1),
        ratio: k.traceParam(3, 3),
      },
    });
    k.stat("a6", {
      stat: "elation",
      scaling: {
        source: "holder",
        stat: "spd",
        atLeast: k.traceParam(3, 2),
        ratio: k.traceParam(3, 4) - k.traceParam(3, 3),
      },
    });
  }
  if (k.e(1)) {
    k.teamStat("e1", {
      stat: "merrymaking",
      value: k.rankParam(1, 2),
      filter: { tags: ["elation"] },
    });
  }

  const checkThreshold = (ctx: BattleApi) => {
    if (
      ctx.self.counter(THRESHOLD_USED) > 0 ||
      ctx.teamResource("punchline") < k.param("04", 2)
    ) {
      return;
    }
    ctx.setCounter(ctx.self, THRESHOLD_USED, 1);
    gainWishpower(ctx, k.param("04", 3));
    for (const ally of ctx.allies) ctx.applyStatus(ally, wonders);
  };
  k.on("battleStart", "talent", { subject: "any" }, checkThreshold);
  k.on(
    "teamResourceChanged",
    "talent",
    { subject: "any", resource: "punchline" },
    checkThreshold
  );
  k.on("battleStart", "talent", { subject: "any" }, (ctx) => {
    if (k.e(1)) gainWishpower(ctx, k.rankParam(1, 1));
    if (k.a(3)) ctx.advanceAction(ctx.self, k.traceParam(3, 5));
  });
  k.on(
    "turnStart",
    "skill",
    { subject: "otherAlly", when: (event) => event.unit.has(emanator) },
    (ctx) => gainWishpower(ctx, k.param("02", 6))
  );
  k.on(
    "actionEnd",
    "talent",
    { abilityKinds: ["basic", "skill", "elationSkill"] },
    (ctx) => gainWishpower(ctx, k.param("04", 7))
  );

  if (k.a(2)) {
    const gainFromAid = (ctx: BattleApi) => {
      const remaining = k.traceParam(2, 2) - ctx.self.counter(AID_TRIGGERS);
      const share = Math.min(ctx.weight, remaining) / ctx.weight;
      ctx.addCounter(ctx.self, AID_TRIGGERS, share);
      gainWishpower(ctx, k.traceParam(2, 1) * share);
    };
    k.on(
      "hpChanged",
      "a4",
      {
        when: (event, self) =>
          event.hpCause === "heal" &&
          event.source !== undefined &&
          event.source.slot !== self.slot &&
          self.counter(AID_TRIGGERS) < k.traceParam(2, 2),
      },
      gainFromAid
    );
    k.on(
      "statusApplied",
      "a4",
      {
        subject: "otherAlly",
        when: (event, self) =>
          event.target === self &&
          event.status?.family === "shield" &&
          self.counter(AID_TRIGGERS) < k.traceParam(2, 2),
      },
      gainFromAid
    );
  }

  k.ability({
    id: "basic",
    kind: "basic",
    energy: 0,
    hits: (ctx) => [
      {
        shape: "single",
        main: k.param("01", 1),
        kind: "elation",
        punchline: punchline(ctx),
        toughness: { main: 10 },
      },
    ],
  });
  k.ability({
    id: "skill",
    kind: "skill",
    target: "ally",
    energy: 0,
    before: (ctx) => {
      const target = ctx.target;
      if (
        !target ||
        isEnemy(target) ||
        target.kind !== "character" ||
        target === ctx.self
      )
        return;
      for (const ally of ctx.allies) ctx.removeStatus(ally, emanator);
      ctx.applyStatus(target, emanator);
    },
    after: (ctx) => ctx.queueAction(ctx.self, "skillFollowUp"),
  });
  k.ability({
    id: "skillFollowUp",
    kind: "followUp",
    energy: 0,
    hits: (ctx) => [
      {
        shape: "aoe",
        each: k.param("02", 2),
        kind: "elation",
        punchline: punchline(ctx),
        toughness: { each: 10 },
      },
    ],
    after: (ctx) => {
      if (!k.a(1)) return;
      const ally = ctx.allies.find(
        (unit) => unit.kind === "character" && unit.has(emanator)
      );
      if (ally) {
        ctx.deal(
          {
            shape: "aoe",
            each: k.traceParam(1, 1),
            kind: "elation",
            combatType: ally.combatType,
            punchline:
              ctx.self.counter(AHA_ACTIVE) > 0
                ? ctx.teamResource("punchline")
                : ally.certifiedBanger(),
            silent: true,
          },
          { attacker: ally, origin: "a2" }
        );
      }
      ctx.gainSkillPoints(k.traceParam(1, 3));
    },
  });
  k.ability({
    id: "ultimate",
    kind: "ultimate",
    energy: 0,
    resource: { counter: WISHPOWER, amount: k.param("03", 1) },
    before: (ctx) => {
      ctx.applyStatus(ctx.self, faces);
      ctx.setCounter(ctx.self, AID_TRIGGERS, 0);
      if (ctx.aha) ctx.advanceAction(ctx.aha, k.param("03", 5));
    },
    hits: (ctx) => [
      {
        shape: "aoe",
        each: k.param("03", 2),
        kind: "elation",
        punchline: punchline(ctx),
        toughness: { each: 20 },
      },
      {
        shape: "bounce",
        each: k.param("03", 4),
        bounces: k.param("03", 3),
        kind: "elation",
        punchline: punchline(ctx),
        toughness: { each: 5 },
      },
    ],
    after: (ctx) => {
      if (k.e(6) && ctx.self.counter(ULTIMATES) === 0) {
        ctx.addTeamResource("punchline", k.rankParam(6, 2));
        if (ctx.aha) ctx.advanceAction(ctx.aha, k.rankParam(6, 3));
      }
      ctx.addCounter(ctx.self, ULTIMATES, 1);
    },
  });
  k.ability({
    id: "elationSkill",
    kind: "elationSkill",
    elationPriority: "last",
    energy: 0,
    hits: (ctx) => [
      {
        shape: "aoe",
        each: k.param("20", 1),
        kind: "elation",
        punchline: punchline(ctx),
        toughness: { each: 10 },
      },
    ],
  });

  k.on("ahaInstantStart", "elationSkill", { subject: "any" }, (ctx) => {
    ctx.setCounter(ctx.self, AHA_ACTIVE, 1);
    ctx.setCounter(ctx.self, AHA_PUNCHLINE, ctx.teamResource("punchline"));
    ctx.setCounter(ctx.self, TALLY_START, ctx.beginDamageTally());
  });
  k.on("ahaInstantEnd", "elationSkill", { subject: "any" }, (ctx, event) => {
    // Participant actionEnd reactions and their queued actions have resolved.
    ctx.releaseDamageTally(
      ctx.self.counter(TALLY_START),
      k.param("20", 2) * (k.e(4) ? 1 + k.rankParam(4, 2) : 1),
      { abilityId: "elationSkillTally" }
    );
    ctx.setCounter(ctx.self, AHA_ACTIVE, 0);
    ctx.setCounter(ctx.self, THRESHOLD_USED, 0);
    if (!event.extraTurn && ctx.self.has(faces)) {
      ctx.addTeamResource(
        "punchline",
        ctx.self.counter(AHA_PUNCHLINE) * innate(1)
      );
    }
    checkThreshold(ctx);
  });

  k.policy({
    turn: (view) => {
      const target = chosenAlly(view.allies);
      return target && view.skillPoints >= 1
        ? { ability: "skill", target }
        : "basic";
    },
  });
});
