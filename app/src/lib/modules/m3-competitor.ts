import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { toAnnotations } from "./m1-geo";
import { aiMentionRate, avgRank, officialCiteRate, relativeMentionGap, validAnswers } from "./metrics";
import type { AnswerAnnotation } from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M3 · 竞品可见度对比.
 *
 * Runs the same M1 statistics for each competitor over the SAME question set
 * and the SAME denominator — otherwise the comparison is not like-for-like.
 */
export class M3CompetitorModule implements AnalysisModule {
  readonly id = "m3";
  readonly name = "竞品可见度对比";
  readonly requires = ["m1"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const aiRecords = ctx.rawRecords.filter((r) => r.sourceType === "ai_answer");
    if (aiRecords.length === 0) {
      return notCollected(this.id, "缺少 AI 回答数据, 无法做竞品对比");
    }

    const { rows } = toAnnotations(aiRecords);
    const m1 = ctx.upstream.get("m1");
    const confidence: ConfidenceLabel =
      (m1?.data?.confidence as ConfidenceLabel | undefined) ?? "estimated";
    const refs = rows.map((r) => r.rawRecordId!).filter(Boolean);

    /**
     * Re-derive a competitor's view of the same answers: it is "mentioned" if it
     * appears in brandsRanked, and its rank is its position there.
     */
    const viewAs = (brandName: string): AnswerAnnotation[] => {
      const needle = brandName.toLowerCase();
      return rows.map((r) => {
        const idx = r.brandsRanked.findIndex((b) => b.toLowerCase() === needle);
        return {
          ...r,
          mentioned: idx !== -1,
          rank: idx === -1 ? null : idx + 1,
          // Official-citation is only meaningful for the subject brand.
          officialCited: false,
          sentiment: null,
        };
      });
    };

    // The brand's own numbers come from the real annotation, not the re-derivation.
    const brandRate = aiMentionRate(rows);
    const brandRank = avgRank(rows);

    const compare = [
      {
        name: config.brand.name,
        isOwn: true,
        mentionRate: brandRate,
        avgRank: brandRank,
        officialCiteRate: officialCiteRate(rows),
        relativeGap: 0,
      },
      ...config.competitors.map((c) => {
        const cr = viewAs(c.name);
        const rate = aiMentionRate(cr);
        return {
          name: c.name,
          isOwn: false,
          mentionRate: rate,
          avgRank: avgRank(cr),
          officialCiteRate: null as number | null,
          relativeGap: relativeMentionGap(brandRate, rate),
        };
      }),
    ];

    const metrics: MetricDraft[] = [];
    for (const c of compare) {
      const dims = { brand: c.name, scope: "cross_brand" };
      metrics.push(
        { moduleId: this.id, key: "ai_mention_rate", dims, value: c.mentionRate, confidenceLabel: confidence, sourceRefs: refs },
        { moduleId: this.id, key: "avg_rank", dims, value: c.avgRank, confidenceLabel: confidence, sourceRefs: refs },
      );
      if (!c.isOwn) {
        metrics.push({
          moduleId: this.id,
          key: "relative_mention_gap",
          dims,
          value: c.relativeGap,
          confidenceLabel: confidence,
          sourceRefs: refs,
        });
      }
    }

    const findings: FindingDraft[] = [];
    const ranked = compare.filter((c) => c.mentionRate != null);

    if (ranked.length > 1 && brandRate != null) {
      const widest = [...ranked].sort((a, b) => (b.mentionRate ?? 0) - (a.mentionRate ?? 0))[0];
      const brandPos = [...ranked]
        .sort((a, b) => (b.mentionRate ?? 0) - (a.mentionRate ?? 0))
        .findIndex((c) => c.isOwn);

      findings.push({
        moduleId: this.id,
        title: `覆盖排名: 第 ${brandPos + 1} / ${ranked.length}`,
        statement:
          widest.isOwn
            ? `${config.brand.name} 是本赛道覆盖最广的品牌 (提及率 ${Math.round((brandRate ?? 0) * 100)}%). 守住广度, 转向提升排位与官网引用.`
            : `${widest.name} 覆盖最广 (${Math.round((widest.mentionRate ?? 0) * 100)}%), 领先本品 ${Math.round(widest.relativeGap ?? 0)} ppt. 差距来自被纳入候选集的频次, 而非单次表现.`,
        confidenceLabel: confidence,
        severity: widest.isOwn ? "info" : "warn",
        evidence: ranked.map((c) => ({ name: c.name, rate: c.mentionRate, rank: c.avgRank })),
        // The brand's own rate comes from direct annotation; competitors are
        // re-derived from brandsRanked ordering — flag the asymmetry.
        corpusTypes: ["direct_annotation", "derived_from_ranking"],
      });

      // 低覆盖但较高位置 — a qualitatively different position worth naming.
      const own = ranked.find((c) => c.isOwn)!;
      const avgCompetitorRank =
        ranked.filter((c) => !c.isOwn && c.avgRank != null).reduce((a, c) => a + (c.avgRank ?? 0), 0) /
        Math.max(1, ranked.filter((c) => !c.isOwn && c.avgRank != null).length);

      if (
        own.mentionRate != null &&
        own.avgRank != null &&
        own.mentionRate < 0.5 &&
        own.avgRank <= avgCompetitorRank
      ) {
        findings.push({
          moduleId: this.id,
          title: "低覆盖 · 较高位置",
          statement: `本品被提及的频次低于同台竞品, 但一旦进入答案, 位次并不落后 (${own.avgRank.toFixed(1)} vs 竞品均值 ${avgCompetitorRank.toFixed(1)}). 说明内容质量不是瓶颈, 曝光面才是.`,
          confidenceLabel: confidence,
          severity: "warn",
        });
      }
    }

    const leaders = ranked.filter((c) => !c.isOwn && (c.relativeGap ?? 0) > 10);
    const suggestions = leaders.slice(0, 5).map((c, i) => ({
      action: `对标 ${c.name} 的广覆盖打法 (领先 ${Math.round(c.relativeGap ?? 0)} ppt)`,
      targetSurface: c.name,
      sourceModule: this.id,
      priority: Math.round(c.relativeGap ?? 0) - i,
      dualEngine: false,
      evidence: `relative_mention_gap=${Math.round(c.relativeGap ?? 0)}ppt`,
    }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "BarChart", title: "品牌可见度横向对比", dataKey: "chart" },
        { component: "DataTable", title: "竞品对位表", dataKey: "table" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${compare.length}品牌×${config.question_set.length}问`,
        table: compare.map((c) => ({
          name: c.name,
          isOwn: c.isOwn,
          mentionRate: c.mentionRate == null ? null : Math.round(c.mentionRate * 100),
          avgRank: c.avgRank == null ? null : Number(c.avgRank.toFixed(1)),
          relativeGap: c.relativeGap == null ? null : Math.round(c.relativeGap),
        })),
        chart: compare.map((c) => ({
          label: c.name,
          value: Math.round((c.mentionRate ?? 0) * 100),
          isOwn: c.isOwn,
        })),
        totalAnswers: validAnswers(rows).length,
      },
    };
  }
}
