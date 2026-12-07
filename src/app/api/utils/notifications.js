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
    SELECT n.id, n.kind, n.project_id, n.from_code, n.from_name, n.message, n.created_at,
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
