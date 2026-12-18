import sql from "@/app/api/utils/sql";

// ============================================================
// 裏方（GASの自動処理）の生存記録
//   - 各処理が動いたら「最後に正常に動いた時刻」をここに残す
//   - 予定の時刻を過ぎても記録が更新されていなければ「止まっている」と判断する
//   - 見せる場所は YSナビ（メールは増やさない）
//   表は watch_heartbeat（もともと図面通知の呼び出し記録に使っていたもの）を広げて使う
// ============================================================

// 見張る処理の一覧。every … 何分おき ／ at … 毎日その時（日本時間）／ weekdays … 平日だけ
export const JOBS = {
  "drawing-check": { label: "図面・PL/CIの通知", every: 120, where: "GAS「ankan-drawing-ping」" },
  watch: { label: "連携の見張り・パスの再通知", at: 8, weekdays: true, where: "GAS「ankan-drawing-ping」" },
  "quality-notify": { label: "倉庫の毎朝のお知らせ", at: 8, weekdays: true, where: "GAS「quality-notify」" },
  "auto-join": { label: "案件スペースへのAN-KAN参加", at: 7, where: "GAS「ankan-auto-join」" },
  backup: { label: "調達データの毎晩バックアップ", at: 2, where: "GAS「backup」" },
  // 受注時にChatスペースを作るための「和田さんの代わりに作る許可」。平日の朝の見張りで使えるか確かめる
  "chat-delegate": { label: "スペース自動作成の許可", at: 8, weekdays: true, where: "AN-KAN「スペース作成の設定」画面（/chat-setup）で許可し直す" },
};

let ensured = false;
async function ensure() {
  if (ensured) return;
  await sql`CREATE TABLE IF NOT EXISTS watch_heartbeat (name TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`ALTER TABLE watch_heartbeat ADD COLUMN IF NOT EXISTS error_at TIMESTAMPTZ`;
  await sql`ALTER TABLE watch_heartbeat ADD COLUMN IF NOT EXISTS error TEXT`;
  ensured = true;
}

// 正常に動いた／失敗した、を記録する
export async function beat(name, ok = true, error = "") {
  await ensure();
  if (ok) {
    await sql`INSERT INTO watch_heartbeat (name, at) VALUES (${name}, NOW())
              ON CONFLICT (name) DO UPDATE SET at = NOW()`;
  } else {
    const msg = String(error || "エラー").slice(0, 500);
    await sql`INSERT INTO watch_heartbeat (name, at, error_at, error) VALUES (${name}, to_timestamp(0), NOW(), ${msg})
              ON CONFLICT (name) DO UPDATE SET error_at = NOW(), error = ${msg}`;
  }
}

// 日本時間で「直近の予定時刻」を出す（予定時刻＋余裕90分を過ぎたものだけを対象にする）
const JST = 9 * 3600e3;
function lastDue(job, now) {
  if (job.every) return new Date(now - job.every * 3 * 60e3); // 3回続けて来なければ止まっている
  const GRACE = 90 * 60e3;
  for (let back = 0; back < 8; back++) {
    const d = new Date(now + JST - back * 86400e3); // 日本時間の日付
    const due = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), job.at) - JST;
    const dow = new Date(due + JST).getUTCDay();
    if (job.weekdays && (dow === 0 || dow === 6)) continue;
    if (due + GRACE <= now) return new Date(due);
  }
  return null;
}

// いまの状態の一覧
export async function status() {
  await ensure();
  const rows = await sql`SELECT name, at, error_at, error FROM watch_heartbeat`;
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  const now = Date.now();
  return Object.entries(JOBS).map(([name, job]) => {
    const r = by[name];
    const okAt = r && new Date(r.at).getTime() > 0 ? new Date(r.at) : null;
    const errAt = r?.error_at ? new Date(r.error_at) : null;
    const due = lastDue(job, now);
    let state = "ok";
    let reason = "";
    if (!okAt && !errAt) { state = "unknown"; reason = "まだ一度も報告がありません"; }
    else if (errAt && (!okAt || errAt > okAt)) { state = "error"; reason = r.error || "失敗しました"; }
    else if (due && okAt < due) { state = "stopped"; reason = "予定の時刻を過ぎても動いていません"; }
    return { name, label: job.label, where: job.where, state, reason, okAt, errAt };
  });
}
