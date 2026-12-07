import sql from "@/app/api/utils/sql";
import { requireEditPermission, getSessionFromRequest } from "@/lib/authz";
import { addNotification } from "@/app/api/utils/notifications";
import { sendPassMail } from "@/app/api/utils/mailer";
import { findProjectSpace, postToSpace } from "@/app/api/utils/googleChat";
import { formatProjectNumber } from "@/lib/prefixes";

export async function POST(request, { params }) {
  try {
    // 編集権限チェック（担当者本人 or 管理者のみ。見学モード中は素通し）
    const denied = await requireEditPermission(request, params.id);
    if (denied) return denied;

    const { id } = params;
    const { newAssignedTeamMember } = await request.json();

    // 新しい担当者のコードを取得
    const newAssignee = await sql`
      SELECT code, name, email FROM staff_members WHERE id = ${newAssignedTeamMember}
    `;

    if (!newAssignee.length) {
      return Response.json(
        { error: "指定された担当者が見つかりません" },
        { status: 400 },
      );
    }

    const newAssignedCode = newAssignee[0].code;

    // 現在の担当者情報を取得（ログ用）
    const currentProject = await sql`
      SELECT assigned_team_member FROM projects WHERE id = ${id}
    `;

    let oldAssigneeName = "未設定";
    const oldAssigneeCode = currentProject[0]?.assigned_team_member || null;
    if (currentProject.length && currentProject[0].assigned_team_member) {
      const oldAssignee = await sql`
        SELECT name FROM staff_members WHERE code = ${currentProject[0].assigned_team_member}
      `;
      if (oldAssignee.length) {
        oldAssigneeName = oldAssignee[0].name;
      }
    }

    // プロジェクトの担当者を変更（アルファベットコードで保存）
    const result = await sql`
      UPDATE projects 
      SET assigned_team_member = ${newAssignedCode}, updated_at = now()
      WHERE id = ${id}
      RETURNING *
    `;

    if (!result.length) {
      return Response.json(
        { error: "プロジェクトが見つかりません" },
        { status: 404 },
      );
    }

    // アクティビティログに記録（担当者によって記録されたものとして）
    await sql`
      INSERT INTO project_activities (project_id, activity_type, description, created_by)
      VALUES (
        ${id},
        'assignment_change',
        ${`担当者が${oldAssigneeName}から${newAssignee[0].name}に変更されました`},
        ${newAssignedTeamMember}
      )
    `;

    // ── 新しい担当者に知らせる（AN-KANのお知らせ・メール・Chat） ──
    //   知らせに失敗しても、担当の変更そのものは成功のまま返す
    const notified = await notifyPass({
      request,
      project: result[0],
      newAssignee: newAssignee[0],
      oldAssigneeCode,
      oldAssigneeName,
    });

    return Response.json({ success: true, project: result[0], notified });
  } catch (error) {
    console.error("プロジェクトの担当者変更エラー:", error);
    return Response.json(
      { error: "担当者の変更に失敗しました" },
      { status: 500 },
    );
  }
}

// パスの知らせを出す
async function notifyPass({ request, project, newAssignee, oldAssigneeCode, oldAssigneeName }) {
  const out = { inbox: false, mail: false, chat: false };
  // 渡した人：ログイン中の本人。分からなければ元の担当者
  let fromCode = oldAssigneeCode;
  let fromName = oldAssigneeName;
  try {
    const session = await getSessionFromRequest(request);
    if (session?.code) {
      fromCode = session.code;
      fromName = session.name || fromName;
    }
  } catch {}
  // 自分で自分に渡したときは知らせない
  if (fromCode && fromCode === newAssignee.code) return out;

  const number = formatProjectNumber(project.prefix, project.ad_number);
  let clientName = null;
  try {
    const c = await sql`SELECT client_name FROM clients WHERE id = ${project.client_id}`;
    clientName = c[0]?.client_name || null;
  } catch {}
  const base = process.env.ANKAN_PROJECT_URL_BASE;
  const link = base ? `${base.replace(/\/$/, "")}/${project.id}` : "";

  try {
    await addNotification({
      recipientCode: newAssignee.code,
      kind: "pass",
      projectId: project.id,
      fromCode,
      fromName,
      message: `${fromName}さんから${number}がパスされました`,
    });
    out.inbox = true;
  } catch (e) {
    console.error("[pass] お知らせの登録に失敗:", e.message);
  }

  out.mail = await sendPassMail({
    to: newAssignee.email,
    toName: newAssignee.name,
    fromName,
    project: { ...project, client_name: clientName },
    link,
  });

  try {
    const { space } = await findProjectSpace(project.prefix || "AD", project.ad_number);
    if (space) {
      await postToSpace(
        space.name,
        `🔁 ${number} の担当が ${fromName}さん → ${newAssignee.name}さん にパスされました${link ? `\n${link}` : ""}`,
      );
      out.chat = true;
    }
  } catch (e) {
    console.error("[pass] Chatへの投稿に失敗:", e.message);
  }
  return out;
}
