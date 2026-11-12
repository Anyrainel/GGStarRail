import type { Relic } from "@/domain/game-account/schemas";
import { accountStatToDecimal, STAT_IDS } from "@/domain/stats";
import type { ScoreProfile } from "./schemas";
import type { RelicScoringContext } from "./scoring";
import {
  HSR_FOUR_INITIAL_SUBSTAT_PROBABILITY,
  HSR_MAIN_STAT_DROP_PROBABILITIES,
  HSR_SUBSTAT_DROP_WEIGHTS,
  TRIAGE_EMBRYO_THRESHOLDS,
} from "./triageDropModel";

export type RelicEmbryoTier =
  | "prime"
  | "solid"
  | "filler"
  | "fodder"
  | "unknown";

export interface RelicEmbryoQuality {
  tier: RelicEmbryoTier;
  probability: number | null;
  desiredHits: number;
  optionalHits: number;
  fillerHit: boolean;
  fourInitialSubstats: boolean;
}

interface DrawOutcome {
  mask: number;
  probability: number;
}

const outcomeCache = new Map<string, DrawOutcome[]>();
const probabilityCache = new Map<
  string,
  { tier: RelicEmbryoTier; probability: number }
>();
const allStatIds = Object.keys(HSR_SUBSTAT_DROP_WEIGHTS);
const statBits = new Map(allStatIds.map((id, index) => [id, 1 << index]));
const criticalPair =
  (statBits.get(STAT_IDS.critRate) ?? 0) |
  (statBits.get(STAT_IDS.critDmg) ?? 0);
const flatCounterpart: Readonly<Record<string, string>> = {
  [STAT_IDS.hpPercent]: STAT_IDS.hp,
  [STAT_IDS.atkPercent]: STAT_IDS.atk,
  [STAT_IDS.defPercent]: STAT_IDS.def,
};

function countBits(mask: number): number {
  let count = 0;
  for (let remaining = mask; remaining !== 0; remaining &= remaining - 1)
    count += 1;
  return count;
}

function maskFor(stats: readonly string[]): number {
  return stats.reduce((mask, stat) => mask | (statBits.get(stat) ?? 0), 0);
}

function outcomes(pool: readonly string[]): DrawOutcome[] {
  const key = [...pool].sort().join(":");
  const cached = outcomeCache.get(key);
  if (cached) return cached;
  const combined = new Map<number, number>();
  const total = pool.reduce(
    (sum, stat) => sum + HSR_SUBSTAT_DROP_WEIGHTS[stat],
    0
  );
  function draw(
    mask: number,
    remainingWeight: number,
    probability: number,
    count: number
  ) {
    if (count === 4) {
      combined.set(mask, (combined.get(mask) ?? 0) + probability);
      return;
    }
    for (const stat of pool) {
      const bit = statBits.get(stat)!;
      if ((mask & bit) !== 0) continue;
      const weight = HSR_SUBSTAT_DROP_WEIGHTS[stat];
      draw(
        mask | bit,
        remainingWeight - weight,
        (probability * weight) / remainingWeight,
        count + 1
      );
    }
  }
  draw(0, total, 1, 0);
  const result = [...combined].map(([mask, probability]) => ({
    mask,
    probability,
  }));
  outcomeCache.set(key, result);
  return result;
}

/** Only claim four starting lines when the available evidence proves them. */
export function hasFourInitialSubstats(
  relic: Relic,
  context: RelicScoringContext
): boolean {
  if (relic.substats.length !== 4) return false;
  const upgrades = Math.floor(relic.level / 3);
  if (upgrades === 0) return true;
  const piece = context.relicPieces.get(relic.definitionId);
  if (!piece)
    throw new Error(`Missing triage reference for Relic ${relic.definitionId}`);
  let minimumRolls = 0;
  for (const stat of relic.substats) {
    const affix = context.subAffixes.find(
      (candidate) =>
        candidate.group_id === piece.sub_affix_group &&
        candidate.property_id === stat.statId
    );
    const maximum = affix?.roll_values.at(-1);
    const kind = context.properties.get(stat.statId)?.value_kind;
    if (!maximum || !kind || kind === "unknown") return false;
    // Some supported exporters retain the displayed integer flat stat or
    // one-decimal percentage. Use its lower rounding bound, in account units,
    // before counting rolls; rounding upward must not prove an extra line.
    const rounding = kind === "ratio" ? 0.05 : 0.5;
    const lowerValue = accountStatToDecimal(
      Math.max(0, stat.value - rounding),
      kind
    );
    minimumRolls += Math.max(1, Math.ceil(lowerValue / maximum - 1e-9));
  }
  return minimumRolls - upgrades >= 4;
}

/** Evaluate stat types, not rolled values, against the HSR drop approximation. */
export function evaluateRelicEmbryo(
  relic: Relic,
  profile: ScoreProfile,
  context: RelicScoringContext
): RelicEmbryoQuality {
  if (relic.rarity !== 5)
    return {
      tier: "unknown",
      probability: null,
      desiredHits: 0,
      optionalHits: 0,
      fillerHit: false,
      fourInitialSubstats: false,
    };
  const piece = context.relicPieces.get(relic.definitionId);
  if (!piece)
    throw new Error(`Missing triage reference for Relic ${relic.definitionId}`);
  const pool = [
    ...new Set(
      context.subAffixes
        .filter(
          (affix) =>
            affix.group_id === piece.sub_affix_group &&
            affix.property_id !== relic.mainStat.statId
        )
        .map((affix) => affix.property_id)
    ),
  ];
  const desired = pool.filter(
    (stat) => (profile.statWeights[stat] ?? 0) >= 0.5
  );
  const optional = pool.filter(
    (stat) =>
      (profile.statWeights[stat] ?? 0) > 0 &&
      (profile.statWeights[stat] ?? 0) < 0.5
  );
  const fillers = desired
    .map((stat) => flatCounterpart[stat])
    .filter(
      (stat): stat is string =>
        Boolean(stat) && pool.includes(stat) && !desired.includes(stat)
    );
  const present = relic.substats.map((stat) => stat.statId);
  const desiredHits = present.filter((stat) => desired.includes(stat)).length;
  const optionalHits = present.filter((stat) => optional.includes(stat)).length;
  const fillerHit =
    desiredHits === desired.length &&
    fillers.some((stat) => present.includes(stat));
  const fourInitialSubstats = hasFourInitialSubstats(relic, context);
  const mainProbability =
    HSR_MAIN_STAT_DROP_PROBABILITIES[relic.slot][relic.mainStat.statId];
  const base = { desiredHits, optionalHits, fillerHit, fourInitialSubstats };
  if (
    !mainProbability ||
    pool.length < 4 ||
    pool.some((stat) => HSR_SUBSTAT_DROP_WEIGHTS[stat] === undefined)
  )
    return { ...base, tier: "unknown", probability: null };
  if (desired.length === 0) return { ...base, tier: "fodder", probability: 1 };

  const desiredMask = maskFor(desired);
  const fillerMask = maskFor(fillers);
  const presentMask = maskFor(present);
  const probabilityKey = JSON.stringify([
    pool,
    desiredMask,
    fillerMask,
    desiredHits,
    fillerHit,
    fourInitialSubstats,
    (presentMask & criticalPair) === criticalPair,
    mainProbability,
    relic.slot === "head" || relic.slot === "hands",
  ]);
  const cached = probabilityCache.get(probabilityKey);
  if (cached) return { ...base, ...cached };
  const draws = outcomes(pool);
  let probability = mainProbability;
  for (let hits = 1; hits <= desiredHits; hits += 1) {
    const modifiersAllowed = hits >= 2 || desired.length === 1;
    const canUseCrit =
      modifiersAllowed &&
      hits < desired.length &&
      (desiredMask & criticalPair) === criticalPair &&
      (presentMask & criticalPair) === criticalPair;
    const canUseFiller =
      modifiersAllowed && fillerHit && hits === desired.length && hits < 4;
    for (const requireCrit of canUseCrit ? [false, true] : [false]) {
      for (const requireFour of modifiersAllowed && fourInitialSubstats
        ? [false, true]
        : [false]) {
        for (const requireFiller of canUseFiller ? [false, true] : [false]) {
          let chance = 0;
          for (const outcome of draws) {
            if (countBits(outcome.mask & desiredMask) < hits) continue;
            if (requireCrit && (outcome.mask & criticalPair) !== criticalPair)
              continue;
            if (requireFiller && (outcome.mask & fillerMask) === 0) continue;
            chance += outcome.probability;
          }
          chance *=
            mainProbability *
            (requireFour ? HSR_FOUR_INITIAL_SUBSTAT_PROBABILITY : 1);
          if (chance > 0) probability = Math.min(probability, chance);
        }
      }
    }
  }
  const thresholds =
    TRIAGE_EMBRYO_THRESHOLDS[
      relic.slot === "head" || relic.slot === "hands" ? "fixed" : "variable"
    ];
  const tier =
    probability <= thresholds.prime
      ? "prime"
      : probability <= thresholds.solid
        ? "solid"
        : probability <= thresholds.filler
          ? "filler"
          : "fodder";
  probabilityCache.set(probabilityKey, { tier, probability });
  return { ...base, tier, probability };
}
