import type {
  AccountSnapshot,
  Relic,
  RelicCategory,
  RelicSlot,
} from "@/domain/game-account/schemas";
import { relicCategory } from "@/domain/game-account/schemas";
import { STAT_IDS } from "@/domain/stats";
import {
  type BuildRelicFilter,
  deriveBuildFilters,
  evaluateBuildFilter,
  isBuildRelicEligible,
} from "./filters";
import type { BuildConfiguration, ScoreProfile, TriageRules } from "./schemas";
import {
  type RelicScore,
  type RelicScoringContext,
  scoreRelic,
} from "./scoring";
import { type TriageResult, triageRelic } from "./triage";
import {
  allocateRelicReserves,
  type RelicAllocationCandidate,
} from "./triageAllocation";
import { selectAccountTriageBuilds } from "./triageBuildSelection";
import { createRelicDemand } from "./triageDemand";
import {
  evaluateRelicEmbryo,
  hasFourInitialSubstats,
  type RelicEmbryoQuality,
} from "./triageQuality";

export const BUILD_SLOT_ORDER: readonly RelicSlot[] = [
  "head",
  "hands",
  "body",
  "feet",
  "planarSphere",
  "linkRope",
];

export function buildSlots(build: BuildConfiguration): readonly RelicSlot[] {
  return BUILD_SLOT_ORDER.filter(
    (slot) => relicCategory(slot) === build.category
  );
}

const CAVERN_SLOTS = BUILD_SLOT_ORDER.slice(0, 4);
const PLANAR_SLOTS = BUILD_SLOT_ORDER.slice(4);

export interface ScoredRelic {
  relic: Relic;
  score: RelicScore;
}

export interface BuildLoadoutResult {
  buildId: string;
  selected: Partial<Record<RelicSlot, ScoredRelic>>;
  missingSlots: readonly RelicSlot[];
  averageScore: number | null;
  complete: boolean;
}

export interface EquippedBuildResult extends BuildLoadoutResult {
  characterKey: string | null;
  cavernSetComplete: boolean;
  planarSetComplete: boolean;
  mainStatsComplete: boolean;
  filterCriteriaComplete: boolean;
}

export interface RelicTriageEvaluation {
  relic: Relic;
  score: number;
  grade: RelicScore["grade"];
  matchingBuildIds: readonly string[];
  result: TriageResult;
  embryo?: RelicEmbryoQuality;
  reserve?: { demand: number; capacity: number };
}

export interface AccountTriageSummary {
  total: number;
  decisions: Record<TriageResult["decision"], number>;
  categories: Record<RelicCategory, number>;
}

const TRIAGE_DECISION_ORDER: Record<TriageResult["decision"], number> = {
  protected: 0,
  keep: 1,
  review: 2,
  "salvage-review": 3,
};

function round(value: number): number {
  return Number(value.toFixed(2));
}

function averageSelected(
  selected: Partial<Record<RelicSlot, ScoredRelic>>
): number | null {
  const values = Object.values(selected).map(({ score }) => score.total);
  if (values.length === 0) return null;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function bestCandidate(
  relics: readonly Relic[],
  filter: BuildRelicFilter,
  setId: string,
  build: BuildConfiguration,
  profile: ScoreProfile,
  context: RelicScoringContext
): ScoredRelic | undefined {
  return relics
    .filter(
      (relic) =>
        relic.slot === filter.slot &&
        relic.setId === setId &&
        filter.mainStatIds.includes(relic.mainStat.statId)
    )
    .map((relic) => ({
      relic,
      score: scoreRelic(relic, profile, context, build),
    }))
    .filter(
      ({ relic, score }) =>
        score.grade !== null &&
        evaluateBuildFilter(relic, filter, score.total).matches
    )
    .sort(
      (left, right) =>
        right.score.total - left.score.total ||
        left.relic.key.localeCompare(right.relic.key)
    )[0];
}

function selectForAssignment(
  relics: readonly Relic[],
  filters: readonly BuildRelicFilter[],
  assignment: ReadonlyMap<RelicSlot, string>,
  build: BuildConfiguration,
  profile: ScoreProfile,
  context: RelicScoringContext
): Partial<Record<RelicSlot, ScoredRelic>> {
  const selected: Partial<Record<RelicSlot, ScoredRelic>> = {};
  for (const filter of filters) {
    const setId = assignment.get(filter.slot);
    if (!setId) continue;
    const candidate = bestCandidate(
      relics,
      filter,
      setId,
      build,
      profile,
      context
    );
    if (candidate) selected[filter.slot] = candidate;
  }
  return selected;
}

function assignmentScore(
  selected: Partial<Record<RelicSlot, ScoredRelic>>
): [number, number] {
  const pieces = Object.values(selected);
  return [
    pieces.length,
    pieces.reduce((sum, candidate) => sum + candidate.score.total, 0),
  ];
}

function twoPlusTwoAssignments(
  slots: readonly RelicSlot[],
  firstSetId: string,
  secondSetId: string
): ReadonlyMap<RelicSlot, string>[] {
  const assignments: ReadonlyMap<RelicSlot, string>[] = [];
  for (let first = 0; first < slots.length; first += 1) {
    for (let second = first + 1; second < slots.length; second += 1) {
      assignments.push(
        new Map(
          slots.map((slot, index) => [
            slot,
            index === first || index === second ? firstSetId : secondSetId,
          ])
        )
      );
    }
  }
  return assignments;
}

export function recommendBuildLoadout(
  account: AccountSnapshot,
  build: BuildConfiguration,
  profile: ScoreProfile,
  context: RelicScoringContext
): BuildLoadoutResult {
  const filters = deriveBuildFilters(build, profile);
  const cavernFilters = filters.filter((filter) =>
    CAVERN_SLOTS.includes(filter.slot)
  );
  const planarFilters = filters.filter((filter) =>
    PLANAR_SLOTS.includes(filter.slot)
  );
  const cavernPlan = build.category === "cavern" ? build.cavern : null;
  const cavernAssignments = !cavernPlan
    ? []
    : cavernPlan.mode === "four-piece"
      ? [new Map(CAVERN_SLOTS.map((slot) => [slot, cavernPlan.setId]))]
      : twoPlusTwoAssignments(
          CAVERN_SLOTS,
          cavernPlan.setIds[0],
          cavernPlan.setIds[1]
        );
  const selectedCavern = cavernAssignments
    .map((assignment) =>
      selectForAssignment(
        account.relics,
        cavernFilters,
        assignment,
        build,
        profile,
        context
      )
    )
    .sort((left, right) => {
      const [leftCount, leftScore] = assignmentScore(left);
      const [rightCount, rightScore] = assignmentScore(right);
      return rightCount - leftCount || rightScore - leftScore;
    })[0];
  const selectedPlanar =
    build.category === "planar"
      ? selectForAssignment(
          account.relics,
          planarFilters,
          new Map(PLANAR_SLOTS.map((slot) => [slot, build.planarSetId])),
          build,
          profile,
          context
        )
      : {};
  const selected = { ...selectedCavern, ...selectedPlanar };
  const missingSlots = buildSlots(build).filter((slot) => !selected[slot]);
  return {
    buildId: build.id,
    selected,
    missingSlots,
    averageScore: averageSelected(selected),
    complete: missingSlots.length === 0,
  };
}

function setPlanComplete(
  relics: readonly Relic[],
  build: BuildConfiguration,
  kind: "cavern" | "planar"
): boolean {
  if (build.category !== kind) return true;
  const relevant = relics.filter((relic) =>
    kind === "planar"
      ? PLANAR_SLOTS.includes(relic.slot)
      : CAVERN_SLOTS.includes(relic.slot)
  );
  if (build.category === "planar") {
    return (
      relevant.filter((relic) => relic.setId === build.planarSetId).length >= 2
    );
  }
  const cavernPlan = build.cavern;
  if (cavernPlan.mode === "four-piece") {
    return (
      relevant.filter((relic) => relic.setId === cavernPlan.setId).length >= 4
    );
  }
  return cavernPlan.setIds.every(
    (setId) => relevant.filter((relic) => relic.setId === setId).length >= 2
  );
}

export function evaluateEquippedBuild(
  account: AccountSnapshot,
  build: BuildConfiguration,
  profile: ScoreProfile,
  context: RelicScoringContext
): EquippedBuildResult {
  const filters = deriveBuildFilters(build, profile);
  const character = account.characters.find(
    (candidate) => candidate.definitionId === build.characterDefinitionId
  );
  const equipped = character
    ? account.relics.filter(
        (relic) =>
          isBuildRelicEligible(relic) &&
          relic.equippedCharacterKey === character.key
      )
    : [];
  const selected: Partial<Record<RelicSlot, ScoredRelic>> = {};
  for (const relic of equipped.filter(
    (relic) => relicCategory(relic.slot) === build.category
  )) {
    selected[relic.slot] = {
      relic,
      score: scoreRelic(relic, profile, context, build),
    };
  }
  const missingSlots = buildSlots(build).filter((slot) => !selected[slot]);
  const filterCriteriaComplete =
    missingSlots.length === 0 &&
    filters.every((filter) => {
      const equippedRelic = selected[filter.slot];
      return (
        equippedRelic !== undefined &&
        evaluateBuildFilter(
          equippedRelic.relic,
          filter,
          equippedRelic.score.total
        ).matches
      );
    });
  return {
    buildId: build.id,
    characterKey: character?.key ?? null,
    selected,
    missingSlots,
    averageScore: averageSelected(selected),
    complete: missingSlots.length === 0,
    cavernSetComplete: setPlanComplete(equipped, build, "cavern"),
    planarSetComplete: setPlanComplete(equipped, build, "planar"),
    mainStatsComplete: Object.values(selected).every(
      ({ score }) => score.mainStatAccepted
    ),
    filterCriteriaComplete,
  };
}

function canDevelopForFilter(
  relic: Relic,
  filter: BuildRelicFilter,
  context: RelicScoringContext
): boolean {
  const piece = context.relicPieces.get(relic.definitionId);
  if (!piece)
    throw new Error(`Missing triage reference for Relic ${relic.definitionId}`);
  const remaining =
    Math.floor(piece.max_level / 3) - Math.floor(relic.level / 3);
  if (remaining <= 0) return false;
  const current = new Set(relic.substats.map(({ statId }) => statId));
  const available = new Set(
    context.subAffixes
      .filter(
        (affix) =>
          affix.group_id === piece.sub_affix_group &&
          affix.property_id !== relic.mainStat.statId
      )
      .map((affix) => affix.property_id)
  );
  const desired = filter.weightedStatIds.filter((statId) =>
    available.has(statId)
  );
  const existing = desired.filter((statId) => current.has(statId)).length;
  const openLines = Math.min(remaining, Math.max(0, 4 - current.size));
  const possibleDesired = Math.min(openLines, desired.length - existing);
  const required = Math.min(
    filter.minimumDesiredStats,
    filter.weightedStatIds.filter((statId) => statId !== relic.mainStat.statId)
      .length
  );
  const mustHave = filter.mustHaveStatIds.filter(
    (statId) => statId !== relic.mainStat.statId
  );
  return (
    existing + possibleDesired >= required &&
    (mustHave.length === 0 ||
      mustHave.some(
        (statId) =>
          current.has(statId) || (openLines > 0 && available.has(statId))
      ))
  );
}

export function evaluateAccountTriage(
  account: AccountSnapshot,
  builds: readonly BuildConfiguration[],
  profiles: readonly ScoreProfile[],
  rules: TriageRules,
  context: RelicScoringContext
): RelicTriageEvaluation[] {
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const selectedBuilds = selectAccountTriageBuilds(account, builds);
  const demand = createRelicDemand(selectedBuilds, profiles);
  const buildInputs = selectedBuilds.map((build) => {
    const profile = profileById.get(build.scoreProfileId);
    if (!profile)
      throw new Error(`Missing Score Profile ${build.scoreProfileId}`);
    return { build, profile, filters: deriveBuildFilters(build, profile) };
  });
  const rows: {
    evaluation: RelicTriageEvaluation;
    allocation: RelicAllocationCandidate;
  }[] = account.relics.map((relic) => {
    if (relic.rarity < 5) {
      const result: TriageResult = {
        decision: "protected",
        reasons: ["unsupported-rarity"],
      };
      return {
        evaluation: {
          relic,
          score: 0,
          grade: null,
          matchingBuildIds: [],
          result,
        },
        allocation: {
          relic,
          result,
          edges: [],
          hardKeep: false,
          doubleCrit: false,
          categoryConfigured: false,
          fallbackScore: 0,
          fallbackQuality: null,
        },
      };
    }
    const category = relicCategory(relic.slot);
    const categoryBuilds = buildInputs.filter(
      ({ build }) => build.category === category
    );
    const scored = categoryBuilds.map(({ build, profile, filters }) => ({
      build,
      profile,
      filters,
      score: scoreRelic(relic, profile, context, build),
      quality: evaluateRelicEmbryo(relic, profile, context),
    }));
    const scoredByBuild = new Map(
      scored.map((entry) => [entry.build.id, entry])
    );
    const matchedRules = demand.rules.filter(
      (rule) =>
        rule.setId === relic.setId &&
        rule.slot === relic.slot &&
        rule.mainStatId === relic.mainStat.statId
    );
    let upgradePotential = false;
    for (const rule of matchedRules) {
      const input = scoredByBuild.get(rule.build.id)!;
      const filter = input.filters.find(
        (candidate) => candidate.slot === relic.slot
      );
      if (filter && canDevelopForFilter(relic, filter, context))
        upgradePotential = true;
    }
    const matches = [...new Set(matchedRules.map((rule) => rule.build.id))].map(
      (id) => scoredByBuild.get(id)!
    );
    const best = [...matches].sort(
      (left, right) =>
        right.score.total - left.score.total ||
        left.build.id.localeCompare(right.build.id)
    )[0];
    let result = triageRelic(
      {
        score: best?.score.total ?? 0,
        locked: relic.locked,
        equipped: Boolean(relic.equippedCharacterKey),
        configuredBuildCount: categoryBuilds.length,
        matchingBuildCount: matches.length,
        upgradePotential,
      },
      rules
    );
    if (
      result.decision === "salvage-review" &&
      matches.some((entry) => entry.quality.tier === "unknown")
    )
      result = { decision: "review", reasons: ["probability-unavailable"] };
    const fallback = [...scored].sort(
      (left, right) =>
        right.score.total - left.score.total ||
        left.build.id.localeCompare(right.build.id)
    )[0];
    const fourInitial = hasFourInitialSubstats(relic, context);
    const doubleCrit =
      fourInitial &&
      relic.substats.some((stat) => stat.statId === STAT_IDS.critRate) &&
      relic.substats.some((stat) => stat.statId === STAT_IDS.critDmg);
    const evaluation: RelicTriageEvaluation = {
      relic,
      score: best?.score.total ?? 0,
      grade: best?.score.grade ?? null,
      matchingBuildIds: matches.map(({ build }) => build.id),
      result,
      ...(best ? { embryo: best.quality } : {}),
    };
    return {
      evaluation,
      allocation: {
        relic,
        result,
        edges: matchedRules.map((rule) => {
          const input = scoredByBuild.get(rule.build.id)!;
          return {
            demandKey: rule.key,
            quality: input.quality,
            score: input.score.total,
            scoreKeep: input.score.total >= rules.keepScoreAtLeast,
          };
        }),
        hardKeep:
          (rules.protectLocked && relic.locked === true) ||
          (rules.protectEquipped && Boolean(relic.equippedCharacterKey)),
        doubleCrit,
        categoryConfigured: categoryBuilds.length > 0,
        fallbackScore: fallback?.score.total ?? 0,
        fallbackQuality: fallback?.quality ?? null,
      },
    };
  });
  allocateRelicReserves(
    rows.map((row) => row.allocation),
    demand.demands
  );
  return rows
    .map(({ evaluation, allocation }) => ({
      ...evaluation,
      result: allocation.result,
      ...(allocation.assignedQuality
        ? { embryo: allocation.assignedQuality }
        : {}),
      ...(allocation.assignedDemand
        ? { reserve: allocation.assignedDemand }
        : {}),
    }))
    .sort(
      (left, right) =>
        TRIAGE_DECISION_ORDER[left.result.decision] -
          TRIAGE_DECISION_ORDER[right.result.decision] ||
        right.score - left.score ||
        left.relic.key.localeCompare(right.relic.key)
    );
}

export function summarizeAccountTriage(
  evaluations: readonly RelicTriageEvaluation[]
): AccountTriageSummary {
  const summary: AccountTriageSummary = {
    total: evaluations.length,
    decisions: { keep: 0, review: 0, "salvage-review": 0, protected: 0 },
    categories: { cavern: 0, planar: 0 },
  };
  for (const evaluation of evaluations) {
    summary.decisions[evaluation.result.decision] += 1;
    summary.categories[relicCategory(evaluation.relic.slot)] += 1;
  }
  return summary;
}

export function enumerateBuildSetAssignments(
  build: BuildConfiguration
): ReadonlyMap<RelicSlot, string>[] {
  const slots = buildSlots(build);
  if (build.category === "planar")
    return [new Map(slots.map((slot) => [slot, build.planarSetId]))];
  const plan = build.cavern;
  if (plan.mode === "four-piece")
    return [new Map(slots.map((slot) => [slot, plan.setId]))];
  const result: ReadonlyMap<RelicSlot, string>[] = [];
  for (let first = 0; first < slots.length; first += 1) {
    for (let second = first + 1; second < slots.length; second += 1) {
      result.push(
        new Map(
          slots.map((slot, index) => [
            slot,
            plan.setIds[index === first || index === second ? 0 : 1],
          ])
        )
      );
    }
  }
  return result;
}
