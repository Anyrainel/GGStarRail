import { defineLightCone } from "../../kit/equipment";

/** See You at the World's End! — Elation. */
export default defineLightCone("22009", (k) => {
  const hasAeonAha = k.team.some((member) => member.characterId === "1511");
  k.stat("lightCone", {
    stat: "critDmg",
    value: k.s(1) * k.countPath("Elation") + (hasAeonAha ? k.s(2) : 0),
  });
});
