import type { RelicSlot } from "@/domain/game-account/schemas";
import { relicCategory } from "@/domain/game-account/schemas";
import { RELIC_SLOT_BY_CATALOG_SLOT } from "@/domain/stats";
import { buildMainStats } from "./configuration";
import type { BuildConfiguration, ScoreProfile } from "./schemas";
import {
  HSR_SUBSTAT_DROP_WEIGHTS,
  TRIAGE_RESERVE_POLICY,
} from "./triageDropModel";

export interface RelicDemandRule {
  key: string;
  build: BuildConfiguration;
  profile: ScoreProfile;
  setId: string;
  slot: RelicSlot;
  mainStatId: string;
  share: number;
}

export interface RelicDemand {
  demand: number;
  capacity: number;
}

export function createRelicDemand(
  builds: readonly BuildConfiguration[],
  profiles: readonly ScoreProfile[]
): { rules: RelicDemandRule[]; demands: ReadonlyMap<string, RelicDemand> } {
  const profilesById = new Map(
    profiles.map((profile) => [profile.id, profile])
  );
  const rules: RelicDemandRule[] = [];
  const shares = new Map<string, Map<string, number>>();
  for (const build of builds) {
    const profile = profilesById.get(build.scoreProfileId);
    if (!profile)
      throw new Error(`Missing Score Profile ${build.scoreProfileId}`);
    const sets =
      build.category === "planar"
        ? [{ setId: build.planarSetId, source: "planar", share: 1 }]
        : build.cavern.mode === "four-piece"
          ? [{ setId: build.cavern.setId, source: "four-piece", share: 1 }]
          : build.cavern.setIds.map((setId) => ({
              setId,
              source: "two-piece",
              share: 0.5,
            }));
    for (const slot of Object.values(RELIC_SLOT_BY_CATALOG_SLOT)) {
      if (relicCategory(slot) !== build.category) continue;
      const mains = [...new Set(buildMainStats(build, slot))];
      for (const mainStatId of mains) {
        const desired = Object.entries(profile.statWeights)
          .filter(
            ([stat, weight]) =>
              stat !== mainStatId &&
              weight >= 0.5 &&
              HSR_SUBSTAT_DROP_WEIGHTS[stat] !== undefined
          )
          .map(([stat]) => stat)
          .sort();
        for (const set of sets) {
          const key = JSON.stringify([
            set.source,
            set.setId,
            slot,
            mainStatId,
            desired,
          ]);
          const share = set.share / mains.length;
          rules.push({
            key,
            build,
            profile,
            setId: set.setId,
            slot,
            mainStatId,
            share,
          });
          let characters = shares.get(key);
          if (!characters) {
            characters = new Map();
            shares.set(key, characters);
          }
          // Alternative cards are choices for the same Character, not another
          // physical wearer. Sum fractional alternatives only after deduplication.
          characters.set(
            build.characterDefinitionId,
            Math.max(characters.get(build.characterDefinitionId) ?? 0, share)
          );
        }
      }
    }
  }
  const demands = new Map<string, RelicDemand>();
  for (const [key, characters] of shares) {
    const demand = Math.ceil(
      [...characters.values()].reduce((sum, share) => sum + share, 0) - 1e-9
    );
    demands.set(key, {
      demand,
      capacity: Math.min(
        demand * TRIAGE_RESERVE_POLICY.maximumDemandMultiplier,
        demand + TRIAGE_RESERVE_POLICY.demandMargin
      ),
    });
  }
  return { rules, demands };
}
