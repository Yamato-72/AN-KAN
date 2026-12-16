import { JOBS, beat, status } from "@/app/api/utils/heartbeat";
import { companyEmailFromRequest, corsFor } from "@/app/api/utils/companyToken";
import { getSessionFromRequest } from "@/lib/authz";

// ============================================================
// 裏方の生存報告の窓口
//   POST … GASが「動いた／失敗した」を知らせる  { job, ok, error }
//   GET  … いまの状態（YSナビ・AN-KANから。会社アカウントかAN-KANのログインが必要）
// ============================================================

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsFor(request, "GET, POST, OPTIONS") });
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const job = String(body.job || "");
    if (!JOBS[job]) return Response.json({ error: "知らない処理です" }, { status: 400 });
    await beat(job, body.ok !== false, body.error);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("heartbeat POST:", e);
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export async function GET(request) {
  const headers = { ...corsFor(request, "GET, POST, OPTIONS"), "Content-Type": "application/json" };
  const allowed = (await getSessionFromRequest(request)) || (await companyEmailFromRequest(request));
  if (!allowed) return new Response(JSON.stringify({ error: "ログインが必要です" }), { status: 401, headers });
  try {
    return new Response(JSON.stringify({ jobs: await status() }), { status: 200, headers });
  } catch (e) {
    console.error("heartbeat GET:", e);
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers });
  }
}
