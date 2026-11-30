// ============================================================
// 翻訳の窓口（YSナビの「翻訳」小窓から呼ぶ）
//   - Google Cloud Translation（v2）を、Cloud Run のサービスアカウントで呼ぶ
//   - だれでも使えると困るので、YSナビでログインした人のGoogleトークンを確かめる
//     （会社のアカウント @yamato-signage.com だけ通す）
//   - 必要なGCP設定：Cloud Translation API を有効化／Cloud Runのサービスアカウントに
//     「Cloud Translation API ユーザー」ロール
// ============================================================

const ALLOWED_ORIGINS = ["https://yamato-72.github.io"];
const COMPANY_DOMAIN = "@yamato-signage.com";
const MAX_CHARS = 5000; // 1回で訳せる長さ（貼り付けすぎ防止）

function cors(request) {
  const origin = request.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: cors(request) });
}

// ログインした人のトークンから、会社のアカウントか確かめる（5分覚えておく）
const seen = new Map();
async function companyEmail(accessToken) {
  const hit = seen.get(accessToken);
  if (hit && hit.until > Date.now()) return hit.email;
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
  if (!r.ok) return null;
  const info = await r.json();
  const email = String(info.email || "").toLowerCase();
  const ok = info.email_verified !== "false" && email.endsWith(COMPANY_DOMAIN);
  if (ok) seen.set(accessToken, { email, until: Date.now() + 5 * 60000 });
  return ok ? email : null;
}

// Cloud Run のサービスアカウントのトークン（メタデータサーバーから）
let saToken = null;
async function serviceToken() {
  if (saToken && saToken.until > Date.now() + 60000) return saToken.value;
  const r = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" } },
  );
  if (!r.ok) throw new Error("サービスアカウントのトークンが取れません");
  const j = await r.json();
  saToken = { value: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return saToken.value;
}

export async function POST(request) {
  const headers = { ...cors(request), "Content-Type": "application/json" };
  try {
    const auth = request.headers.get("authorization") || "";
    const userToken = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!userToken || !(await companyEmail(userToken))) {
      return new Response(JSON.stringify({ error: "YSナビに会社のアカウントでログインしてください" }), { status: 401, headers });
    }

    const { text, target } = await request.json();
    const q = String(text || "").trim();
    if (!q) return new Response(JSON.stringify({ error: "訳す文がありません" }), { status: 400, headers });
    if (q.length > MAX_CHARS) {
      return new Response(JSON.stringify({ error: `長すぎます（${MAX_CHARS}文字まで）` }), { status: 400, headers });
    }
    const tgt = ["ja", "en", "zh-CN", "zh-TW", "ko"].includes(target) ? target : "en";

    const r = await fetch("https://translation.googleapis.com/language/translate/v2", {
      method: "POST",
      headers: { Authorization: `Bearer ${await serviceToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ q, target: tgt, format: "text" }),
    });
    const j = await r.json();
    if (!r.ok) {
      const msg = j?.error?.message || "";
      const hint = /has not been used|disabled/i.test(msg)
        ? "翻訳APIがまだ有効になっていません"
        : /permission|PERMISSION_DENIED/i.test(msg)
        ? "翻訳APIを使う権限がまだありません"
        : "翻訳に失敗しました";
      console.error("[translate]", r.status, msg);
      return new Response(JSON.stringify({ error: hint }), { status: 502, headers });
    }
    const t = j?.data?.translations?.[0] || {};
    return new Response(
      JSON.stringify({ text: t.translatedText || "", source: t.detectedSourceLanguage || "", target: tgt }),
      { headers },
    );
  } catch (e) {
    console.error("[translate]", e);
    return new Response(JSON.stringify({ error: "翻訳に失敗しました" }), { status: 500, headers });
  }
}
