"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SECRET_PATH } from "@/utils/secretPath";
import { formatProjectNumber } from "@/lib/prefixes";

// ============================================================
// 未確認のパスを、どの画面にいても右下に出し続ける
//   - ダッシュボード（上にカードが出る）とログイン画面では出さない
//   - タブの名前の頭に (件数) をつける
//   - 2分ごとに見直す。案件を開けば消える
// ============================================================
const BASE_TITLE = "AN-KAN - YS案件管理";

export function PassNag() {
  const pathname = usePathname() || "";
  const [items, setItems] = useState([]);

  const hidden = pathname.startsWith("/login") || pathname.includes("/dashboard/");

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/notifications")
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d) => alive && setItems((d.items || []).filter((n) => n.kind === "pass")))
        .catch(() => {});
    // 案件を開いた直後は確認済みになるので、少し待ってから読む
    const t = setTimeout(load, 800);
    const iv = setInterval(load, 120000);
    return () => {
      alive = false;
      clearTimeout(t);
      clearInterval(iv);
    };
  }, [pathname]);

  useEffect(() => {
    document.title = items.length ? `(${items.length}) ${BASE_TITLE}` : BASE_TITLE;
  }, [items.length]);

  if (hidden || !items.length) return null;
  const first = items[items.length - 1]; // いちばん古いもの
  const number = first.ad_number ? formatProjectNumber(first.prefix, first.ad_number) : "";

  return (
    <>
      <style>{`
        @keyframes nagIn { from { opacity:0; transform: translateY(12px) } to { opacity:1; transform:none } }
        @keyframes nagRing { 0%,100% { box-shadow: 0 0 0 0 rgba(220,38,38,.45) } 50% { box-shadow: 0 0 0 8px rgba(220,38,38,0) } }
        .nag-in { animation: nagIn .4s ease-out both, nagRing 2.2s ease-in-out 1s infinite }
      `}</style>
      <Link
        href={`/${SECRET_PATH}/projects/${first.project_id}`}
        className="nag-in group fixed bottom-5 right-5 z-50 flex items-center gap-3 bg-red-600 hover:bg-red-700 text-white rounded-2xl pl-4 pr-3 py-3 shadow-lg transition-colors max-w-[92vw]"
      >
        <span className="w-8 h-8 rounded-full bg-white text-red-600 flex items-center justify-center text-sm font-black tabular-nums shrink-0">
          {items.length}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-bold leading-tight">未確認のパスがあります</span>
          <span className="block text-[11px] text-red-100 truncate">
            {first.from_name || "だれか"}さんから {number} {first.client_name || ""}
          </span>
        </span>
        <span className="ml-1 text-xs font-bold bg-white/15 group-hover:bg-white/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1 shrink-0">
          開く <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
        </span>
      </Link>
    </>
  );
}
