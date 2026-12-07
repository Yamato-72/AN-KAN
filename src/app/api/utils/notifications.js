import sql from "@/app/api/utils/sql";

// ============================================================
// AN-KAN内のお知らせ（今は「案件をパスされました」だけ）
//   - 受け取る人は staff_members.code（アルファベット）で持つ
//   - read_at が空のものが「未確認」。ダッシュボードの上に出る
// ============================================================

let ensured = false;
export async function ensureNotificationTable() {
  if (ensured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      recipient_code TEXT NOT NULL,
      kind TEXT NOT NULL,
      project_id INTEGER,
      from_code TEXT,
      from_name TEXT,
      message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      read_at TIMESTAMPTZ
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON notifications (recipient_code, read_at)`;
  await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ`;
  await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS remind_count INTEGER NOT NULL DEFAULT 0`;
  ensured = true;
}

export async function addNotification({ recipientCode, kind, projectId, fromCode, fromName, message }) {
  await ensureNotificationTable();
  const rows = await sql`
    INSERT INTO notifications (recipient_code, kind, project_id, from_code, from_name, message)
    VALUES (${recipientCode}, ${kind}, ${projectId || null}, ${fromCode || null}, ${fromName || null}, ${message || null})
    RETURNING id
  `;
  return rows[0]?.id;
}

// その人の未確認のお知らせ（案件の番号・名前・顧客もつけて返す）
export async function listUnread(recipientCode) {
  await ensureNotificationTable();
  return sql`
    SELECT n.id, n.kind, n.project_id, n.from_code, n.from_name, n.message, n.created_at, n.remind_count,
           p.prefix, p.ad_number, p.project_name, p.status,
           c.client_name
    FROM notifications n
    LEFT JOIN projects p ON p.id = n.project_id
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE n.recipient_code = ${recipientCode} AND n.read_at IS NULL
    ORDER BY n.created_at DESC
    LIMIT 20
  `;
}

export async function markRead(recipientCode, { id, projectId, all } = {}) {
  await ensureNotificationTable();
  if (all) {
    await sql`UPDATE notifications SET read_at = NOW() WHERE recipient_code = ${recipientCode} AND read_at IS NULL`;
  } else if (id) {
    await sql`UPDATE notifications SET read_at = NOW() WHERE recipient_code = ${recipientCode} AND id = ${id} AND read_at IS NULL`;
  } else if (projectId) {
    await sql`UPDATE notifications SET read_at = NOW() WHERE recipient_code = ${recipientCode} AND project_id = ${projectId} AND read_at IS NULL`;
  }
}

// まだ開いていないパスを、もう一度メールで知らせる（平日の朝、見張りと一緒に呼ばれる）
//   - パスから3時間以上たっていて、前の再通知から20時間以上あいているものが対象
//   - 開くまで毎朝送る
export async function remindUnreadPasses(sendMail) {
  await ensureNotificationTable();
  const rows = await sql`
    SELECT n.id, n.from_name, n.created_at, n.remind_count,
           s.name AS to_name, s.email AS to_email,
           p.id AS project_id, p.prefix, p.ad_number, p.project_name, p.status,
           c.client_name
    FROM notifications n
    JOIN staff_members s ON s.code = n.recipient_code
    LEFT JOIN projects p ON p.id = n.project_id
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE n.kind = 'pass' AND n.read_at IS NULL
      AND n.created_at < NOW() - INTERVAL '3 hours'
      AND (n.reminded_at IS NULL OR n.reminded_at < NOW() - INTERVAL '20 hours')
    ORDER BY n.created_at
    LIMIT 50
  `;
  const base = process.env.ANKAN_PROJECT_URL_BASE;
  let sent = 0;
  for (const r of rows) {
    const days = Math.max(1, Math.ceil((Date.now() - new Date(r.created_at).getTime()) / 86400000));
    const ok = await sendMail({
      to: r.to_email,
      toName: r.to_name,
      fromName: r.from_name || "だれか",
      project: r,
      link: base && r.project_id ? `${base.replace(/\/$/, "")}/${r.project_id}` : "",
      reminder: { count: (r.remind_count || 0) + 1, days },
    });
    if (ok) {
      await sql`UPDATE notifications SET reminded_at = NOW(), remind_count = remind_count + 1 WHERE id = ${r.id}`;
      sent++;
    }
  }
  return sent;
}
