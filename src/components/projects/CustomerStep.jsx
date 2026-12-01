"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";

// ============================================================
// お客様向けの「今どのステップか（イマココ）」
//   一次対応の「今後どうなるの？」に、同じ言い方で答えるためのカード
//   ステップと文は、お客様向け資料「お問い合わせから納品・製品保証までの流れ」に合わせる
//   - AN-KANの段階 → STEP1〜5
//   - STEP3の入金：支払ナビに売上が登録されていれば「入金あり」（全額でも前金でも、入れば手配開始）
//   - ADだけに出す（SP・TS は対象外）。失注・保留中は出さない
// ============================================================
const STEPS = [
  { key: "リード", n: 1, title: "お問い合わせ・概算見積" },
  { key: "打ち合わせ中", n: 2, title: "営業引継・最終見積" },
  { key: "受注済み", n: 3, title: "ご発注・請求・ご入金" },
  { key: "手配中", n: 4, title: "在庫確保・生産／納品・設置" },
  { key: "残金請求済", n: 5, title: "製品保証書のご提出" },
];

const md = (v) => {
  const m = String(v || "").match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return m ? `${+m[2]}/${+m[3]}` : "";
};

function message(step, project, paid) {
  const due = md(project.delivery_date);
  switch (step.n) {
    case 1:
      return "ご要望をもとに、概算のお見積書をお出ししている段階です。進める場合は、営業担当が引き継いでくわしい仕様をお打ち合わせします。";
    case 2:
      return "営業担当がくわしい仕様をお打ち合わせしている段階です。必要な場合は現地調査のあと、最終のお見積書をお出しします。ご確認いただけましたら、発注書（ご注文書）のご発行をお願いします。";
    case 3:
      return paid
        ? "ご発注とご入金を確認しました。これから在庫の確保・生産の手配に入ります。納品日が決まりしだいご連絡します。"
        : "ご発注ありがとうございます。ご請求書をお送りしています。ご入金を確認でき次第、在庫の確保・生産の手配に入ります。";
    case 4:
      return `在庫の確保・生産の手配を進めています。${due ? `納品は${due}ごろの予定です。` : "納品日が決まりしだいご連絡します。"}設置作業がある場合は、設置・調整まで弊社で行います。`;
    case 5:
      return "納品が完了しました。製品保証書をお送りしますので、大切に保管してください。不具合などのお問い合わせの際は、保証書に記載の「保証書番号」をお知らせください。";
    default:
      return "";
  }
}

export function CustomerStep({ project }) {
  const [copied, setCopied] = useState(false);
  const prefix = String(project?.prefix || "AD").toUpperCase();
  if (!project || prefix !== "AD" || project.lost_flag || project.hold_flag) return null;
  const step = STEPS.find((s) => s.key === project.status);
  if (!step) return null;

  const paid = project.revenue_source === "sheet" && Number(project.revenue) > 0;
  const text = message(step, project, paid);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="お客様向けのステップ">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-wider text-gray-400">お客様向け・イマココ</p>
          <p className="text-base font-bold text-gray-900">
            <span className="text-indigo-600">STEP {step.n}</span>
            <span className="text-gray-300 mx-1.5">/</span>
            {step.title}
          </p>
        </div>
        {/* 5つの点（今の位置） */}
        <ol className="flex items-center gap-1.5" aria-label={`5段階中${step.n}段目`}>
          {STEPS.map((s) => (
            <li
              key={s.n}
              title={`STEP ${s.n} ${s.title}`}
              className={`h-2 rounded-full transition-all ${
                s.n < step.n ? "w-5 bg-indigo-300" : s.n === step.n ? "w-9 bg-indigo-600" : "w-5 bg-gray-200"
              }`}
            />
          ))}
        </ol>
        {step.n === 3 && (
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-full ${
              paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
            }`}
            title="支払ナビに売上が登録されていれば入金ありとみなします（全額・前金どちらでも）"
          >
            {paid ? `ご入金あり${md(project.sales_registered_at) ? `（${md(project.sales_registered_at)}）` : ""}` : "ご入金待ち"}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
        <p className="flex-1 text-sm leading-relaxed text-gray-700">{text}</p>
        <button
          type="button"
          onClick={copy}
          className="shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 transition-colors"
          title="この文をコピー"
          aria-label="お客様向けの文をコピー"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </section>
  );
}
