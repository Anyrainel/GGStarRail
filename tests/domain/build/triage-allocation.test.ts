import { describe, expect, it } from "vitest";
import type { ScoreProfile } from "@/domain/build/schemas";
import { scoreRelic } from "@/domain/build/scoring";
import {
  allocateRelicReserves,
  type RelicAllocationCandidate,
  type RelicAllocationEdge,
} from "@/domain/build/triageAllocation";
import type { RelicDemand } from "@/domain/build/triageDemand";
import {
  evaluateRelicEmbryo,
  type RelicEmbryoTier,
} from "@/domain/build/triageQuality";
import { decimalToAccountStat, STAT_IDS } from "@/domain/stats";
import {
  createRelicScoringContext,
  loadBuildReferences,
} from "@/services/catalog/buildReferences";
import { makeRelic } from "../../fixtures";

function edge(
  demandKey: string,
  tier: RelicEmbryoTier = "solid",
  score = 80
): RelicAllocationEdge {
  return {
    demandKey,
    quality: {
      tier,
      probability: tier === "prime" ? 0.01 : tier === "filler" ? 0.2 : 0.05,
      desiredHits: 2,
      optionalHits: 0,
      fillerHit: false,
      fourInitialSubstats: false,
    },
    score,
    scoreKeep: false,
  };
}

function candidate(
  key: string,
  edges: RelicAllocationEdge[],
  overrides: Partial<RelicAllocationCandidate> = {}
): RelicAllocationCandidate {
  return {
    relic: makeRelic({ key, setId: "110", level: 0 }),
    result: { decision: "salvage-review", reasons: ["low-score"] },
    edges,
    hardKeep: false,
    doubleCrit: false,
    categoryConfigured: true,
    fallbackScore: edges[0]?.score ?? 0,
    fallbackQuality: edges[0]?.quality ?? null,
    ...overrides,
  };
}

function demandMap(...keys: string[]): Map<string, RelicDemand> {
  return new Map(keys.map((key) => [key, { demand: 1, capacity: 3 }]));
}

function assigned(
  candidates: RelicAllocationCandidate[],
  demand: RelicDemand
): RelicAllocationCandidate[] {
  return candidates.filter((item) => item.assignedDemand === demand);
}

describe("bounded Relic reserve allocation", () => {
  it("moves shared candidates to another demand instead of rejecting private supply", () => {
    const demands = demandMap("A", "B");
    const shared = Array.from({ length: 3 }, (_, index) =>
      candidate(`shared:${index}`, [
        edge("A", "solid", 100),
        edge("B", "solid", 100),
      ])
    );
    const privateSupply = Array.from({ length: 3 }, (_, index) =>
      candidate(`private:${index}`, [edge("A")])
    );
    const candidates = [...shared, ...privateSupply];

    allocateRelicReserves(candidates, demands);

    expect(candidates.every((item) => item.result.decision === "keep")).toBe(
      true
    );
    expect(assigned(candidates, demands.get("A")!)).toEqual(privateSupply);
    expect(assigned(candidates, demands.get("B")!)).toEqual(shared);
  });

  it("gives stable assignments when input pieces, alternatives and demand maps are reordered", () => {
    function run(reverse: boolean): [string, string | undefined][] {
      const demands = demandMap(...(reverse ? ["B", "A"] : ["A", "B"]));
      const candidates = [
        ...Array.from({ length: 3 }, (_, index) =>
          candidate(`shared:${index}`, [
            edge("A", "solid", 100),
            edge("B", "solid", 100),
          ])
        ),
        ...Array.from({ length: 3 }, (_, index) =>
          candidate(`private:${index}`, [edge("A")])
        ),
      ];
      if (reverse) {
        candidates.reverse();
        for (const item of candidates) item.edges.reverse();
      }
      allocateRelicReserves(candidates, demands);
      return candidates
        .map((item): [string, string | undefined] => [
          item.relic.key,
          [...demands].find(
            ([, demand]) => demand === item.assignedDemand
          )?.[0],
        ])
        .sort(([left], [right]) => left.localeCompare(right));
    }
    expect(run(true)).toEqual(run(false));
  });

  it("prefers stronger actual rolls over enhancement level when embryo quality is equal", async () => {
    const references = await loadBuildReferences();
    const context = createRelicScoringContext(references);
    const piece = references.relicPieces.byId.get("61011");
    if (!piece) throw new Error("Five-star head reference missing");
    const profile: ScoreProfile = {
      id: "score:rank-actual-rolls",
      statWeights: { [STAT_IDS.critRate]: 1 },
      includeMainStat: false,
      mainStatWeight: 0,
      gradeThresholds: { s: 80, a: 60, b: 40, c: 20 },
    };
    function rolledPiece(
      key: string,
      level: number,
      crRolls: number,
      cdRolls: number
    ) {
      return makeRelic({
        key,
        definitionId: piece!.id,
        setId: piece!.set_id,
        level,
        mainStat: { statId: STAT_IDS.hp, value: 0 },
        substats: [
          [STAT_IDS.critRate, crRolls],
          [STAT_IDS.critDmg, cdRolls],
          [STAT_IDS.atkPercent, 1],
          [STAT_IDS.hpPercent, 1],
        ].map(([statId, rolls]) => {
          const affix = context.subAffixes.find(
            (row) =>
              row.group_id === piece!.sub_affix_group &&
              row.property_id === statId
          );
          const property = context.properties.get(String(statId));
          if (!affix || !property) throw new Error(`Missing substat ${statId}`);
          return {
            statId: String(statId),
            value: decimalToAccountStat(
              affix.roll_values.at(-1)! * Number(rolls),
              property.value_kind
            ),
          };
        }),
      });
    }
    // Both began with four lines. The +3 piece rolled CR once, while the
    // +6 piece rolled CD twice; only CR is valuable to this profile.
    const stronger = rolledPiece("stronger:+3", 3, 2, 1);
    const weaker = rolledPiece("weaker:+6", 6, 1, 3);
    const strongerQuality = evaluateRelicEmbryo(stronger, profile, context);
    const weakerQuality = evaluateRelicEmbryo(weaker, profile, context);
    expect(strongerQuality).toEqual(weakerQuality);
    expect(strongerQuality.tier).toBe("solid");
    const strongerScore = scoreRelic(stronger, profile, context).total;
    const weakerScore = scoreRelic(weaker, profile, context).total;
    expect(strongerScore).toBeGreaterThan(weakerScore);
    const strongerCandidate = candidate(
      stronger.key,
      [{ ...edge("A"), score: strongerScore, quality: strongerQuality }],
      { relic: stronger }
    );
    const weakerCandidate = candidate(
      weaker.key,
      [{ ...edge("A"), score: weakerScore, quality: weakerQuality }],
      { relic: weaker }
    );
    const anchors = ["anchor:0", "anchor:1"].map((key) =>
      candidate(key, [edge("A", "prime")], {
        relic: makeRelic({ key, setId: piece.set_id }),
      })
    );

    allocateRelicReserves(
      [...anchors, weakerCandidate, strongerCandidate],
      demandMap("A")
    );

    expect(strongerCandidate.assignedDemand).toBeDefined();
    expect(weakerCandidate.assignedDemand).toBeUndefined();
    expect(weakerCandidate.result.reasons).toContain("reserve-full");
  });

  it("updates filler counts when moving a solid piece onto a filler alternative", () => {
    const demands = demandMap("A", "B");
    const shared = Array.from({ length: 3 }, (_, index) =>
      candidate(`shared:${index}`, [
        edge("B", "solid", 100),
        edge("A", "filler", 100),
      ])
    );
    const privateSupply = Array.from({ length: 3 }, (_, index) =>
      candidate(`private:${index}`, [edge("B")])
    );
    const candidates = [...shared, ...privateSupply];

    allocateRelicReserves(candidates, demands);

    expect(assigned(candidates, demands.get("A")!)).toHaveLength(2);
    expect(assigned(candidates, demands.get("B")!)).toHaveLength(3);
    expect(candidates.filter((item) => item.assignedDemand)).toHaveLength(5);
  });

  it("can cross a demand group's filler and total-capacity gates in one augmenting path", () => {
    const demands = demandMap("A", "B", "C");
    const preferredB = edge("B", "solid", 100);
    preferredB.quality = { ...preferredB.quality, probability: 0.04 };
    const movableFiller = candidate("filler:movable", [
      edge("A", "filler", 100),
      edge("B", "filler", 100),
    ]);
    const fixedFiller = candidate("filler:fixed", [edge("A", "filler", 90)]);
    const movableSolid = candidate("solid:movable", [
      edge("A", "solid", 100),
      edge("C", "solid", 100),
    ]);
    const exchange = candidate("solid:exchange", [
      preferredB,
      edge("A", "solid", 100),
    ]);
    const incoming = candidate("filler:incoming", [edge("A", "filler", 80)]);
    const candidates = [
      movableFiller,
      fixedFiller,
      movableSolid,
      exchange,
      incoming,
      candidate("solid:fixed:0", [edge("B", "solid", 100)]),
      candidate("solid:fixed:1", [edge("B", "solid", 100)]),
    ];

    allocateRelicReserves(candidates, demands);

    expect(candidates.every((item) => item.assignedDemand)).toBe(true);
    expect(movableFiller.assignedDemand).toBe(demands.get("B"));
    expect(movableSolid.assignedDemand).toBe(demands.get("C"));
    expect(exchange.assignedDemand).toBe(demands.get("A"));
    expect(incoming.assignedQuality).toBe(incoming.edges[0].quality);
  });

  it("finishes bounded overlapping inventories without retrying every full-group permutation", () => {
    const keys = Array.from({ length: 10 }, (_, index) => `demand:${index}`);
    const demands = demandMap(...keys);
    const candidates = Array.from({ length: 180 }, (_, index) =>
      candidate(
        `piece:${index}`,
        keys.map((key) => edge(key))
      )
    );

    allocateRelicReserves(candidates, demands);

    expect(candidates.filter((item) => item.assignedDemand)).toHaveLength(30);
  });

  it("bounds score-only keeps while Prime pieces remain exceptional and consume capacity", () => {
    const demands = demandMap("A");
    const prime = [
      candidate("prime:0", [edge("A", "prime")]),
      candidate("prime:1", [edge("A", "prime")]),
    ];
    const ordinary = Array.from({ length: 6 }, (_, index) =>
      candidate(`score-only:${index}`, [
        { ...edge("A", "fodder"), scoreKeep: true },
      ])
    );
    const candidates = [...prime, ...ordinary];

    allocateRelicReserves(candidates, demands);

    expect(assigned(candidates, demands.get("A")!)).toHaveLength(3);
    expect(prime.every((item) => item.result.decision === "keep")).toBe(true);
    expect(
      ordinary.filter((item) => item.result.decision === "keep")
    ).toHaveLength(1);
    expect(
      ordinary.filter((item) => item.result.reasons.includes("reserve-full"))
    ).toHaveLength(5);
  });

  it("can move Prime overflow to another alternative to make room for ordinary supply", () => {
    const demands = demandMap("A", "B");
    const prime = Array.from({ length: 6 }, (_, index) =>
      candidate(`prime:${index}`, [edge("A", "prime"), edge("B", "prime")])
    );
    const privateSupply = Array.from({ length: 3 }, (_, index) =>
      candidate(`private:${index}`, [edge("A")])
    );
    const candidates = [...prime, ...privateSupply];

    allocateRelicReserves(candidates, demands);

    expect(assigned(candidates, demands.get("A")!)).toEqual(privateSupply);
    expect(assigned(candidates, demands.get("B")!)).toEqual(prime);
    expect(candidates.every((item) => item.result.decision === "keep")).toBe(
      true
    );
  });

  it("rolls back failed relocation paths without consuming another group's reserves", () => {
    const demands = demandMap("A", "B");
    const prime = [
      ...Array.from({ length: 3 }, (_, index) =>
        candidate(`movable:${index}`, [edge("A", "prime"), edge("B", "prime")])
      ),
      ...Array.from({ length: 3 }, (_, index) =>
        candidate(`fixed:${index}`, [edge("A", "prime")])
      ),
    ];
    const privateSupply = candidate("private", [edge("A")]);
    const candidates = [...prime, privateSupply];

    allocateRelicReserves(candidates, demands);

    expect(assigned(candidates, demands.get("A")!)).toEqual(prime);
    expect(assigned(candidates, demands.get("B")!)).toHaveLength(0);
    expect(privateSupply.assignedDemand).toBeUndefined();
    expect(privateSupply.result.reasons).toContain("reserve-full");
  });

  it("does not move Prime pieces into a full ordinary reserve and silently overfill it", () => {
    const demands = demandMap("A", "B");
    const prime = Array.from({ length: 3 }, (_, index) =>
      candidate(`prime:${index}`, [edge("A", "prime"), edge("B", "prime")])
    );
    const occupied = Array.from({ length: 3 }, (_, index) =>
      candidate(`occupied:${index}`, [edge("B", "solid", 100)])
    );
    const incoming = candidate("incoming", [edge("A", "solid", 80)]);
    const candidates = [...prime, ...occupied, incoming];

    allocateRelicReserves(candidates, demands);

    expect(assigned(candidates, demands.get("A")!)).toEqual(prime);
    expect(assigned(candidates, demands.get("B")!)).toEqual(occupied);
    expect(incoming.assignedDemand).toBeUndefined();
  });

  it("preserves the original protection reason even when another protection setting is disabled", () => {
    const demands = demandMap("A");
    const originalResult = {
      decision: "keep" as const,
      reasons: ["locked" as const],
    };
    const protectedPiece = candidate("protected", [edge("A", "solid", 20)], {
      relic: makeRelic({
        key: "protected",
        setId: "110",
        level: 0,
        locked: true,
        equippedCharacterKey: "character:1",
      }),
      result: originalResult,
      hardKeep: true,
      doubleCrit: true,
    });
    const candidates = [
      ...Array.from({ length: 3 }, (_, index) =>
        candidate(`ordinary:${index}`, [edge("A", "solid", 100)])
      ),
      protectedPiece,
    ];

    allocateRelicReserves(candidates, demands);

    expect(protectedPiece.result).toBe(originalResult);
    expect(protectedPiece.result.reasons).toEqual(["locked"]);
  });

  it("never promotes unknown-lock or lower-rarity pieces despite exceptional matching edges", () => {
    const demands = demandMap("A");
    const unknown = candidate("unknown", [edge("A", "prime")], {
      relic: makeRelic({
        key: "unknown",
        locked: null,
        equippedCharacterKey: "character:1",
      }),
      result: { decision: "keep", reasons: ["equipped"] },
      hardKeep: true,
      doubleCrit: true,
    });
    const fourStar = candidate("four-star", [edge("A", "prime")], {
      relic: makeRelic({ key: "four-star", rarity: 4 }),
      result: { decision: "keep", reasons: ["keep-score"] },
      doubleCrit: true,
    });

    allocateRelicReserves([unknown, fourStar], demands);

    expect(unknown.result).toEqual({
      decision: "review",
      reasons: ["lock-state-unknown"],
    });
    expect(fourStar.result).toEqual({
      decision: "protected",
      reasons: ["unsupported-rarity"],
    });
    expect(unknown.assignedDemand).toBeUndefined();
    expect(fourStar.assignedDemand).toBeUndefined();
  });

  it("keeps only the three best pieces of an unmatched set/slot without using demand capacity", () => {
    const candidates = Array.from({ length: 5 }, (_, index) =>
      candidate(`unmatched:${index}`, [], {
        fallbackScore: index,
      })
    );

    allocateRelicReserves(candidates, new Map());

    expect(
      candidates
        .filter((item) => item.result.decision === "keep")
        .map((item) => item.relic.key)
    ).toEqual(["unmatched:2", "unmatched:3", "unmatched:4"]);
    expect(candidates.every((item) => item.assignedDemand === undefined)).toBe(
      true
    );
  });

  it("matches the exact feasible assignment count on small overlapping solid/filler inventories", () => {
    let seed = 104729;
    function random(): number {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    }
    function maximumCount(
      items: RelicAllocationCandidate[],
      demands: Map<string, RelicDemand>
    ): number {
      const used = new Map<string, number>();
      const fillers = new Map<string, number>();
      let best = 0;
      function search(index: number, count: number): void {
        if (count + items.length - index <= best) return;
        if (index === items.length) {
          best = count;
          return;
        }
        for (const option of items[index].edges) {
          const previous = used.get(option.demandKey) ?? 0;
          const previousFillers = fillers.get(option.demandKey) ?? 0;
          const filler = option.quality.tier === "filler";
          if (
            previous >= demands.get(option.demandKey)!.capacity ||
            (filler && previousFillers >= 2)
          )
            continue;
          used.set(option.demandKey, previous + 1);
          fillers.set(option.demandKey, previousFillers + Number(filler));
          search(index + 1, count + 1);
          used.set(option.demandKey, previous);
          fillers.set(option.demandKey, previousFillers);
        }
        search(index + 1, count);
      }
      search(0, 0);
      return best;
    }
    for (let sample = 0; sample < 60; sample += 1) {
      const demands = demandMap("A", "B", "C");
      const candidates = Array.from({ length: 7 }, (_, index) =>
        candidate(
          `piece:${index}`,
          [...demands.keys()]
            .filter(() => random() > 0.35)
            .map((key) =>
              edge(
                key,
                random() > 0.5 ? "solid" : "filler",
                Math.floor(random() * 100)
              )
            )
        )
      );
      const feasible = maximumCount(candidates, demands);

      allocateRelicReserves(candidates, demands);

      expect(
        candidates.filter((item) => item.assignedDemand).length,
        `sample ${sample}`
      ).toBe(feasible);
      for (const demand of demands.values()) {
        const members = assigned(candidates, demand);
        expect(members.length).toBeLessThanOrEqual(demand.capacity);
        expect(
          members.filter((item) =>
            item.result.reasons.includes("embryo-filler")
          ).length
        ).toBeLessThanOrEqual(2);
      }
    }
  });
});
