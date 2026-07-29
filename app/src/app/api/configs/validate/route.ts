import { NextResponse } from "next/server";
import { validateConfig } from "@/lib/config/schema";

/** POST /api/configs/validate — US1.3 配置完整性校验. */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, issues: [{ path: "", message: "请求体不是合法 JSON", severity: "error" }] },
      { status: 400 },
    );
  }

  const result = validateConfig(body);
  return NextResponse.json(
    { ok: result.ok, issues: result.issues },
    { status: result.ok ? 200 : 422 },
  );
}
