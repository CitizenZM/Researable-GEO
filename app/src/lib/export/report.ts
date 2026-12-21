import type { ModuleResult } from "@/lib/modules/base";
import type { Prescription } from "@/lib/modules/x2-prescriptions";
import type { VisibilityConfig, ConfidenceLabel } from "@/lib/config/schema";

/**
 * Report export.
 *
 * Every exported number carries its confidence label, exactly as the dashboard
 * does — an export that strips provenance would route around the integrity rules
 * the moment the file leaves the app.
 *
 * PDF is produced by printing the HTML (browser print-to-PDF or a headless
 * renderer). We deliberately do NOT ship a fake `.pdf` built by renaming HTML;
 * see `EXPORT_FORMATS` for what each format actually is.
 */

export const EXPORT_FORMATS = {
  html: { ext: "html", mime: "text/html", real: true },
  md: { ext: "md", mime: "text/markdown", real: true },
  csv: { ext: "csv", mime: "text/csv", real: true },
  /**
   * Serverless functions have no browser, so a true PDF needs either a headless
   * Chromium (too heavy for the function limit) or a client-side print. We serve
   * print-optimised HTML and let the browser produce the PDF, rather than
   * claiming a PDF endpoint that returns something else.
   */
  pdf: { ext: "html", mime: "text/html", real: false, via: "browser-print" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;

const CONFIDENCE_LABEL_CN: Record<ConfidenceLabel, string> = {
  real: "真实",
  measured: "实测",
  sample: "样例",
  estimated: "近似",
};

export interface ReportInput {
  config: VisibilityConfig;
  modules: Map<string, ModuleResult>;
  prescriptions: Prescription[];
  isSample: boolean;
  generatedAt: Date;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Markdown export — the most portable, diff-friendly form. */
export function toMarkdown(input: ReportInput): string {
  const { config, modules, prescriptions } = input;
  const lines: string[] = [];

  lines.push(`# ${config.brand.name} · 品牌可见度报告`);
  lines.push("");
  lines.push(`- 品类：${config.category.name}（${config.category.market}）`);
  lines.push(`- 生成时间：${input.generatedAt.toISOString()}`);
  lines.push(`- 竞品：${config.competitors.map((c) => c.name).join("、")}`);
  if (input.isSample) {
    lines.push("");
    lines.push(
      "> ⚠ **样例数据**：以下数字均由真实算法计算，但输入是合成语料，不代表真实市场表现。",
    );
  }
  lines.push("");

  const notCollected = [...modules.values()].filter((m) => m.notCollected);
  if (notCollected.length > 0) {
    lines.push("## 数据覆盖说明");
    lines.push("");
    lines.push("以下模块未采集，其结论不参与本报告的判断：");
    lines.push("");
    for (const m of notCollected) {
      lines.push(`- **${m.moduleId}** — ${m.notCollected!.reason}`);
    }
    lines.push("");
  }

  lines.push("## 核心发现");
  lines.push("");
  const bySeverity = { critical: 0, warn: 1, info: 2 } as const;
  const findings = [...modules.values()]
    .flatMap((m) => m.findings)
    .sort(
      (a, b) =>
        bySeverity[(a.severity ?? "info") as keyof typeof bySeverity] -
        bySeverity[(b.severity ?? "info") as keyof typeof bySeverity],
    );

  for (const f of findings) {
    const sev = f.severity === "critical" ? "🔴" : f.severity === "warn" ? "🟡" : "🔵";
    const conf = f.confidenceLabel
      ? `［${CONFIDENCE_LABEL_CN[f.confidenceLabel]}］`
      : "［未标注］";
    lines.push(`### ${sev} ${f.title} ${conf}`);
    lines.push("");
    lines.push(f.statement);
    lines.push("");
  }

  lines.push("## 处方清单");
  lines.push("");
  if (prescriptions.length === 0) {
    lines.push("_本轮未产出处方。_");
  } else {
    lines.push("| 优先级 | 双引擎 | 动作 | 目标 surface | 来源 | 支撑证据 |");
    lines.push("|---|---|---|---|---|---|");
    for (const p of prescriptions) {
      lines.push(
        `| ${p.priority} | ${p.dualEngine ? "是" : "否"} | ${p.action} | ${
          p.targetSurface ?? "—"
        } | ${p.sourceModules.join("+")} | ${p.evidence ?? "—"} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 指标明细");
  lines.push("");
  for (const [id, m] of modules) {
    if (m.metrics.length === 0) continue;
    lines.push(`### ${id}`);
    lines.push("");
    lines.push("| 指标 | 维度 | 值 | 可信度 |");
    lines.push("|---|---|---|---|");
    for (const metric of m.metrics) {
      const dims = Object.entries(metric.dims ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      // 未采集 must read as 未采集, never as 0.
      const value =
        metric.notCollected || metric.value == null
          ? "未采集"
          : Number(metric.value).toFixed(4).replace(/\.?0+$/, "");
      const conf = metric.confidenceLabel
        ? CONFIDENCE_LABEL_CN[metric.confidenceLabel]
        : "未标注";
      lines.push(`| ${metric.key} | ${dims || "—"} | ${value} | ${conf} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Print-optimised standalone HTML. Also the PDF source (browser print). */
export function toHtml(input: ReportInput): string {
  const { config, modules, prescriptions } = input;

  const findings = [...modules.values()].flatMap((m) => m.findings);
  const notCollected = [...modules.values()].filter((m) => m.notCollected);

  const findingHtml = findings
    .map((f) => {
      const tone =
        f.severity === "critical" ? "#c8102e" : f.severity === "warn" ? "#c07a00" : "#2f5fd0";
      const conf = f.confidenceLabel ? CONFIDENCE_LABEL_CN[f.confidenceLabel] : "未标注";
      return `<div class="f" style="border-left-color:${tone}">
        <div class="ft">${esc(f.title)} <span class="badge">${conf}</span></div>
        <div class="fs">${esc(f.statement).replace(/\n/g, "<br>")}</div>
      </div>`;
    })
    .join("");

  const prescHtml =
    prescriptions.length === 0
      ? "<p><em>本轮未产出处方。</em></p>"
      : `<table><thead><tr>
          <th>优先级</th><th>双引擎</th><th>动作</th><th>目标 surface</th><th>来源</th>
        </tr></thead><tbody>${prescriptions
          .map(
            (p) =>
              `<tr><td>${p.priority}</td><td>${p.dualEngine ? "是" : "否"}</td><td>${esc(
                p.action,
              )}</td><td>${esc(p.targetSurface ?? "—")}</td><td>${esc(
                p.sourceModules.join("+"),
              )}</td></tr>`,
          )
          .join("")}</tbody></table>`;

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>${esc(config.brand.name)} · 品牌可见度报告</title>
<style>
  :root { --ink:#1a1e27; --sub:#616a79; --line:#e6e9f0; --brand:#e8792b; }
  * { box-sizing:border-box }
  body { font:14px/1.6 -apple-system,"Segoe UI","PingFang SC",sans-serif; color:var(--ink);
         max-width:900px; margin:0 auto; padding:32px; }
  h1 { font-size:26px; margin:0 0 4px }
  h2 { font-size:18px; margin:28px 0 10px; padding-bottom:6px; border-bottom:1px solid var(--line) }
  .meta { color:var(--sub); font-size:12.5px }
  .sample { background:#fbf1de; border:1px dashed #c07a00; color:#7a5200;
            padding:10px 12px; border-radius:8px; margin:16px 0; font-size:12.5px }
  .f { border-left:4px solid var(--brand); background:#fbfcfe; padding:10px 14px;
       margin:10px 0; border-radius:0 8px 8px 0 }
  .ft { font-weight:700; margin-bottom:4px }
  .fs { color:#3a4150; font-size:13px }
  .badge { font-size:10.5px; font-weight:700; background:#eef2f8; color:var(--sub);
           padding:2px 8px; border-radius:12px; margin-left:6px }
  table { border-collapse:collapse; width:100%; font-size:12.5px }
  th,td { border:1px solid var(--line); padding:6px 9px; text-align:left; vertical-align:top }
  th { background:#fafbfd; font-size:11.5px; color:var(--sub) }
  .nc { color:var(--sub); font-size:12.5px }
  @media print {
    body { padding:0; max-width:none }
    h2 { break-after:avoid }
    .f, tr { break-inside:avoid }
  }
</style></head><body>
<h1>${esc(config.brand.name)} · 品牌可见度报告</h1>
<div class="meta">${esc(config.category.name)} · ${esc(config.category.market)} ·
  生成于 ${input.generatedAt.toISOString()} ·
  竞品 ${esc(config.competitors.map((c) => c.name).join("、"))}</div>
${
  input.isSample
    ? `<div class="sample"><strong>样例数据</strong> — 以下数字均由真实算法计算，但输入是合成语料，不代表真实市场表现。</div>`
    : ""
}
${
  notCollected.length > 0
    ? `<h2>数据覆盖说明</h2><ul class="nc">${notCollected
        .map((m) => `<li><strong>${esc(m.moduleId)}</strong> — ${esc(m.notCollected!.reason)}</li>`)
        .join("")}</ul>`
    : ""
}
<h2>核心发现</h2>${findingHtml}
<h2>处方清单</h2>${prescHtml}
</body></html>`;
}

/** Prescription CSV (US4.3). */
export function toCsv(prescriptions: Prescription[]): string {
  const head = ["优先级", "双引擎", "动作", "目标surface", "来源模块", "支撑证据", "状态"];
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [
    head.join(","),
    ...prescriptions.map((p) =>
      [
        p.priority,
        p.dualEngine ? "是" : "否",
        q(p.action),
        q(p.targetSurface ?? ""),
        q(p.sourceModules.join("+")),
        q(p.evidence ?? ""),
        p.status,
      ].join(","),
    ),
  ].join("\n");
}
