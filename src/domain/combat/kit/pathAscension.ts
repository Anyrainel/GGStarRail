import type { BattleApi } from "./api";
import type { CharacterKitBuilder } from "./character";
import type { ModifierDef } from "./model";

/** Conditional modifiers share the provider's lifetime, not recipients' turns. */
export function pathAscensionStatus(
  k: CharacterKitBuilder,
  id: string,
  modifiers: (row: 1 | 2) => readonly ModifierDef[],
  scope: "self" | "allies" = "self"
): void {
  const states = ([1, 2] as const).map((row) =>
    k.status({
      id: `${id}-${row}`,
      origin: "elationSkill",
      modifiers: modifiers(row),
    })
  );
  const sync = (ctx: BattleApi) => {
    for (const unit of scope === "allies" ? ctx.allies : [ctx.self]) {
      for (const state of states) ctx.removeStatus(unit, state);
      if (ctx.elationAscension > 0)
        ctx.applyStatus(unit, states[ctx.elationAscension - 1]!);
    }
  };
  k.on("elationAscensionChanged", "elationSkill", { subject: "any" }, sync);
  k.on("battleStart", "elationSkill", { subject: "any" }, sync);
  if (scope === "allies")
    k.on("summoned", "elationSkill", { subject: "ally" }, sync);
}
