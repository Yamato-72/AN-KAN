import { query } from "@/lib/db";
import { companyEmailFromRequest, corsFor } from "@/app/api/utils/companyToken";

// ============================================================
// 担当者名簿の窓口（品質ナビ・検品ナビなど GitHub Pages のナビから読む）
//   - 名簿の原本は AN-KAN の「スタッフ管理」。ナビ側では人を足さない
//   - 会社のGoogleアカウントでログインしている人だけに返す
//   - 返すのは在籍中（有効ON）の人の code と名前だけ
// ============================================================

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsFor(request, "GET, OPTIONS") });
}

export async function GET(request) {
  const headers = { ...corsFor(request, "GET, OPTIONS"), "Content-Type": "application/json" };
  const email = await companyEmailFromRequest(request);
  if (!email) {
    return new Response(JSON.stringify({ error: "会社のGoogleアカウントでログインしてください" }), { status: 401, headers });
  }
  try {
    const { rows } = await query(
      `SELECT code, name FROM staff_members WHERE active = true AND name IS NOT NULL AND name <> '' ORDER BY id`,
    );
    return new Response(JSON.stringify({ staff: rows }), { status: 200, headers });
  } catch (e) {
    console.error("staff directory:", e);
    return new Response(JSON.stringify({ error: "名簿を読めませんでした" }), { status: 500, headers });
  }
}
