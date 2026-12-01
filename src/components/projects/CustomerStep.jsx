"use client";


// ============================================================
// お客様向けの「今どのステップか（イマココ）」
//   一次対応の「今後どうなるの？」に、資料と同じSTEPで答えるためのカード
//   （具体的な日付は入荷予定日が決まらないと言えないので、お客様向けの文は出さない）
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

export function CustomerStep({ project }) {
  const prefix = String(project?.prefix || "AD").toUpperCase();
  if (!project || prefix !== "AD" || project.lost_flag || project.hold_flag) return null;
  const step = STEPS.find((s) => s.key === project.status);
  if (!step) return null;

  const paid = project.revenue_source === "sheet" && Number(project.revenue) > 0;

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
    </section>
  );
}
