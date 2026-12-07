import nodemailer from "nodemailer";
import { formatProjectNumber } from "@/lib/prefixes";

// ============================================================
// 受注アラートメール（調達グループ宛）
//   - Gmail の SMTP を、和田さんアカウント＋アプリパスワードで使う
//   - 差出人アドレスは和田さん、表示名だけ「ANKAN通知」等にする
//   - 環境変数が未設定なら、送信せずに false を返す（業務は止めない）
//
//   必要な環境変数:
//     MAIL_FROM_ADDRESS   送信元アドレス（例: toshihiro.wada8010@yamato-signage.com）
//     MAIL_APP_PASSWORD   そのアカウントのアプリパスワード（16文字・スペース詰め）
//     MAIL_FROM_NAME      差出人の表示名（未設定なら "ANKAN通知"）
//     MAIL_TO_PURCHASING  宛先（例: purchasing-team@yamato-signage.com）
//     ANKAN_PROJECT_URL_BASE （任意）案件詳細URLのベース。あれば本文にリンクを載せる
// ============================================================

function getConfig() {
  const from = process.env.MAIL_FROM_ADDRESS;
  const pass = process.env.MAIL_APP_PASSWORD;
  const to = process.env.MAIL_TO_PURCHASING;
  const name = process.env.MAIL_FROM_NAME || "ANKAN通知";
  if (!from || !pass || !to) return null;
  return { from, pass, to, name };
}

function buildTransport(cfg) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true, // 465はSSL
    auth: { user: cfg.from, pass: cfg.pass },
  });
}

// 受注アラートを送る
//   project: { id, prefix, ad_number, project_name, resolved_client_name }
//   actor:   受注操作をした担当者名（分かれば）
//   戻り値:  送信できたら true、設定が無い/失敗なら false
export async function sendOrderAlert(project, actor) {
  const cfg = getConfig();
  if (!cfg) {
    console.warn("[order-alert] メール設定が未登録のため送信をスキップしました");
    return false;
  }

  const number = formatProjectNumber(project.prefix, project.ad_number);
  const client = project.resolved_client_name || "（顧客未設定）";
  const name = project.project_name || "（案件名未設定）";
  const who = actor ? `\n受注操作: ${actor}` : "";

  const base = process.env.ANKAN_PROJECT_URL_BASE;
  const link = base ? `\n\n案件を開く: ${base.replace(/\/$/, "")}/${project.id}` : "";

  const subject = `【発注依頼】${number} ${client}`;
  const text =
    `受注が確定しました。調達の確認をお願いします。\n\n` +
    `案件番号: ${number}\n` +
    `顧客: ${client}\n` +
    `案件名: ${name}${who}${link}\n\n` +
    `― この案件について、国際発注が必要かどうかをご判断ください。\n` +
    `（このメールはANKANから自動送信されています）`;

  try {
    const transporter = buildTransport(cfg);
    await transporter.sendMail({
      from: `"${cfg.name}" <${cfg.from}>`,
      to: cfg.to,
      subject,
      text,
    });
    return true;
  } catch (e) {
    console.error("[order-alert] 送信に失敗しました:", e.message);
    return false;
  }
}

// ============================================================
// 担当のパス通知（新しい担当者宛）
//   送信元は受注アラートと同じ（MAIL_FROM_ADDRESS / MAIL_APP_PASSWORD）
//   宛先は新しい担当者の staff_members.email
// ============================================================
export async function sendPassMail({ to, toName, fromName, project, link, reminder }) {
  const from = process.env.MAIL_FROM_ADDRESS;
  const pass = process.env.MAIL_APP_PASSWORD;
  if (!from || !pass || !to) {
    console.warn("[pass-mail] 送信元か宛先が無いため送信をスキップしました");
    return false;
  }
  const name = process.env.MAIL_FROM_NAME || "ANKAN通知";
  const number = formatProjectNumber(project.prefix, project.ad_number);
  const client = project.client_name || "（顧客未設定）";
  const title = project.project_name || "（案件名未設定）";
  const subject = reminder
    ? `【未確認のパス・${reminder.days}日目】${fromName}さんから ${number} ${client}`
    : `【パス】${fromName}さんから ${number} ${client}`;
  const lead = reminder
    ? `${fromName}さんからパスされた案件を、まだAN-KANで開いていません。\n` +
      `中身を確認してください（このお知らせは、開くまで毎朝届きます）。\n\n`
    : `${fromName}さんから、案件の担当がパスされました。\n` +
      `中身はAN-KANで確認してください。\n\n`;
  const text =
    `${toName}さん\n\n` +
    lead +
    `案件番号: ${number}\n` +
    `顧客: ${client}\n` +
    `案件名: ${title}\n` +
    `ステータス: ${project.status || "-"}` +
    (link ? `\n\n案件を開く: ${link}` : "") +
    `\n\n（このメールはANKANから自動送信されています）`;
  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: from, pass },
    });
    await transporter.sendMail({ from: `"${name}" <${from}>`, to, subject, text });
    return true;
  } catch (e) {
    console.error("[pass-mail] 送信に失敗しました:", e.message);
    return false;
  }
}
