// ============================================================
// 品質ナビの写真を、その案件（AD/TS/SP）のドライブフォルダに保存する
//   保存先：<案件フォルダ>/品質写真/YS0586_2026-12-01_処置修理_1.jpg
//   - 案件フォルダが無い古い案件は、ここで作ってAN-KANに覚えさせる
//   - 呼べるのは、会社のGoogleアカウントでログインした人だけ
// ============================================================
import sql from "@/app/api/utils/sql";
import { createGoogleDriveFolder, getAccessToken } from "@/app/api/utils/googleDrive";
import { companyEmailFromRequest, corsFor } from "@/app/api/utils/companyToken";
import { formatProjectNumber } from "@/lib/prefixes";

const SUBFOLDER = "品質写真";
const MAX_IMAGES = 10;
const MAX_BYTES = 4 * 1024 * 1024; // 1枚4MBまで（品質ナビ側で小さくしてから送る）

export async function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsFor(request) });
}

const json = (body, status, headers) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

async function driveToken() {
  return getAccessToken(JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY));
}

async function findOrCreateSubfolder(token, parentId) {
  const q = `name='${SUBFOLDER}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const r = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,webViewLink)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const j = await r.json();
  if (j.files?.[0]) return j.files[0];
  const c = await fetch("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,webViewLink", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: SUBFOLDER, parents: [parentId], mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!c.ok) throw new Error("品質写真フォルダを作れませんでした: " + (await c.text()));
  return c.json();
}

async function upload(token, folderId, name, mime, buf) {
  const boundary = "ysq" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: [folderId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    buf,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const r = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` }, body },
  );
  if (!r.ok) throw new Error("写真を保存できませんでした: " + (await r.text()));
  return r.json();
}

export async function POST(request) {
  const headers = corsFor(request);
  try {
    if (!(await companyEmailFromRequest(request))) {
      return json({ error: "会社のアカウントでログインしてください" }, 401, headers);
    }
    const { project, serial, kind, date, images } = await request.json();
    const m = String(project || "").trim().toUpperCase().match(/^([A-Z]+)-?0*(\d+)$/);
    if (!m) return json({ error: "保存先の案件番号が正しくありません（例：AD-1776、TS-0118）" }, 400, headers);
    if (!Array.isArray(images) || !images.length) return json({ error: "写真がありません" }, 400, headers);
    if (images.length > MAX_IMAGES) return json({ error: `写真は${MAX_IMAGES}枚までです` }, 400, headers);

    const [p] = await sql`
      SELECT id, prefix, ad_number, drive_folder_id FROM projects
      WHERE UPPER(COALESCE(prefix, 'AD')) = ${m[1]} AND ad_number = ${parseInt(m[2], 10)}
      ORDER BY id DESC LIMIT 1
    `;
    if (!p) return json({ error: `AN-KANに ${m[1]}-${m[2]} の案件がありません` }, 404, headers);

    // 案件フォルダ（無ければ作る）
    let folderId = p.drive_folder_id;
    if (!folderId) {
      const made = await createGoogleDriveFolder(formatProjectNumber(p.prefix, p.ad_number));
      if (!made.success || !made.folderId) return json({ error: "案件フォルダを作れませんでした" }, 500, headers);
      folderId = made.folderId;
      await sql`UPDATE projects SET drive_folder_id = ${made.folderId}, drive_folder_link = ${made.webViewLink} WHERE id = ${p.id}`;
    }

    const token = await driveToken();
    const sub = await findOrCreateSubfolder(token, folderId);
    const safe = (v) => String(v || "").replace(/[\\/:*?"<>|・\s]/g, "").slice(0, 30);
    const base = [safe(serial) || "写真", safe(date) || new Date().toISOString().slice(0, 10), safe(kind)].filter(Boolean).join("_");
    const files = [];
    for (let i = 0; i < images.length; i++) {
      const im = images[i] || {};
      const mime = /^image\/(jpeg|png|webp|heic|heif)$/.test(im.type) ? im.type : "image/jpeg";
      const buf = Buffer.from(String(im.data || "").replace(/^data:[^,]+,/, ""), "base64");
      if (!buf.length) continue;
      if (buf.length > MAX_BYTES) return json({ error: `${i + 1}枚目が大きすぎます` }, 400, headers);
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const f = await upload(token, sub.id, `${base}_${i + 1}.${ext}`, mime, buf);
      files.push({ id: f.id, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view` });
    }
    return json({ files, folderUrl: sub.webViewLink || `https://drive.google.com/drive/folders/${sub.id}`, project: formatProjectNumber(p.prefix, p.ad_number) }, 200, headers);
  } catch (e) {
    console.error("[quality-photo]", e);
    return json({ error: "写真の保存に失敗しました" }, 500, headers);
  }
}
