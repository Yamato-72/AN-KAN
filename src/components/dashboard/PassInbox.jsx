"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatProjectNumber } from "@/lib/prefixes";

// ============================================================
// 「パスされました」のお知らせ（ダッシュボードの上）
//   ログイン中の本人が、自分のダッシュボードを見ているときだけ出す
//   案件を開くまで消えない（「開く」で案件へ。開いた時点で確認済み）
// ============================================================

function ago(ts) {
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return "たった今";
  if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
  const d = Math.floor(diff / 86400);
  if (d < 7) return `${d}日前`;
  const dt = new Date(ts);
  return `${dt.getMonth() + 1}/${dt.getDate()}`;
}

function Badge({ code, tone }) {
  const cls =
    tone === "to"
      ? "bg-red-600 text-white ring-2 ring-white"
      : "bg-white text-red-700 border border-red-200";
  return (
    <span className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${cls}`}>
      {code || "?"}
    </span>
  );
}

export function PassInbox({ staffCode, secretPath }) {
  const [me, setMe] = useState(null);
  const [items, setItems] = useState([]);
  const [leaving, setLeaving] = useState({});

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMe(d?.user || null))
      .catch(() => setMe(null));
  }, []);

  const isMine = !!me?.code && me.code === staffCode;

  useEffect(() => {
    if (!isMine) return;
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setItems((d.items || []).filter((n) => n.kind === "pass")))
      .catch(() => setItems([]));
  }, [isMine]);

  const dismiss = (id) => {
    setLeaving((s) => ({ ...s, [id]: true }));
    fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
    setTimeout(() => setItems((xs) => xs.filter((n) => n.id !== id)), 260);
  };

  if (!isMine || !items.length) return null;

  return (
    <section className="mb-4">
      <style>{`
        @keyframes passIn { from { opacity: 0; transform: translateY(-6px) } to { opacity: 1; transform: none } }
        @keyframes passArrow { 0%,100% { transform: translateX(0); opacity:.55 } 50% { transform: translateX(3px); opacity:1 } }
        .pass-in { animation: passIn .35s ease-out both }
        .pass-arrow { animation: passArrow 1.6s ease-in-out infinite }
      `}</style>

      <div className="flex items-center gap-2 mb-2">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-70 animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-red-600" />
        </span>
        <h2 className="text-sm font-bold text-red-700">
          未確認のパス <span className="tabular-nums">{items.length}</span>件
          <span className="ml-2 text-[11px] font-normal text-red-500">開いて中身を確認してください</span>
        </h2>
      </div>

      <ul className="space-y-2">
        {items.map((n, i) => {
          const number = n.ad_number ? formatProjectNumber(n.prefix, n.ad_number) : "";
          const href = `/${secretPath}/projects/${n.project_id}`;
          return (
            <li
              key={n.id}
              className={`pass-in group relative bg-red-50 border border-red-200 rounded-xl pl-3 pr-2 py-3 flex items-center gap-3 shadow-sm hover:border-red-400 hover:shadow-md transition-all duration-200 ${
                leaving[n.id] ? "opacity-0 -translate-y-1 scale-[.99]" : ""
              }`}
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <span className="absolute left-0 top-2 bottom-2 w-1.5 rounded-r bg-red-600" />

              {/* 誰から → 自分 */}
              <div className="flex items-center gap-1 pl-1">
                <Badge code={n.from_code} tone="from" />
                <ArrowRight className="pass-arrow h-4 w-4 text-red-400" />
                <Badge code={staffCode} tone="to" />
              </div>

              <Link href={href} className="flex-1 min-w-0" onClick={() => dismiss(n.id)}>
                <p className="text-sm text-gray-900">
                  <span className="font-bold">{n.from_name || "だれか"}さん</span>
                  <span className="text-gray-500">から パスされました</span>
                  <span className="ml-2 text-[11px] text-red-500 tabular-nums">{ago(n.created_at)}</span>
                  {n.remind_count > 0 && (
                    <span className="ml-2 text-[10px] font-bold text-white bg-red-600 rounded px-1.5 py-0.5">再通知{n.remind_count}回目</span>
                  )}
                </p>
                <p className="text-xs text-gray-600 truncate mt-0.5">
                  {number && <span className="font-mono font-semibold text-red-700 mr-1.5">{number}</span>}
                  {n.client_name && <span className="mr-1.5">{n.client_name}</span>}
                  <span className="text-gray-400">{n.project_name || ""}</span>
                </p>
              </Link>

              <Link
                href={href}
                onClick={() => dismiss(n.id)}
                className="inline-flex items-center gap-1 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg px-3.5 py-2 shadow-sm transition-colors"
              >
                開く
                <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
