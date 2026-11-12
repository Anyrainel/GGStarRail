import { defineRelicSet } from "../../kit/equipment";

/** God's Moment of Joy. SPD is applied from catalog properties. */
export default defineRelicSet("329", {
  twoPiece: (k) => {
    k.on("battleStart", "ornament", { subject: "any" }, (ctx) => {
      if (ctx.self.currentStat("elation") >= k.param(2)) {
        ctx.advanceAction(ctx.self, k.param(3));
      }
    });
  },
});
