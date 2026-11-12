import type { Relic } from "@/domain/game-account/schemas";
import type { TriageResult } from "./triage";
import type { RelicDemand } from "./triageDemand";
import { TRIAGE_RESERVE_POLICY } from "./triageDropModel";
import type { RelicEmbryoQuality, RelicEmbryoTier } from "./triageQuality";

export interface RelicAllocationEdge {
  demandKey: string;
  quality: RelicEmbryoQuality;
  score: number;
  scoreKeep: boolean;
}

export interface RelicAllocationCandidate {
  relic: Relic;
  result: TriageResult;
  edges: RelicAllocationEdge[];
  hardKeep: boolean;
  doubleCrit: boolean;
  categoryConfigured: boolean;
  fallbackScore: number;
  fallbackQuality: RelicEmbryoQuality | null;
  assignedDemand?: RelicDemand;
  assignedQuality?: RelicEmbryoQuality;
}

const tierRank: Readonly<Record<RelicEmbryoTier, number>> = {
  prime: 0,
  solid: 1,
  filler: 2,
  fodder: 3,
  unknown: 4,
};

function compareQuality(
  left: RelicEmbryoQuality | null,
  right: RelicEmbryoQuality | null
): number {
  return (
    tierRank[left?.tier ?? "unknown"] - tierRank[right?.tier ?? "unknown"] ||
    (left?.probability ?? 1) - (right?.probability ?? 1) ||
    (right?.desiredHits ?? 0) - (left?.desiredHits ?? 0) ||
    (right?.optionalHits ?? 0) +
      Number(right?.fillerHit) -
      ((left?.optionalHits ?? 0) + Number(left?.fillerHit)) ||
    Number(right?.fourInitialSubstats) - Number(left?.fourInitialSubstats)
  );
}

interface RankedAllocationEdge {
  candidate: RelicAllocationCandidate;
  edge: RelicAllocationEdge;
}

function compareEdges(
  left: RankedAllocationEdge,
  right: RankedAllocationEdge
): number {
  return (
    compareQuality(left.edge.quality, right.edge.quality) ||
    right.edge.score - left.edge.score ||
    right.candidate.relic.level - left.candidate.relic.level ||
    left.candidate.relic.key.localeCompare(right.candidate.relic.key) ||
    left.edge.demandKey.localeCompare(right.edge.demandKey)
  );
}

function canAllocate(candidate: RelicAllocationCandidate): boolean {
  return (
    candidate.relic.rarity === 5 &&
    candidate.relic.locked !== null &&
    candidate.categoryConfigured
  );
}

function isReserveEdge(edge: RelicAllocationEdge): boolean {
  return (
    edge.scoreKeep ||
    edge.quality.tier === "prime" ||
    edge.quality.tier === "solid" ||
    edge.quality.tier === "filler"
  );
}

/** One physical Relic occupies at most one demand slot across alternatives. */
export function allocateRelicReserves(
  candidates: RelicAllocationCandidate[],
  demands: ReadonlyMap<string, RelicDemand>
): void {
  const originalResults = new Map(
    candidates.map((candidate) => [candidate.relic.key, candidate.result])
  );
  for (const candidate of candidates) {
    delete candidate.assignedDemand;
    delete candidate.assignedQuality;
  }
  const edges = candidates
    .filter(canAllocate)
    .flatMap((candidate) =>
      candidate.edges.filter(isReserveEdge).map((edge) => ({ candidate, edge }))
    )
    .sort(compareEdges);
  const choices = new Map<string, RelicAllocationEdge[]>();
  const exceptional = new Set<string>();
  for (const { candidate, edge } of edges) {
    if (!demands.has(edge.demandKey))
      throw new Error(`Missing Relic demand ${edge.demandKey}`);
    const options = choices.get(candidate.relic.key) ?? [];
    if (!options.some((option) => option.demandKey === edge.demandKey))
      options.push(edge);
    choices.set(candidate.relic.key, options);
    if (edge.quality.tier === "prime") exceptional.add(candidate.relic.key);
  }
  // A Prime piece remains exceptional when moving between alternative builds.
  // Do not trade its Prime evidence for a weaker edge merely to fill a quota.
  for (const key of exceptional)
    choices.set(
      key,
      choices.get(key)!.filter((edge) => edge.quality.tier === "prime")
    );

  const assignments = new Map<string, RelicAllocationEdge>();
  const occupants = new Map<string, Set<RelicAllocationCandidate>>();
  const primes = new Map<string, number>();
  const fillers = new Map<string, number>();
  const changes: {
    candidate: RelicAllocationCandidate;
    previous: RelicAllocationEdge | undefined;
  }[] = [];
  let assignmentRevision = 0;
  const searchedAtRevision = new Map<string, number>();
  function move(
    candidate: RelicAllocationCandidate,
    next: RelicAllocationEdge | undefined,
    record = true
  ): void {
    const key = candidate.relic.key;
    const previous = assignments.get(key);
    assignmentRevision += 1;
    if (record) changes.push({ candidate, previous });
    if (previous) {
      occupants.get(previous.demandKey)!.delete(candidate);
      if (exceptional.has(key))
        primes.set(
          previous.demandKey,
          (primes.get(previous.demandKey) ?? 0) - 1
        );
      if (previous.quality.tier === "filler")
        fillers.set(
          previous.demandKey,
          (fillers.get(previous.demandKey) ?? 0) - 1
        );
      assignments.delete(key);
    }
    if (!next) return;
    const group =
      occupants.get(next.demandKey) ?? new Set<RelicAllocationCandidate>();
    group.add(candidate);
    occupants.set(next.demandKey, group);
    assignments.set(key, next);
    if (exceptional.has(key))
      primes.set(next.demandKey, (primes.get(next.demandKey) ?? 0) + 1);
    if (next.quality.tier === "filler")
      fillers.set(next.demandKey, (fillers.get(next.demandKey) ?? 0) + 1);
  }
  function rollback(mark: number): void {
    while (changes.length > mark) {
      const change = changes.pop()!;
      move(change.candidate, change.previous, false);
    }
  }
  function hasRoom(
    candidate: RelicAllocationCandidate,
    edge: RelicAllocationEdge
  ): boolean {
    const used = occupants.get(edge.demandKey)?.size ?? 0;
    const capacity = demands.get(edge.demandKey)!.capacity;
    if (exceptional.has(candidate.relic.key)) {
      // Prime overflow is allowed only for Prime pieces. Moving a Prime into
      // a full group cannot silently overfill that group's ordinary reserves.
      return used < capacity || used === (primes.get(edge.demandKey) ?? 0);
    }
    return (
      used < capacity &&
      (edge.quality.tier !== "filler" ||
        (fillers.get(edge.demandKey) ?? 0) < TRIAGE_RESERVE_POLICY.fillerLimit)
    );
  }
  function place(
    candidate: RelicAllocationCandidate,
    visitingPieces: Set<string>,
    visitingDemands: Set<string>
  ): boolean {
    const key = candidate.relic.key;
    if (
      visitingPieces.has(key) ||
      searchedAtRevision.get(key) === assignmentRevision
    )
      return false;
    // A failed search in an unchanged residual assignment need not be repeated
    // through every alternative path. A move or rollback invalidates the cache.
    searchedAtRevision.set(key, assignmentRevision);
    visitingPieces.add(key);
    for (const edge of choices.get(key) ?? []) {
      const needsFillerRoom =
        edge.quality.tier === "filler" &&
        (fillers.get(edge.demandKey) ?? 0) >= TRIAGE_RESERVE_POLICY.fillerLimit;
      // Filler and total capacity are separate residual-flow gates. A valid
      // augmenting path may cross both gates of the same demand group.
      const demandGate = JSON.stringify([
        edge.demandKey,
        needsFillerRoom ? "filler" : "capacity",
      ]);
      if (
        edge.demandKey === assignments.get(key)?.demandKey ||
        visitingDemands.has(demandGate)
      )
        continue;
      const mark = changes.length;
      visitingDemands.add(demandGate);
      while (!hasRoom(candidate, edge)) {
        const needsFillerRoom =
          edge.quality.tier === "filler" &&
          (fillers.get(edge.demandKey) ?? 0) >=
            TRIAGE_RESERVE_POLICY.fillerLimit;
        const blockers = [...(occupants.get(edge.demandKey) ?? [])]
          .filter(
            (occupant) =>
              !visitingPieces.has(occupant.relic.key) &&
              (!needsFillerRoom ||
                assignments.get(occupant.relic.key)!.quality.tier === "filler")
          )
          .sort((left, right) =>
            compareEdges(
              { candidate: right, edge: assignments.get(right.relic.key)! },
              { candidate: left, edge: assignments.get(left.relic.key)! }
            )
          );
        const relocated = blockers.some((occupant) =>
          place(occupant, visitingPieces, visitingDemands)
        );
        if (!relocated) break;
      }
      visitingDemands.delete(demandGate);
      if (hasRoom(candidate, edge)) {
        move(candidate, edge);
        visitingPieces.delete(key);
        return true;
      }
      rollback(mark);
    }
    visitingPieces.delete(key);
    return false;
  }

  // Exceptional combinations are kept even above capacity, but every one
  // still consumes its assigned group's capacity before ordinary pieces.
  for (const { candidate, edge } of edges) {
    if (assignments.has(candidate.relic.key) || edge.quality.tier !== "prime")
      continue;
    move(candidate, edge, false);
  }
  const attempted = new Set<string>();
  for (const { candidate } of edges) {
    if (
      assignments.has(candidate.relic.key) ||
      attempted.has(candidate.relic.key)
    )
      continue;
    attempted.add(candidate.relic.key);
    place(candidate, new Set(), new Set());
    changes.length = 0;
  }
  for (const candidate of candidates) {
    if (candidate.relic.rarity < 5) {
      candidate.result = {
        decision: "protected",
        reasons: ["unsupported-rarity"],
      };
      continue;
    }
    if (candidate.relic.locked === null) {
      candidate.result = {
        decision: "review",
        reasons: ["lock-state-unknown"],
      };
      continue;
    }
    if (!candidate.categoryConfigured) continue;
    const edge = assignments.get(candidate.relic.key);
    if (edge) {
      candidate.assignedDemand = demands.get(edge.demandKey);
      candidate.assignedQuality = edge.quality;
      candidate.result = {
        decision: "keep",
        reasons: [
          "build-match",
          edge.quality.tier === "prime"
            ? "embryo-prime"
            : edge.quality.tier === "solid"
              ? "embryo-solid"
              : edge.quality.tier === "filler"
                ? "embryo-filler"
                : "keep-score",
        ],
      };
    }
    if (candidate.hardKeep) {
      candidate.result = originalResults.get(candidate.relic.key)!;
      continue;
    }
    if (!edge && (choices.get(candidate.relic.key)?.length ?? 0) > 0)
      candidate.result = {
        decision: "salvage-review",
        reasons: ["reserve-full"],
      };
    if (candidate.doubleCrit)
      candidate.result = { decision: "keep", reasons: ["double-crit"] };
  }
  const groups = new Map<string, RelicAllocationCandidate[]>();
  for (const candidate of candidates) {
    if (
      candidate.relic.rarity < 5 ||
      candidate.relic.locked === null ||
      !candidate.categoryConfigured
    )
      continue;
    const key = JSON.stringify([candidate.relic.setId, candidate.relic.slot]);
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const kept = group.filter(
      (candidate) => candidate.result.decision === "keep"
    ).length;
    const shortfall = Math.max(0, TRIAGE_RESERVE_POLICY.setSlotMinimum - kept);
    const remaining = group
      .filter((candidate) => candidate.result.decision !== "keep")
      .sort(
        (left, right) =>
          compareQuality(left.fallbackQuality, right.fallbackQuality) ||
          right.fallbackScore - left.fallbackScore ||
          right.relic.level - left.relic.level ||
          Number(right.relic.locked) - Number(left.relic.locked) ||
          left.relic.key.localeCompare(right.relic.key)
      );
    for (const candidate of remaining.slice(0, shortfall))
      candidate.result = { decision: "keep", reasons: ["set-reserve"] };
  }
}
