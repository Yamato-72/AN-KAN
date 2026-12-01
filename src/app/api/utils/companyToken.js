// YSナビ・品質ナビなど（GitHub Pages）から呼ばれる窓口で、
// 「会社のGoogleアカウントでログインしている人か」を確かめる
const COMPANY_DOMAIN = "@yamato-signage.com";
const seen = new Map();

export async function companyEmailFromRequest(request) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return null;
  const hit = seen.get(token);
  if (hit && hit.until > Date.now()) return hit.email;
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  if (!r.ok) return null;
  const info = await r.json();
  const email = String(info.email || "").toLowerCase();
  const ok = info.email_verified !== "false" && email.endsWith(COMPANY_DOMAIN);
  if (ok) seen.set(token, { email, until: Date.now() + 5 * 60000 });
  return ok ? email : null;
}

export function corsFor(request, methods = "POST, OPTIONS") {
  const allowed = ["https://yamato-72.github.io"];
  const origin = request.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}
