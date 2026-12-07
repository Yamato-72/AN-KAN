"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { formatProjectNumber } from "@/lib/prefixes";

// ============================================================
// 「パスされました」のお知らせ（ダッシュボードの上）
//   ログイン中の本人が、自分のダッシュボードを見ているときだけ出す
//   「開く」で案件へ（開いた時点で確認済み）、「✓」でその場で確認済み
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
      ? "bg-indigo-600 text-white ring-2 ring-white"
      : "bg-white text-indigo-700 border border-indigo-200";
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

  const dismissAll = () => {
    const all = {};
    items.forEach((n) => (all[n.id] = true));
    setLeaving(all);
    fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    }).catch(() => {});
    setTimeout(() => setItems([]), 260);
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
          <span className="absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-60 animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-500" />
        </span>
        <h2 className="text-xs font-bold text-gray-600">
          パスされた案件 <span className="text-indigo-600 tabular-nums">{items.length}</span>件
        </h2>
        {items.length > 1 && (
          <button
            type="button"
            onClick={dismissAll}
            className="ml-auto text-[11px] text-gray-400 hover:text-gray-700 transition-colors"
          >
            すべて確認済みにする
          </button>
        )}
      </div>

      <ul className="space-y-2">
        {items.map((n, i) => {
          const number = n.ad_number ? formatProjectNumber(n.prefix, n.ad_number) : "";
          const href = `/${secretPath}/projects/${n.project_id}`;
          return (
            <li
              key={n.id}
              className={`pass-in group relative bg-white border border-indigo-100 rounded-xl pl-3 pr-2 py-2.5 flex items-center gap-3 shadow-sm hover:border-indigo-300 hover:shadow transition-all duration-200 ${
                leaving[n.id] ? "opacity-0 -translate-y-1 scale-[.99]" : ""
              }`}
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-indigo-500" />

              {/* 誰から → 自分 */}
              <div className="flex items-center gap-1 pl-1">
                <Badge code={n.from_code} tone="from" />
                <ArrowRight className="pass-arrow h-4 w-4 text-indigo-400" />
                <Badge code={staffCode} tone="to" />
              </div>

              <Link href={href} className="flex-1 min-w-0" onClick={() => dismiss(n.id)}>
                <p className="text-sm text-gray-900">
                  <span className="font-bold">{n.from_name || "だれか"}さん</span>
                  <span className="text-gray-500">から パスされました</span>
                  <span className="ml-2 text-[11px] text-gray-400 tabular-nums">{ago(n.created_at)}</span>
                </p>
                <p className="text-xs text-gray-600 truncate mt-0.5">
                  {number && <span className="font-mono font-semibold text-indigo-700 mr-1.5">{number}</span>}
                  {n.client_name && <span className="mr-1.5">{n.client_name}</span>}
                  <span className="text-gray-400">{n.project_name || ""}</span>
                </p>
              </Link>

              <Link
                href={href}
                onClick={() => dismiss(n.id)}
                className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg px-3 py-1.5 transition-colors"
              >
                開く
                <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <button
                type="button"
                onClick={() => dismiss(n.id)}
                title="確認済みにする"
                aria-label="確認済みにする"
                className="p-1.5 rounded-lg text-gray-300 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
              >
                <Check className="h-4 w-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
