import { defineRelicSet } from "../../kit/equipment";

/** Subspace ASC Center. SPD is applied from catalog properties. */
export default defineRelicSet("330", {
  twoPiece: (k) => {
    const harmony = k.status({
      id: "subspace-asc-center-break-effect",
      origin: "ornament",
      unique: true,
      modifiers: [
        {
          stat: "breakEffect",
          scaling: {
            source: "applier",
            stat: "spd",
            atLeast: k.param(2),
            ratio: k.param(3),
          },
        },
      ],
    });
    k.on("battleStart", "ornament", { subject: "any" }, (ctx) => {
      for (const ally of ctx.allies) ctx.applyStatus(ally, harmony);
    });
    k.on("summoned", "ornament", { subject: "ally" }, (ctx, event) =>
      ctx.applyStatus(event.unit, harmony)
    );
  },
});
