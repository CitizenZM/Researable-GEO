import { describe, it, expect } from "vitest";
import {
  cleanCorpus,
  matchesBlacklist,
  matchesCategory,
  dedupKey,
  type Document,
} from "./clean";
import type { LLMClient } from "@/lib/llm/client";

const doc = (o: Partial<Document> & { id: string }): Document => ({
  url: `https://example.com/${o.id}`,
  domain: "example.com",
  title: `Title ${o.id}`,
  text: "A review of the best TV models this year.",
  ...o,
});

const baseOpts = {
  brandScope: "Brand",
  categoryTerms: ["TV"],
  config: { domain_blacklist: [] as string[] },
};

describe("matchesBlacklist", () => {
  it("matches an exact domain", () => {
    expect(matchesBlacklist("slickdeals.net", ["slickdeals.net"])).toBe("slickdeals.net");
  });

  it("matches a subdomain of a blacklisted domain", () => {
    expect(matchesBlacklist("deals.slickdeals.net", ["slickdeals.net"])).toBeTruthy();
  });

  it("does not match a domain that merely ends with the same letters", () => {
    // "notslickdeals.net" must NOT match "slickdeals.net"
    expect(matchesBlacklist("notslickdeals.net", ["slickdeals.net"])).toBeNull();
  });

  it("supports wildcard patterns", () => {
    expect(matchesBlacklist("wxyz.local-tv-station.com", ["*.local-tv-station.*"])).toBeTruthy();
    expect(matchesBlacklist("rtings.com", ["*.local-tv-station.*"])).toBeNull();
  });

  it("ignores www and case", () => {
    expect(matchesBlacklist("WWW.SlickDeals.net", ["slickdeals.net"])).toBeTruthy();
  });

  it("returns null for an empty blacklist", () => {
    expect(matchesBlacklist("anything.com", [])).toBeNull();
  });
});

describe("matchesCategory", () => {
  it("keeps documents mentioning a category term", () => {
    expect(matchesCategory(doc({ id: "1", text: "the best TV of 2026" }), ["TV"])).toBe(true);
  });

  it("drops documents with no category mention", () => {
    expect(matchesCategory(doc({ id: "1", title: "x", text: "a washing machine" }), ["TV"])).toBe(false);
  });

  it("keeps everything when no terms are configured — never invents a filter", () => {
    expect(matchesCategory(doc({ id: "1", text: "unrelated" }), [])).toBe(true);
  });
});

describe("dedupKey", () => {
  it("treats punctuation and spacing variants as the same headline", () => {
    expect(dedupKey(doc({ id: "1", title: "Brand X Launches  New TV!" }))).toBe(
      dedupKey(doc({ id: "2", title: "brand x launches new tv" })),
    );
  });

  it("keeps genuinely different headlines apart", () => {
    expect(dedupKey(doc({ id: "1", title: "Brand X launches" }))).not.toBe(
      dedupKey(doc({ id: "2", title: "Brand Y launches" })),
    );
  });
});

describe("four-layer funnel", () => {
  it("logs every stage in order with consistent in/out counts", async () => {
    const res = await cleanCorpus([doc({ id: "1" }), doc({ id: "2", url: "https://e.com/2" })], baseOpts);
    expect(res.log.map((l) => l.stage)).toEqual([
      "unique",
      "keyword_match",
      "domain_blacklist",
      "semantic_llm",
      "dedup",
    ]);
    // each stage's input equals the previous stage's output
    for (let i = 1; i < res.log.length; i++) {
      expect(res.log[i].inCount).toBe(res.log[i - 1].outCount);
    }
  });

  it("removes duplicate URLs at the unique stage", async () => {
    const res = await cleanCorpus(
      [doc({ id: "1", url: "https://a.com/x" }), doc({ id: "2", url: "https://a.com/x" })],
      baseOpts,
    );
    expect(res.log[0].removed).toBe(1);
    expect(res.log[0].reasonSamples[0].reason).toContain("重复");
  });

  it("removes off-category documents and records why", async () => {
    const res = await cleanCorpus(
      [
        doc({ id: "1", text: "best TV review" }),
        doc({ id: "2", url: "https://a.com/2", title: "z", text: "a blender" }),
      ],
      baseOpts,
    );
    const stage = res.log.find((l) => l.stage === "keyword_match")!;
    expect(stage.removed).toBe(1);
    expect(stage.reasonSamples[0].reason).toContain("品类词");
  });

  it("removes blacklisted domains and names the rule that fired", async () => {
    const res = await cleanCorpus(
      [
        doc({ id: "1", domain: "rtings.com", url: "https://rtings.com/1" }),
        doc({ id: "2", domain: "slickdeals.net", url: "https://slickdeals.net/2" }),
      ],
      { ...baseOpts, config: { domain_blacklist: ["slickdeals.net"] } },
    );
    const stage = res.log.find((l) => l.stage === "domain_blacklist")!;
    expect(stage.removed).toBe(1);
    expect(stage.reasonSamples[0].reason).toContain("slickdeals.net");
  });

  it("collapses syndicated reprints of the same headline", async () => {
    const res = await cleanCorpus(
      [
        doc({ id: "1", url: "https://a.com/1", domain: "a.com", title: "Brand launches TV" }),
        doc({ id: "2", url: "https://b.com/2", domain: "b.com", title: "Brand launches TV" }),
        doc({ id: "3", url: "https://c.com/3", domain: "c.com", title: "Brand launches TV" }),
      ],
      baseOpts,
    );
    const stage = res.log.find((l) => l.stage === "dedup")!;
    expect(stage.removed).toBe(2);
    expect(res.corpus).toHaveLength(1);
    expect(stage.reasonSamples[0].reason).toContain("转载");
  });

  it("computes retention against the post-unique count", async () => {
    const res = await cleanCorpus(
      [
        doc({ id: "1", url: "https://a.com/1", title: "TV one" }),
        doc({ id: "2", url: "https://b.com/2", title: "TV two" }),
        doc({ id: "3", url: "https://c.com/3", title: "x", text: "a blender" }),
        doc({ id: "4", url: "https://d.com/4", title: "y", text: "a kettle" }),
      ],
      baseOpts,
    );
    expect(res.retentionRate).toBe(0.5); // 2 of 4 unique survive
  });

  it("returns a null retention rate for an empty corpus rather than 0", async () => {
    const res = await cleanCorpus([], baseOpts);
    expect(res.retentionRate).toBeNull();
    expect(res.corpus).toHaveLength(0);
  });
});

describe("semantic layer", () => {
  const llmSaying = (relevant: boolean): LLMClient =>
    ({
      classifyRelevance: async () => ({ relevant, reason: relevant ? "on topic" : "off topic" }),
    }) as unknown as LLMClient;

  it("drops documents the classifier rejects", async () => {
    const res = await cleanCorpus([doc({ id: "1" })], {
      ...baseOpts,
      llm: llmSaying(false),
      semanticSubject: "TV",
    });
    const stage = res.log.find((l) => l.stage === "semantic_llm")!;
    expect(stage.removed).toBe(1);
    expect(stage.reasonSamples[0].reason).toContain("语义判定不相关");
  });

  it("keeps documents the classifier accepts", async () => {
    const res = await cleanCorpus([doc({ id: "1" })], {
      ...baseOpts,
      llm: llmSaying(true),
      semanticSubject: "TV",
    });
    expect(res.corpus).toHaveLength(1);
  });

  it("KEEPS documents it could not judge and flags them — never silently deletes", async () => {
    const failing = {
      classifyRelevance: async () => {
        throw new Error("timeout");
      },
    } as unknown as LLMClient;

    const res = await cleanCorpus([doc({ id: "1" }), doc({ id: "2", url: "https://b.com/2" })], {
      ...baseOpts,
      llm: failing,
      semanticSubject: "TV",
    });

    expect(res.unclassified).toHaveLength(2);
    expect(res.corpus).toHaveLength(2); // retained, not dropped
    expect(res.log.find((l) => l.stage === "semantic_llm")!.removed).toBe(0);
  });

  it("is skipped entirely when no LLM is supplied", async () => {
    const res = await cleanCorpus([doc({ id: "1" })], baseOpts);
    expect(res.log.find((l) => l.stage === "semantic_llm")!.removed).toBe(0);
    expect(res.corpus).toHaveLength(1);
  });
});

describe("same-basis guarantee", () => {
  it("applies identical filtering to brand and competitor corpora", async () => {
    const mk = (prefix: string) => [
      doc({ id: `${prefix}1`, url: `https://a.com/${prefix}1`, title: `${prefix} TV news` }),
      doc({ id: `${prefix}2`, url: `https://b.com/${prefix}2`, title: `${prefix} TV news` }), // syndicated
      doc({
        id: `${prefix}3`,
        url: `https://slickdeals.net/${prefix}3`,
        domain: "slickdeals.net",
        title: `${prefix} deal`,
      }),
    ];
    const opts = { ...baseOpts, config: { domain_blacklist: ["slickdeals.net"] } };

    const brand = await cleanCorpus(mk("brand"), { ...opts, brandScope: "Brand" });
    const comp = await cleanCorpus(mk("comp"), { ...opts, brandScope: "Comp" });

    // Identical input shape must yield an identical funnel — that is what makes
    // the downstream comparison legitimate.
    expect(brand.log.map((l) => l.removed)).toEqual(comp.log.map((l) => l.removed));
    expect(brand.retentionRate).toBe(comp.retentionRate);
  });
});
