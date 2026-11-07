import type { AccountSnapshot } from "@/domain/game-account/schemas";

/** Continuous capture is additive. It has no quest or achievement evidence. */
export function continuousInventory(account: AccountSnapshot): AccountSnapshot {
  const {
    questProgress: _quests,
    achievementCompletion: _achievements,
    ...inventory
  } = account;
  return {
    ...inventory,
    source: {
      ...account.source,
      coverage: {
        characters: "unknown",
        lightCones: "unknown",
        relics: "unknown",
      },
    },
  };
}

/** Keep missing keys in the comparison history: disappearance is not a deletion. */
export function rememberContinuousEquipment(
  previous: AccountSnapshot | null,
  next: AccountSnapshot
): AccountSnapshot {
  return {
    ...next,
    lightCones: [
      ...next.lightCones,
      ...(previous?.lightCones ?? []).filter(
        (item) =>
          !next.lightCones.some((candidate) => candidate.key === item.key)
      ),
    ],
    relics: [
      ...next.relics,
      ...(previous?.relics ?? []).filter(
        (item) => !next.relics.some((candidate) => candidate.key === item.key)
      ),
    ],
  };
}

/** Scan-order IDs cannot identify an upgrade. Never append a possible duplicate. */
export function requiresEquipmentReview(
  previous: AccountSnapshot,
  next: AccountSnapshot
): boolean {
  return (["lightCones", "relics"] as const).some((section) => {
    const oldKeys = new Set(previous[section].map((item) => item.key));
    const newKeys = new Set(next[section].map((item) => item.key));
    return (
      previous[section].some((item) => !newKeys.has(item.key)) &&
      next[section].some((item) => !oldKeys.has(item.key))
    );
  });
}
