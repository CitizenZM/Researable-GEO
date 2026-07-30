import { NextResponse } from "next/server";
import { getSampleRun } from "@/lib/orchestrator/demo-run";
import { toMarkdown, toHtml, toCsv, EXPORT_FORMATS, type ExportFormat } from "@/lib/export/report";

/**
 * GET /api/export?format=html|md|csv|pdf
 *
 * `pdf` returns print-optimised HTML with a header saying so: a serverless
 * function has no browser to render a real PDF, and returning HTML renamed to
 * .pdf would be a lie about the artifact.
 */
export async function GET(req: Request) {
  const fmt = (new URL(req.url).searchParams.get("format") ?? "html") as ExportFormat;
  const spec = EXPORT_FORMATS[fmt];
  if (!spec) {
    return NextResponse.json(
      { error: `不支持的格式 ${fmt}`, supported: Object.keys(EXPORT_FORMATS) },
      { status: 400 },
    );
  }

  const run = await getSampleRun();
  const input = {
    config: run.config,
    modules: run.modules,
    prescriptions: run.prescriptions,
    isSample: run.isSample,
    generatedAt: new Date(),
  };

  const body =
    fmt === "md" ? toMarkdown(input) : fmt === "csv" ? toCsv(run.prescriptions) : toHtml(input);

  const name = `${run.config.brand.name}-visibility-report.${spec.ext}`;
  const headers: Record<string, string> = {
    "Content-Type": `${spec.mime}; charset=utf-8`,
    "Content-Disposition": `${fmt === "csv" || fmt === "md" ? "attachment" : "inline"}; filename="${name}"`,
  };
  if (!spec.real) {
    headers["X-Export-Note"] = "print-to-PDF from the browser; server returns print-ready HTML";
  }

  return new NextResponse(body, { headers });
}
