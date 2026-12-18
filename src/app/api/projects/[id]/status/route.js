import { addPendingOrder } from "@/app/api/utils/salesSheet";
import sql from "@/app/api/utils/sql";
import { requireEditPermission, getSessionFromRequest } from "@/lib/authz";
import { ensureProjectSpace } from "@/app/api/utils/googleChat";
import { beat } from "@/app/api/utils/heartbeat";

// ステータスの順序（画面の進捗バー STATUS_STEPS と完全一致させる）
//   ここに「リード」が無いと、進捗バーの番号とサーバの番号が1つズレて、
//   next/previous の遷移先が食い違う。必ず画面側と同じ並び・同じ数にする。
const STATUS_ORDER = [
  "リード",
  "打ち合わせ中",
  "受注済み",
  "手配中",
  "残金請求済",
];

export async function PUT(request, { params }) {
  try {
    // 編集権限チェック（担当者本人 or 管理者のみ。見学モード中は素通し）
    const denied = await requireEditPermission(request, params.id);
    if (denied) return denied;

    const { id } = params;
    const body = await request.json();
    const { action, confirm, installationData, revenue, deliveryDate } = body; // deliveryDateを追加

    // === 管理者だけ：ステータスを好きな段階へ直接変える ===
    //   過去案件の整理用。段階を飛ばしてよく、Chatスペース作成・支払ナビ連携・請求書などの処理は一切しない
    if (action === "set") {
      const session = await getSessionFromRequest(request);
      if (!session?.isAdmin) {
        return Response.json({ error: "ステータスの直接変更は管理者だけができます" }, { status: 403 });
      }
      const target = body.status;
      if (!STATUS_ORDER.includes(target)) {
        return Response.json({ error: "変更先のステータスが正しくありません" }, { status: 400 });
      }
      const [cur] = await sql`SELECT status FROM projects WHERE id = ${id}`;
      if (!cur) return Response.json({ error: "Project not found" }, { status: 404 });
      if (cur.status === target) {
        return Response.json({ message: "ステータスは変わっていません" });
      }
      const [updated] = await sql`
        UPDATE projects SET status = ${target}, updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
      await sql`
        INSERT INTO project_activities (project_id, activity_type, description)
        VALUES (${id}, 'status_update', ${`${session.name || "管理者"}がステータスを「${cur.status}」から「${target}」に直接変更しました（管理者の整理用。連携処理はなし）`})
      `;
      return Response.json({ message: `ステータスを「${target === "残金請求済" ? "完了" : target}」にしました`, project: updated });
    }

    // 現在のプロジェクト情報を取得
    const project = await sql`
      SELECT
        p.*,
        c.client_name AS resolved_client_name
      FROM projects p
      LEFT JOIN clients c ON p.client_id = c.id
      WHERE p.id = ${id}
    `;

    if (project.length === 0) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    const currentStatus = project[0].status;
    const currentIndex = STATUS_ORDER.indexOf(currentStatus);

    let newStatus;
    let newIndex;

    if (action === "next") {
      // 次のステータスに進む
      newIndex = Math.min(currentIndex + 1, STATUS_ORDER.length - 1);
    } else if (action === "previous") {
      // 前のステータスに戻る
      newIndex = Math.max(currentIndex - 1, 0);
    } else {
      return Response.json({ error: "Invalid action" }, { status: 400 });
    }

    newStatus = STATUS_ORDER[newIndex];

    // ステータスが変更されない場合はそのまま返す
    if (newStatus === currentStatus) {
      return Response.json({
        message: "ステータスは既に最新の状態です",
        project: project[0],
      });
    }

    // 設置手配済への更新時は設置情報のバリデーション
    if (newStatus === "設置手配済" && currentStatus === "国際発注済") {
      if (
        !installationData ||
        !installationData.installation_contractor ||
        !installationData.installation_contractor.trim() ||
        !installationData.installation_date
      ) {
        return Response.json(
          {
            error: "設置業者と設置日の両方を入力してください",
          },
          { status: 400 },
        );
      }
    }

    // 確認が必要な場合のチェック（confirmフラグがfalseまたは未設定の場合のみ）
    if (!confirm) {
      const canUpdateStatus = await checkStatusUpdateConditions(
        project[0],
        newStatus,
      );

      if (!canUpdateStatus.allowed) {
        return Response.json(
          {
            error:
              canUpdateStatus.reason ||
              "ステータス更新の条件が満たされていません",
          },
          { status: 400 },
        );
      }

      // 設置情報入力が必要な場合
      if (canUpdateStatus.requiresInstallationInfo) {
        return Response.json({
          requiresInstallationInfo: true,
          currentInstallationContractor:
            canUpdateStatus.currentInstallationContractor,
          currentInstallationDate: canUpdateStatus.currentInstallationDate,
          project: project[0],
          newStatus: newStatus,
        });
      }

      // 確認が必要な場合は確認メッセージを返す
      if (canUpdateStatus.requiresConfirmation) {
        return Response.json({
          requiresConfirmation: true,
          confirmationMessage: canUpdateStatus.confirmationMessage,
          project: project[0],
          newStatus: newStatus,
        });
      }
    }


    // ✅ 受注済み → 国際発注済 を「confirm:true」で確定するタイミングで oda-pay に upsert
    if (
      action === "next" &&
      confirm === true &&
      currentStatus === "受注済み" &&
      newStatus === "国際発注済"
    ) {
      const odaPayUrl = process.env.ODA_PAY_URL;
      if (!odaPayUrl) {
        return Response.json({ error: "ODA_PAY_URL is not set" }, { status: 500 });
      }

      // projectsテーブルのカラム名に合わせて調整してね（ad_number or ad など）
      const payload = {
        project_id: project[0].id,
        ad: project[0].ad_number,
        project_name: project[0].project_name,
        client_name: project[0].resolved_client_name,
      };

      const resp = await fetch(`${odaPayUrl}/api/ankan/ordered-projects/upsert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        const text = await resp.text();
        return Response.json(
          { error: `oda-pay upsert failed: ${resp.status} ${text}` },
          { status: 502 },
        );
      }
    }

    // データベース更新のクエリを構築
    let updateQuery;

    if (
      installationData &&
      revenue !== undefined &&
      deliveryDate !== undefined
    ) {
      // 設置情報、売上高、納期の全てがある場合
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            installation_contractor = ${installationData.installation_contractor || null},
            installation_date = ${installationData.installation_date || null},
            revenue = ${revenue || null},
            delivery_date = ${deliveryDate || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (installationData && deliveryDate !== undefined) {
      // 設置情報と納期
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            installation_contractor = ${installationData.installation_contractor || null},
            installation_date = ${installationData.installation_date || null},
            delivery_date = ${deliveryDate || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (revenue !== undefined && deliveryDate !== undefined) {
      // 売上高と納期
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            revenue = ${revenue || null},
            delivery_date = ${deliveryDate || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (installationData && revenue !== undefined) {
      // 設置情報と売上高の両方がある場合
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            installation_contractor = ${installationData.installation_contractor || null},
            installation_date = ${installationData.installation_date || null},
            revenue = ${revenue || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (installationData) {
      // 設置情報のみ
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            installation_contractor = ${installationData.installation_contractor || null},
            installation_date = ${installationData.installation_date || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (revenue !== undefined) {
      // 売上高のみ
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            revenue = ${revenue || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else if (deliveryDate !== undefined) {
      // 納期のみ
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, 
            delivery_date = ${deliveryDate || null},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    } else {
      // ステータスのみ
      updateQuery = sql`
        UPDATE projects 
        SET status = ${newStatus}, updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
      `;
    }

    const updatedProject = await updateQuery;

    // アクティビティログを追加
    let activityDescription = `ステータスが「${currentStatus}」から「${newStatus}」に変更されました`;

    if (installationData) {
      if (installationData.installation_contractor) {
        activityDescription += `（設置業者: ${installationData.installation_contractor}）`;
      }
      if (installationData.installation_date) {
        const dateStr = new Date(
          installationData.installation_date,
        ).toLocaleDateString("ja-JP");
        activityDescription += `（設置日: ${dateStr}）`;
      }
    }

    if (revenue !== undefined && revenue !== null && revenue !== "") {
      const formattedRevenue = new Intl.NumberFormat("ja-JP").format(revenue);
      activityDescription += `（売上高: ${formattedRevenue}円）`;
    }

    if (
      deliveryDate !== undefined &&
      deliveryDate !== null &&
      deliveryDate !== ""
    ) {
      const dateStr = new Date(deliveryDate).toLocaleDateString("ja-JP");
      activityDescription += `（納期: ${dateStr}）`;
    }

    await sql`
      INSERT INTO project_activities (project_id, activity_type, description)
      VALUES (${id}, 'status_update', ${activityDescription})
    `;

    // === 案件のChatスペースを自動で作る（受注済みになったとき・まだ無ければ）===
    //   失敗しても（管理者の承認前など）ステータス更新は成立させる
    if (newStatus === "受注済み") {
      try {
        const r = await ensureProjectSpace(updatedProject[0]);
        if (r.created) { try { await beat("chat-delegate", true); } catch {} }
        if (r.created) {
          await sql`
            INSERT INTO project_activities (project_id, activity_type, description)
            VALUES (${id}, 'chat_space_created', ${"Chatスペースを自動で作りました" + (r.failed?.length ? `（追加できなかったメンバー：${r.failed.join("、")}）` : "")})
          `;
        }
      } catch (e) {
        console.error("Chatスペースの自動作成に失敗:", e.message);
        // 許可切れなら YSナビ の「裏方」をすぐ赤くする
        if (/代行の許可/.test(String(e.message))) { try { await beat("chat-delegate", false, e.message); } catch {} }
        // 失敗したことを案件のログに残す（気づけるように）
        try {
          await sql`
            INSERT INTO project_activities (project_id, activity_type, description)
            VALUES (${id}, 'chat_space_failed', ${"Chatスペースを自動で作れませんでした：" + String(e.message).slice(0, 200)})
          `;
        } catch {}
      }
    }

    // === 支払ナビの「これから発注」に番号を渡す（ADが受注済みになったとき）===
    if (newStatus === "受注済み" && (updatedProject[0].prefix || "AD") === "AD") {
      try {
        const r = await addPendingOrder({ prefix: "AD", number: updatedProject[0].ad_number, name: updatedProject[0].project_name, reason: "受注済み" });
        if (r.added) {
          await sql`
            INSERT INTO project_activities (project_id, activity_type, description)
            VALUES (${id}, 'pending_order', '支払ナビの「これから発注」に番号を渡しました')
          `;
        }
      } catch (e) {
        console.error("発注待ちへの書き込みに失敗:", e.message);
      }
    }

    // 受注アラートのメールは廃止（2026-11-27）。受注済みの知らせは上の案件スペース作成で代わりにする

    // 残金請求済に変更された場合は特別なメッセージ
    let responseMessage = `ステータスが「${newStatus}」に更新されました`;
    if (newStatus === "残金請求済") {
      responseMessage = "プロジェクトを完了しました。お疲れ様でした！";
    }

    return Response.json({
      message: responseMessage,
      project: updatedProject[0],
    });
  } catch (error) {
    console.error("Error updating project status:", error);
    return Response.json(
      { error: "Failed to update project status" },
      { status: 500 },
    );
  }
}

// ステータス更新の条件をチェックする関数（将来の拡張用）
async function checkStatusUpdateConditions(project, newStatus) {
  // TODO: ここで各ステータスの更新条件をチェック
  // 例：
  // - '受注済み' に進むには契約書が必要
  // - '設置完了' に進むには設置完了報告書が必要
  // - など

  switch (newStatus) {
    case "受注済み":
      // 打ち合わせ中から受注済みに進む場合は納期入力のモーダルで処理
      if (project.status === "打ち合わせ中") {
        return {
          allowed: true,
          requiresConfirmation: false,
        };
      }
      break;
    case "国際発注済":
      // 受注済みから国際発注済みに進む場合は納期を表示して確認
      if (project.status === "受注済み") {
        const deliveryDateText = project.delivery_date
          ? new Date(project.delivery_date).toLocaleDateString("ja-JP", {
              year: "numeric",
              month: "long",
              day: "numeric",
            })
          : "未設定";

        return {
          allowed: true,
          requiresConfirmation: true,
          confirmationMessage: `納期は${deliveryDateText}です。国際発注を行いますか？`,
        };
      }
      break;
    case "設置手配済":
      // 国際発注済みから設置手配済みに進む場合は設置情報の入力が必要
      if (project.status === "国際発注済") {
        return {
          allowed: true,
          requiresInstallationInfo: true,
          currentInstallationContractor: project.installation_contractor || "",
          currentInstallationDate: project.installation_date || "",
        };
      }
      break;
    case "設置完了":
      // 設置手配済みから設置完了に進む場合は設置予定日のチェックが必要
      if (project.status === "設置手配済") {
        const today = new Date();
        const installationDate = project.installation_date
          ? new Date(project.installation_date)
          : null;

        if (!installationDate) {
          return {
            allowed: false,
            reason:
              "設置予定日が設定されていません。設置情報を確認してください。",
          };
        }

        // 日付のみで比較（時刻を無視）
        const todayDateOnly = new Date(
          today.getFullYear(),
          today.getMonth(),
          today.getDate(),
        );
        const installationDateOnly = new Date(
          installationDate.getFullYear(),
          installationDate.getMonth(),
          installationDate.getDate(),
        );

        if (todayDateOnly < installationDateOnly) {
          // 設置予定日を過ぎていない場合
          const installationDateText = installationDate.toLocaleDateString(
            "ja-JP",
            {
              year: "numeric",
              month: "long",
              day: "numeric",
            },
          );

          return {
            allowed: false,
            reason: `設置予定日（${installationDateText}）を過ぎていません。`,
          };
        } else {
          // 設置予定日を過ぎている場合（当日も含む）
          const installationDateText = installationDate.toLocaleDateString(
            "ja-JP",
            {
              year: "numeric",
              month: "long",
              day: "numeric",
            },
          );

          return {
            allowed: true,
            requiresConfirmation: true,
            confirmationMessage: `設置予定日は${installationDateText}です。設置完了としてステータスを更新しますか？`,
          };
        }
      }
      break;
    case "残金請求済":
      // 設置完了から残金請求済に進む場合は確認のみ
      if (project.status === "設置完了") {
        return {
          allowed: true,
          requiresConfirmation: true,
          confirmationMessage: "ステータスを「残金請求済」に更新しますか？",
        };
      }
      break;
    default:
      break;
  }

  // デフォルトは許可（確認不要）
  return { allowed: true, requiresConfirmation: false };
}



