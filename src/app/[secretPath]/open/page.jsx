import { redirect } from "next/navigation";
import sql from "@/app/api/utils/sql";

// ============================================================
// 案件番号で案件ページを開く入口（ナビ各種からのリンク用）
//   例: /<secretPath>/open?n=AD-1681  →  /<secretPath>/projects/123
//   ナビ側はAN-KANの内部IDを知らないので、番号だけで飛べるようにする
//   見つからないときは、全案件一覧で番号を検索した状態にする
// ============================================================

export const dynamic = "force-dynamic";

function parse(raw) {
  const m = String(raw || "").trim().match(/^([A-Za-z]+)[-\s]?0*(\d+)$/);
  if (!m) return null;
  return { prefix: m[1].toUpperCase(), number: parseInt(m[2], 10) };
}

export default async function OpenByNumber({ params, searchParams }) {
  const base = `/${params.secretPath}`;
  const raw = searchParams?.n || "";
  const p = parse(raw);
  if (p) {
    const rows = await sql`
      SELECT id FROM projects
      WHERE COALESCE(prefix, 'AD') = ${p.prefix} AND ad_number = ${p.number}
      ORDER BY id DESC LIMIT 1
    `;
    if (rows.length) redirect(`${base}/projects/${rows[0].id}`);
  }
  return (
    <div style={{ padding: 32, fontFamily: "sans-serif", lineHeight: 1.8 }}>
      <p style={{ fontSize: 18, fontWeight: 700 }}>
        {raw ? `「${raw}」はAN-KANに見つかりませんでした` : "案件番号が指定されていません"}
      </p>
      <p style={{ color: "#666" }}>まだ案件登録されていないか、番号が違う可能性があります。</p>
      <a href={`${base}/dashboard`} style={{ color: "#c8463a" }}>AN-KANのトップへ</a>
    </div>
  );
}
