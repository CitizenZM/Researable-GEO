import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { retentionRate } from "./metrics";
import { cleanCorpus, type CleanResult, type Document } from "@/lib/pipeline/clean";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M9 · 竞品数据清洗.
 *
 * Runs the same four-layer funnel over the brand and every competitor, then
 * reports retention per scope. Its real job is to make M3/M10 comparisons
 * legitimate: a competitor whose raw 声量 is 3× the brand's but whose retention
 * is 20% was never actually 3× — it was syndication and deal-site noise.
 */
export class M9CleaningModule implements AnalysisModule {
  readonly id = "m9";
  readonly name = "竞品数据清洗";
  readonly requires = ["pr"];

  async analyze(ctx: RunContext): Promise<ModuleResult> {
    const { config } = ctx;
    /**
     * PR/media articles only.
     *
     * Product reviews are deliberately excluded: they are first-party buyer
     * text with no url/domain, so the domain-blacklist and syndication-dedup
     * layers are meaningless on them, and running them through this funnel
     * would both crash on the missing fields and pollute the 声量 denominator
     * that M3/M10 compare across brands. Reviews belong to M11.
     */
    const prRecords = ctx.rawRecords.filter((r) => r.sourceType === "pr");

    if (prRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集媒体/PR 语料, 四层清洗漏斗无输入 — M3/M10 的同口径前提未建立",
      );
    }

    const confidence: ConfidenceLabel = "measured";
    const categoryTerms = [config.category.name, ...config.category.spec_axes];

    // Group documents by the brand they are about.
    const byScope = new Map<string, Document[]>();
    const malformed: string[] = [];

    for (const r of prRecords) {
      const p = r.payload as { brandScope?: string } & Partial<Document>;

      // A record missing url/domain cannot be blacklist-checked or dedup'd.
      // Skip it and report the count rather than crashing mid-funnel — but do
      // NOT silently drop it, since a systematic shape mismatch would otherwise
      // look like a clean run over a smaller corpus.
      if (!p.url || !p.domain || !p.title) {
        malformed.push(r.id);
        continue;
      }

      const scope = p.brandScope ?? config.brand.name;
      const doc: Document = {
        id: r.id,
        url: p.url,
        domain: p.domain,
        title: p.title,
        text: p.text ?? "",
      };
      (byScope.get(scope) ?? byScope.set(scope, []).get(scope)!).push(doc);
    }

    if (byScope.size === 0) {
      return notCollected(
        this.id,
        `PR 语料共 ${prRecords.length} 条, 但全部缺少 url/domain/title, 无法进入四层漏斗 — 采集器输出结构与 Document 契约不一致`,
      );
    }

    // The semantic layer needs a real classifier. Where none is wired (sample
    // runs, offline analysis), skip the stage outright rather than let every
    // document "fail" it — a 100% failure rate would read as a broken filter
    // when in fact the filter was never applied.
    const semanticAvailable = typeof ctx.llm?.classifyRelevance === "function";

    const results: CleanResult[] = [];
    for (const [scope, docs] of byScope) {
      results.push(
        await cleanCorpus(docs, {
          brandScope: scope,
          categoryTerms,
          config,
          llm: semanticAvailable ? ctx.llm : undefined,
          semanticSubject: semanticAvailable
            ? `${config.category.name} 品类, 主体: ${scope}`
            : undefined,
        }),
      );
    }

    const metrics: MetricDraft[] = [];
    const findings: FindingDraft[] = [];

    if (malformed.length > 0) {
      findings.push({
        moduleId: this.id,
        title: `${malformed.length} 条语料结构不符, 未进入漏斗`,
        statement: `这些记录缺少 url/domain/title, 无法做域名判定与转载去重, 已排除在本模块口径之外. 留存率的分母不含它们.`,
        confidenceLabel: "estimated",
        severity: "warn",
      });
    }

    if (!semanticAvailable) {
      findings.push({
        moduleId: this.id,
        title: "语义层未运行 (三层口径)",
        statement:
          "本轮未接入语义分类器, 四层管道实际只跑了 硬匹配 / 域名黑名单 / 转载去重 三层. 留存率因此偏高, 与接入语义层的轮次不可直接比较.",
        confidenceLabel: "estimated",
        severity: "warn",
      });
    }

    for (const res of results) {
      const scopeRefs = (byScope.get(res.brandScope) ?? []).map((d) => d.id);
      const uniqueStage = res.log.find((l) => l.stage === "unique");
      const rate = retentionRate(uniqueStage?.outCount ?? 0, res.corpus.length);

      metrics.push({
        moduleId: this.id,
        key: "retention_rate",
        dims: { brand_scope: res.brandScope },
        value: rate,
        confidenceLabel: confidence,
        sourceRefs: scopeRefs,
      });

      // Per-stage counts keep dims distinct so stages can never be summed.
      for (const l of res.log) {
        metrics.push({
          moduleId: this.id,
          key: "clean_stage_removed",
          dims: { brand_scope: res.brandScope, stage: l.stage },
          value: l.removed,
          confidenceLabel: confidence,
          sourceRefs: scopeRefs,
        });
      }

      if (res.unclassified.length > 0) {
        findings.push({
          moduleId: this.id,
          title: `${res.brandScope}: ${res.unclassified.length} 篇未能语义判定`,
          statement: `语义层对 ${res.unclassified.length} 篇判定失败, 已保留在语料中而非删除. 该部分留存率偏高属已知偏差.`,
          confidenceLabel: "estimated",
          severity: "info",
        });
      }
    }

    // ---- 口径对比: does raw volume survive cleaning? ----
    const brandRes = results.find((r) => r.brandScope === config.brand.name);
    const competitorRes = results.filter((r) => r.brandScope !== config.brand.name);

    for (const comp of competitorRes) {
      const compRaw = comp.log.find((l) => l.stage === "unique")?.outCount ?? 0;
      const brandRaw = brandRes?.log.find((l) => l.stage === "unique")?.outCount ?? 0;
      if (compRaw === 0 || brandRaw === 0) continue;

      const rawRatio = compRaw / brandRaw;
      const cleanRatio =
        brandRes && brandRes.corpus.length > 0
          ? comp.corpus.length / brandRes.corpus.length
          : null;

      // A ratio that collapses after cleaning is the headline finding.
      if (cleanRatio != null && rawRatio >= 1.5 && cleanRatio < rawRatio * 0.6) {
        findings.push({
          moduleId: this.id,
          title: `${comp.brandScope} 原始声量含大量噪音`,
          statement: `清洗前 ${comp.brandScope} 声量是本品的 ${rawRatio.toFixed(1)}×, 四层过滤后降到 ${cleanRatio.toFixed(1)}×. 差额来自转载、优惠聚合与无关品类内容 — 任何未清洗的声量对比都会高估该竞品.`,
          confidenceLabel: confidence,
          severity: "warn",
          evidence: [{ rawRatio, cleanRatio, retention: comp.retentionRate }],
        });
      }

      if (comp.retentionRate != null && comp.retentionRate < 0.3) {
        findings.push({
          moduleId: this.id,
          title: `${comp.brandScope} 留存率仅 ${Math.round(comp.retentionRate * 100)}%`,
          statement: `${comp.brandScope} 的语料中仅 ${Math.round(comp.retentionRate * 100)}% 通过四层过滤. 低留存率本身是内容质量信号: 大量投放未落在真实品类语境里.`,
          confidenceLabel: confidence,
          severity: "info",
        });
      }
    }

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "FunnelBars", title: "四层清洗漏斗", dataKey: "funnel" },
        { component: "DataTable", title: "各主体留存率", dataKey: "retention" },
        { component: "DataTable", title: "脏数据样本 (可追溯)", dataKey: "samples" },
      ],
      suggestions: [],
      data: {
        confidence,
        qualifier: `四层管道·${results.length}主体`,
        funnel: (brandRes ?? results[0]).log.map((l) => ({
          label: l.stage,
          value: l.outCount,
          display: `${l.outCount} (−${l.removed})`,
        })),
        retention: results.map((r) => ({
          brandScope: r.brandScope,
          raw: r.log.find((l) => l.stage === "unique")?.outCount ?? 0,
          kept: r.corpus.length,
          retentionRate: r.retentionRate == null ? null : Math.round(r.retentionRate * 100),
          unclassified: r.unclassified.length,
        })),
        samples: results.flatMap((r) =>
          r.log.flatMap((l) =>
            l.reasonSamples.map((s) => ({
              brandScope: r.brandScope,
              stage: l.stage,
              url: s.url,
              reason: s.reason,
            })),
          ),
        ),
        // M10 consumes this. It carries the surviving documents themselves, not
        // just their count, because 同口径 is the whole point: M10 must read the
        // corpus that passed *this* funnel, never re-derive one from rawRecords.
        cleanResults: results.map((r) => ({
          brandScope: r.brandScope,
          corpusSize: r.corpus.length,
          retentionRate: r.retentionRate,
          corpus: r.corpus.map((d) => ({
            id: d.id,
            domain: d.domain,
            title: d.title,
            text: d.text,
          })),
        })),
      },
    };
  }
}
