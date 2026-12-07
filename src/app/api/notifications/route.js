import { getSessionFromRequest } from "@/lib/authz";
import { listUnread, markRead } from "@/app/api/utils/notifications";

// ログイン中の本人宛の、未確認のお知らせ
export async function GET(request) {
  const session = await getSessionFromRequest(request);
  if (!session?.code) return Response.json({ items: [] });
  try {
    const items = await listUnread(session.code);
    return Response.json({ items });
  } catch (e) {
    console.error("お知らせの読み込みに失敗:", e);
    return Response.json({ items: [], error: "お知らせを読み込めませんでした" }, { status: 500 });
  }
}

// 確認済みにする { id } / { projectId } / { all: true }
export async function POST(request) {
  const session = await getSessionFromRequest(request);
  if (!session?.code) return Response.json({ error: "ログインが必要です" }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    await markRead(session.code, body);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("お知らせの更新に失敗:", e);
    return Response.json({ error: "更新できませんでした" }, { status: 500 });
  }
}
