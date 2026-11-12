import type { AccountSnapshot } from "@/domain/game-account/schemas";
import type { BuildConfiguration } from "./schemas";

function configurationKey(build: BuildConfiguration): string {
  const setKey =
    build.category === "planar"
      ? build.planarSetId
      : build.cavern.mode === "four-piece"
        ? `4:${build.cavern.setId}`
        : `2:${[...build.cavern.setIds].sort().join(":")}`;
  return `${build.characterDefinitionId}:${build.category}:${setKey}`;
}

/** An unavailable Eidolon variant must not become this account's demand. */
export function selectAccountTriageBuilds(
  account: AccountSnapshot,
  builds: readonly BuildConfiguration[]
): BuildConfiguration[] {
  const owned = new Map(
    account.characters.map((character) => [character.definitionId, character])
  );
  const selected = new Map<string, BuildConfiguration>();
  for (const build of builds) {
    const character = owned.get(build.characterDefinitionId);
    if (
      build.enabled === false ||
      !character ||
      (build.minimumEidolon ?? 0) > character.eidolon
    )
      continue;
    const key = configurationKey(build);
    const previous = selected.get(key);
    if (
      !previous ||
      (build.minimumEidolon ?? 0) > (previous.minimumEidolon ?? 0) ||
      ((build.minimumEidolon ?? 0) === (previous.minimumEidolon ?? 0) &&
        build.id.localeCompare(previous.id) < 0)
    )
      selected.set(key, build);
  }
  return [...selected.values()].sort((left, right) =>
    left.id.localeCompare(right.id)
  );
}
