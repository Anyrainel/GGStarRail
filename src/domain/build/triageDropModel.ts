import type { RelicSlot } from "@/domain/game-account/schemas";
import { DMG_BOOST_STAT_BY_COMBAT_TYPE, STAT_IDS } from "@/domain/stats";

/**
 * Community approximation, not a datamined/server probability contract.
 * Fribbels estTbp model at d60f0375e6649cebbc82dc6f34b34d64fb0869d2:
 * https://github.com/fribbels/hsr-optimizer/blob/d60f0375e6649cebbc82dc6f34b34d64fb0869d2/src/lib/relics/estTbp/estTbp.ts
 * Its documentation explicitly labels the 80%/20% starting-line mix an assumption.
 * Keep selection weights separate from the generated affix-value tables.
 */
export const HSR_SUBSTAT_DROP_WEIGHTS: Readonly<Record<string, number>> = {
  [STAT_IDS.hp]: 10,
  [STAT_IDS.atk]: 10,
  [STAT_IDS.def]: 10,
  [STAT_IDS.hpPercent]: 10,
  [STAT_IDS.atkPercent]: 10,
  [STAT_IDS.defPercent]: 10,
  [STAT_IDS.spd]: 4,
  [STAT_IDS.critRate]: 6,
  [STAT_IDS.critDmg]: 6,
  [STAT_IDS.effectHitRate]: 8,
  [STAT_IDS.effectRes]: 8,
  [STAT_IDS.breakEffect]: 8,
};

export const HSR_MAIN_STAT_DROP_PROBABILITIES: Readonly<
  Record<RelicSlot, Readonly<Record<string, number>>>
> = {
  head: { [STAT_IDS.hp]: 1 },
  hands: { [STAT_IDS.atk]: 1 },
  body: {
    [STAT_IDS.hpPercent]: 0.2,
    [STAT_IDS.atkPercent]: 0.2,
    [STAT_IDS.defPercent]: 0.2,
    [STAT_IDS.critRate]: 0.1,
    [STAT_IDS.critDmg]: 0.1,
    [STAT_IDS.effectHitRate]: 0.1,
    [STAT_IDS.outgoingHealing]: 0.1,
  },
  feet: {
    [STAT_IDS.hpPercent]: 0.3,
    [STAT_IDS.atkPercent]: 0.3,
    [STAT_IDS.defPercent]: 0.3,
    [STAT_IDS.spd]: 0.1,
  },
  planarSphere: {
    [STAT_IDS.hpPercent]: 0.12,
    [STAT_IDS.atkPercent]: 0.12,
    [STAT_IDS.defPercent]: 0.12,
    ...Object.fromEntries(
      Object.values(DMG_BOOST_STAT_BY_COMBAT_TYPE).map((stat) => [
        stat,
        0.64 / 7,
      ])
    ),
  },
  linkRope: {
    [STAT_IDS.hpPercent]: 0.8 / 3,
    [STAT_IDS.atkPercent]: 0.8 / 3,
    [STAT_IDS.defPercent]: 0.8 / 3,
    [STAT_IDS.breakEffect]: 0.15,
    [STAT_IDS.energyRegenRate]: 0.05,
  },
};

export const HSR_FOUR_INITIAL_SUBSTAT_PROBABILITY = 0.2;

// Product calibration follows the normal retention policy: fixed-main slots
// need rarer substat combinations; variable-main slots include main-stat rarity.
export const TRIAGE_EMBRYO_THRESHOLDS = {
  fixed: { prime: 0.03, solid: 0.1, filler: 0.25 },
  variable: { prime: 0.01, solid: 0.04, filler: 0.2 },
} as const;

export const TRIAGE_RESERVE_POLICY = {
  demandMargin: 5,
  maximumDemandMultiplier: 3,
  fillerLimit: 2,
  setSlotMinimum: 3,
} as const;
