import type { AccountSnapshot } from "./schemas";

/** Session observations applied only to the identified live-capture account. */
export interface CapturedInventoryDeletions {
  uid: string;
  relics: readonly string[];
  lightCones: readonly string[];
}

export function removeCapturedInventory(
  account: AccountSnapshot,
  deletions: CapturedInventoryDeletions
): AccountSnapshot {
  const relicKeys = new Set(
    deletions.relics.map((id) => `capture-v1:relic:${deletions.uid}:${id}`)
  );
  const lightConeKeys = new Set(
    deletions.lightCones.map(
      (id) => `capture-v1:light-cone:${deletions.uid}:${id}`
    )
  );
  const relics = account.relics.filter((item) => !relicKeys.has(item.key));
  const lightCones = account.lightCones.filter(
    (item) => !lightConeKeys.has(item.key)
  );
  if (
    relics.length === account.relics.length &&
    lightCones.length === account.lightCones.length
  ) {
    return account;
  }
  return {
    ...account,
    relics,
    lightCones,
    characters: account.characters.map((character) => ({
      ...character,
      relicKeys: character.relicKeys.filter((key) => !relicKeys.has(key)),
      ...(character.lightConeKey && lightConeKeys.has(character.lightConeKey)
        ? { lightConeKey: undefined }
        : {}),
    })),
  };
}
