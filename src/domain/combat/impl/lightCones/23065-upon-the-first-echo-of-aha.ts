import { defineLightCone } from "../../kit/equipment";

/** Upon the First Echo of "Aha" — Elation. Base SPD is a catalog property. */
export default defineLightCone("23065", (k) => {
  const cooldown = k.status({
    id: "improv-tour-cooldown",
    origin: "lightCone",
    duration: { turns: k.s(3), countdown: "turnStart" },
  });
  const improvTour = k.status({
    id: "improv-tour-def-ignore",
    origin: "lightCone",
    unique: true,
    modifiers: [{ stat: "defIgnore", value: k.s(4) }],
  });
  k.on(
    "actionStart",
    "lightCone",
    {
      abilityKinds: ["skill"],
      when: (event, self) =>
        event.abilityTarget === "ally" &&
        (event.target?.kind === "character" ||
          event.target?.kind === "memosprite") &&
        event.target !== self &&
        !self.has(cooldown),
    },
    (ctx) => {
      ctx.applyStatus(ctx.self, cooldown);
      ctx.addTeamResource("punchline", k.s(2));
      for (const ally of ctx.allies) ctx.applyStatus(ally, improvTour);
    }
  );
});
