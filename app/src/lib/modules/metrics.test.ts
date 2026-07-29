import { describe, it, expect } from "vitest";
import {
  aiMentionRate,
  avgRank,
  top3WhenMentioned,
  top3Coverage,
  officialCiteRate,
  sentimentDist,
  sov,
  geoScore,
  relativeMentionGap,
  sourceGap,
  matrixCell,
  mindwordState,
  ice,
  lostDemand,
  domainOccupancy,
  retentionRate,
  pearson,
  laggedPearson,
  bsrDelta,
  kolConcentration,
  funnelLayerAppearance,
  type AnswerAnnotation,
} from "./metrics";

const ans = (o: Partial<AnswerAnnotation> = {}): AnswerAnnotation => ({
  questionId: "q1",
  engine: "perplexity",
  mentioned: false,
  rank: null,
  officialCited: false,
  sentiment: null,
  brandsRanked: [],
  citedDomains: [],
  valid: true,
  ...o,
});

describe("denominators exclude invalid answers", () => {
  it("ai_mention_rate ignores failed collections", () => {
    const rows = [
      ans({ mentioned: true }),
      ans({ mentioned: false }),
      ans({ mentioned: false, valid: false }), // collector failed
    ];
    // 1 of 2 valid, not 1 of 3
    expect(aiMentionRate(rows)).toBe(0.5);
  });

  it("returns null rather than 0 when there is no data", () => {
    expect(aiMentionRate([])).toBeNull();
    expect(aiMentionRate([ans({ valid: false })])).toBeNull();
  });
});

describe("rank metrics", () => {
  it("avg_rank averages only mentioned+ranked rows", () => {
    const rows = [
      ans({ mentioned: true, rank: 1 }),
      ans({ mentioned: true, rank: 5 }),
      ans({ mentioned: true, rank: null }), // mentioned but unranked
      ans({ mentioned: false }),
    ];
    expect(avgRank(rows)).toBe(3);
  });

  it("distinguishes top3_when_mentioned from top3_coverage", () => {
    const rows = [
      ans({ mentioned: true, rank: 2 }),
      ans({ mentioned: true, rank: 7 }),
      ans({ mentioned: false }),
      ans({ mentioned: false }),
    ];
    // of 2 mentioned, 1 is top3
    expect(top3WhenMentioned(rows)).toBe(0.5);
    // of 4 valid, 1 is top3
    expect(top3Coverage(rows)).toBe(0.25);
  });

  it("avg_rank is null when brand never ranked", () => {
    expect(avgRank([ans({ mentioned: false }), ans({ mentioned: false })])).toBeNull();
  });
});

describe("official_cite_rate", () => {
  it("counts an answer once regardless of how many official URLs it cites", () => {
    const rows = [
      ans({ officialCited: true, citedDomains: ["brand.com", "us.brand.com"] }),
      ans({ officialCited: false }),
    ];
    expect(officialCiteRate(rows)).toBe(0.5);
  });
});

describe("sentiment_dist", () => {
  it("is computed only over answers that mention the brand", () => {
    const rows = [
      ans({ mentioned: true, sentiment: "pos" }),
      ans({ mentioned: true, sentiment: "neg" }),
      ans({ mentioned: false, sentiment: "pos" }), // must not count
    ];
    expect(sentimentDist(rows)).toEqual({ pos: 0.5, neu: 0, neg: 0.5 });
  });

  it("is null when the brand is never mentioned", () => {
    expect(sentimentDist([ans({ mentioned: false })])).toBeNull();
  });
});

describe("sov is limited to the configured universe", () => {
  it("ignores brands outside brand+competitors", () => {
    const rows = [
      ans({ brandsRanked: ["Aurora", "Vega", "SomeRandomBrand"] }),
      ans({ brandsRanked: ["Vega"] }),
    ];
    // universe hits: Aurora 1, Vega 2 => 1/3
    expect(sov(rows, "Aurora", ["Vega"])).toBeCloseTo(1 / 3);
  });

  it("is case-insensitive", () => {
    const rows = [ans({ brandsRanked: ["aurora", "VEGA"] })];
    expect(sov(rows, "Aurora", ["Vega"])).toBe(0.5);
  });

  it("is null when no known brand appears", () => {
    expect(sov([ans({ brandsRanked: ["Nobody"] })], "Aurora", ["Vega"])).toBeNull();
  });
});

describe("geo_score", () => {
  const weights = { appearance: 40, rank: 25, sov: 20, official_cited: 15 };

  it("awards a perfect score for total dominance", () => {
    const rows = [
      ans({ mentioned: true, rank: 1, officialCited: true, brandsRanked: ["Aurora"] }),
      ans({ mentioned: true, rank: 1, officialCited: true, brandsRanked: ["Aurora"] }),
    ];
    const s = geoScore(rows, { brandName: "Aurora", competitorNames: ["Vega"], weights });
    expect(s.total).toBeCloseTo(100);
  });

  it("scores zero when the brand is entirely absent", () => {
    const rows = [ans({ mentioned: false, brandsRanked: ["Vega"] })];
    const s = geoScore(rows, { brandName: "Aurora", competitorNames: ["Vega"], weights });
    expect(s.total).toBe(0);
    expect(s.rankScore).toBe(0);
  });

  it("caps each component at its configured weight", () => {
    const rows = [ans({ mentioned: true, rank: 1, officialCited: true, brandsRanked: ["Aurora"] })];
    const s = geoScore(rows, { brandName: "Aurora", competitorNames: [], weights });
    expect(s.appearanceScore).toBeLessThanOrEqual(40);
    expect(s.rankScore).toBeLessThanOrEqual(25);
    expect(s.sovScore).toBeLessThanOrEqual(20);
    expect(s.officialScore).toBeLessThanOrEqual(15);
  });

  it("gives no rank credit at the worst rank", () => {
    const rows = [ans({ mentioned: true, rank: 10, brandsRanked: ["Aurora"] })];
    const s = geoScore(rows, {
      brandName: "Aurora",
      competitorNames: [],
      weights,
      maxRank: 10,
    });
    expect(s.rankScore).toBeCloseTo(0);
  });

  it("respects custom weights", () => {
    const rows = [ans({ mentioned: true, rank: 1, officialCited: true, brandsRanked: ["Aurora"] })];
    const s = geoScore(rows, {
      brandName: "Aurora",
      competitorNames: [],
      weights: { appearance: 100, rank: 0, sov: 0, official_cited: 0 },
    });
    expect(s.total).toBeCloseTo(100);
    expect(s.rankScore).toBe(0);
  });
});

describe("relative_mention_gap", () => {
  it("is positive in ppt when the competitor leads", () => {
    expect(relativeMentionGap(0.2, 0.5)).toBeCloseTo(30);
  });
  it("is null if either side is unmeasured", () => {
    expect(relativeMentionGap(null, 0.5)).toBeNull();
  });
});

describe("source_gap", () => {
  it("scores a domain only where the brand is absent", () => {
    const rows = [
      ans({ mentioned: false, citedDomains: ["rtings.com"] }),
      ans({ mentioned: false, citedDomains: ["rtings.com"] }),
      ans({ mentioned: true, citedDomains: ["cnet.com"] }),
    ];
    const gaps = sourceGap(rows, ["brand.com"]);
    const rtings = gaps.find((g) => g.domain === "rtings.com")!;
    const cnet = gaps.find((g) => g.domain === "cnet.com")!;
    expect(rtings.score).toBe(2);
    expect(rtings.brandAbsent).toBe(true);
    expect(cnet.score).toBe(0); // brand present there — not a gap
  });

  it("excludes the brand's own domains and normalises www", () => {
    const rows = [ans({ mentioned: false, citedDomains: ["www.brand.com", "rtings.com"] })];
    const gaps = sourceGap(rows, ["brand.com"]);
    expect(gaps.map((g) => g.domain)).toEqual(["rtings.com"]);
  });

  it("sorts highest-gap first", () => {
    const rows = [
      ans({ mentioned: false, citedDomains: ["a.com", "b.com", "b.com"] }),
      ans({ mentioned: false, citedDomains: ["b.com"] }),
    ];
    expect(sourceGap(rows, [])[0].domain).toBe("b.com");
  });
});

describe("matrix_cell", () => {
  it("maps rank to full/part and absence to none", () => {
    expect(matrixCell(ans({ mentioned: true, rank: 2 }))).toBe("full");
    expect(matrixCell(ans({ mentioned: true, rank: 8 }))).toBe("part");
    expect(matrixCell(ans({ mentioned: true, rank: null }))).toBe("part");
    expect(matrixCell(ans({ mentioned: false }))).toBe("none");
  });

  it("returns undefined (未采集) for missing or failed rows — never 'none'", () => {
    expect(matrixCell(undefined)).toBeUndefined();
    expect(matrixCell(ans({ valid: false }))).toBeUndefined();
  });
});

describe("mindword_state thresholds", () => {
  it("maps the four states at their exact boundaries", () => {
    expect(mindwordState(1)).toBe("承接");
    expect(mindwordState(0.99)).toBe("局部");
    expect(mindwordState(0.5)).toBe("局部");
    expect(mindwordState(0.49)).toBe("部分");
    expect(mindwordState(0.01)).toBe("部分");
    expect(mindwordState(0)).toBe("零");
    expect(mindwordState(null)).toBeNull();
  });
});

describe("funnel_layer_appearance", () => {
  it("computes per-layer rates without merging layers", () => {
    const layerOf = (q: string) => (q === "q1" ? "purchase" : "pain_point");
    const rows = [
      ans({ questionId: "q1", mentioned: true }),
      ans({ questionId: "q1", mentioned: false }),
      ans({ questionId: "q2", mentioned: false }),
    ];
    expect(funnelLayerAppearance(rows, layerOf)).toEqual({ purchase: 0.5, pain_point: 0 });
  });
});

describe("ice", () => {
  it("applies the sqrt-volume formula", () => {
    // sqrt(10000)=100 * 0.8 * 1.2 * 0.5 = 48
    expect(ice({ monthlyVolume: 10000, uspRelevance: 0.8, intentWeight: 1.2, attackability: 0.5 })).toBeCloseTo(48);
  });

  it("returns null for unknown volume rather than assuming zero", () => {
    expect(ice({ monthlyVolume: null, uspRelevance: 1, intentWeight: 1, attackability: 1 })).toBeNull();
  });
});

describe("lost_demand", () => {
  it("sums only unranked keywords", () => {
    const r = lostDemand([
      { monthlyVolume: 1000, brandRanked: false },
      { monthlyVolume: 500, brandRanked: true },
    ]);
    expect(r.value).toBe(1000);
    expect(r.confidence).toBe("measured");
  });

  it("degrades to estimated when any volume is unknown", () => {
    const r = lostDemand([
      { monthlyVolume: 1000, brandRanked: false },
      { monthlyVolume: null, brandRanked: false },
    ]);
    expect(r.value).toBe(1000); // a floor
    expect(r.confidence).toBe("estimated");
    expect(r.missingVolume).toBe(1);
  });
});

describe("domain_occupancy", () => {
  it("counts appearances within the top M", () => {
    const rows = [
      { term: "a", domains: ["x.com", "y.com"] },
      { term: "b", domains: ["x.com"] },
    ];
    expect(domainOccupancy(rows)).toEqual([
      { domain: "x.com", count: 2 },
      { domain: "y.com", count: 1 },
    ]);
  });

  it("respects the topM cutoff", () => {
    const rows = [{ term: "a", domains: ["x.com", "y.com", "z.com"] }];
    expect(domainOccupancy(rows, 2).map((d) => d.domain)).toEqual(["x.com", "y.com"]);
  });
});

describe("retention_rate", () => {
  it("divides kept by unique", () => {
    expect(retentionRate(100, 23)).toBeCloseTo(0.23);
  });
  it("is null with an empty corpus", () => {
    expect(retentionRate(0, 0)).toBeNull();
  });
});

describe("pearson / lagged correlation", () => {
  it("detects perfect positive and negative correlation", () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(pearson([1, 2, 3], [6, 4, 2])).toBeCloseTo(-1);
  });

  it("is null for a constant series (zero variance)", () => {
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it("finds the lag at which the driver best explains the outcome", () => {
    const driver = [5, 1, 1, 1, 1, 1, 1, 1];
    // outcome spikes 2 days after the driver
    const outcome = [1, 1, 5, 1, 1, 1, 1, 1];
    const res = laggedPearson(driver, outcome, 4)!;
    expect(res.lag).toBe(2);
    expect(res.r).toBeCloseTo(1);
  });

  it("is null when the series is too short to be meaningful", () => {
    expect(laggedPearson([1, 2], [1, 2], 5)).toBeNull();
  });
});

describe("bsr_delta", () => {
  it("is positive when rank improves (number goes down)", () => {
    expect(bsrDelta(100, 50)).toBeCloseTo(0.5);
  });
  it("is negative when rank worsens", () => {
    expect(bsrDelta(50, 100)).toBeCloseTo(-1);
  });
  it("guards divide-by-zero and nulls", () => {
    expect(bsrDelta(0, 10)).toBeNull();
    expect(bsrDelta(null, 10)).toBeNull();
  });
});

describe("kol_concentration", () => {
  it("is the top creator's share of all views", () => {
    expect(kolConcentration([800, 100, 100])).toBeCloseTo(0.8);
  });
  it("is null with no creators or no views", () => {
    expect(kolConcentration([])).toBeNull();
    expect(kolConcentration([0, 0])).toBeNull();
  });
});
