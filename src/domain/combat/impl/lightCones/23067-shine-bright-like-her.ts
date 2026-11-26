import { defineLightCone } from "../../kit/equipment";

/** Shine Bright Like Her — Harmony. Nanoka supplies no stat properties. */
export default defineLightCone("23067", (k) => {
  k.stat("lightCone", { stat: "atkPct", value: k.s(1) });
  const melody = k.status({
    id: "shine-bright-our-melody",
    origin: "lightCone",
    duration: { turns: k.s(4), clock: "applier" },
    modifiers: [{ stat: "critDmg", value: k.s(3) }],
  });
  k.on("actionEnd", "lightCone", { abilityKinds: ["ultimate"] }, (ctx) => {
    for (const ally of ctx.allies) {
      ctx.advanceAction(ally, k.s(2));
      ctx.applyStatus(ally, melody);
    }
  });
  k.on("summoned", "lightCone", { subject: "ally" }, (ctx, event) => {
    const turns = ctx.self.remainingTurns(melody);
    if (turns) ctx.applyStatus(event.unit, melody, { turns });
  });
});
