import type { AccountSnapshot } from "@/domain/game-account/schemas";

/** Live capture completeness is structural; missing records never prove deletion. */
export function continuousInventory(account: AccountSnapshot): AccountSnapshot {
  const {
    questProgress: _quests,
    achievementCompletion: _achievements,
    ...inventory
  } = account;
  return {
    ...inventory,
    source: {
      ...inventory.source,
      coverage: {
        characters: "unknown",
        lightCones: "unknown",
        relics: "unknown",
      },
    },
  };
}
