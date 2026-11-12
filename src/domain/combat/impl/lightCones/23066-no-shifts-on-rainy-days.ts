import type { BattleApi } from "../../kit/api";
import { defineLightCone } from "../../kit/equipment";

/** No Shifts on Rainy Days — Destruction. Nanoka supplies no stat properties. */
export default defineLightCone("23066", (k) => {
  k.stat("lightCone", { stat: "critDmg", value: k.s(1) });
  k.stat("lightCone", { stat: "energyRegen", value: k.s(5) });
  const snack = k.status({
    id: "no-shifts-snack",
    origin: "lightCone",
    // The source states two turns without a parameter.
    duration: { turns: 2 },
    modifiers: [{ stat: "atkPct", value: k.s(2) }],
  });
  const icedDrink = k.status({
    id: "no-shifts-iced-drink",
    origin: "lightCone",
    // The source states three turns without a parameter.
    duration: { turns: 3 },
    modifiers: [
      {
        stat: "defIgnore",
        value: k.s(3),
        filter: { tags: ["basic", "ultimate"] },
      },
    ],
  });
  const goodMood = k.status({
    id: "no-shifts-good-mood",
    origin: "lightCone",
    modifiers: [
      {
        stat: "defIgnore",
        value: k.s(4),
        filter: { tags: ["basic", "ultimate"] },
      },
    ],
  });
  const syncMood = (ctx: BattleApi) => {
    if (ctx.self.has(snack) && ctx.self.has(icedDrink)) {
      ctx.applyStatus(ctx.self, goodMood);
    } else {
      ctx.removeStatus(ctx.self, goodMood);
    }
  };
  k.on("actionStart", "lightCone", { abilityKinds: ["basic"] }, (ctx) => {
    ctx.applyStatus(ctx.self, snack);
    syncMood(ctx);
  });
  k.on(
    "actionStart",
    "lightCone",
    {
      abilityKinds: ["ultimate"],
      // The source explicitly requires at least 200 Energy in one use.
      when: (event) => (event.energySpent ?? 0) >= 200,
    },
    (ctx) => {
      ctx.applyStatus(ctx.self, icedDrink);
      syncMood(ctx);
    }
  );
  k.on(
    "statusRemoved",
    "lightCone",
    {
      when: (event) =>
        event.status?.id === snack.id || event.status?.id === icedDrink.id,
    },
    syncMood
  );
});
