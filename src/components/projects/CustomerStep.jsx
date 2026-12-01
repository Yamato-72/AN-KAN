"use client";
import { useStockSummary } from "@/lib/stockSummary";


// ============================================================
// お客様向けの「今どのステップか（イマココ）」
//   一次対応の「今後どうなるの？」に、資料と同じSTEPで答えるためのカード
//   （具体的な日付は入荷予定日が決まらないと言えないので、お客様向けの文は出さない）
//   ステップと文は、お客様向け資料「お問い合わせから納品・製品保証までの流れ」に合わせる
//   - AN-KANの段階 → STEP1〜6（手配中は物の状態で「在庫確保・生産」と「納品・設置作業」に分ける）
//   - STEP3の入金：支払ナビに売上が登録されていれば「入金あり」（全額でも前金でも、入れば手配開始）
//   - ADだけに出す（SP・TS は対象外）。失注・保留中は出さない
// ============================================================
// STEPの名前と中身は、坂下さんの資料「お問い合わせから納品・製品保証までの流れ」の表（左の列）と同じにする
//   社内の段階名（手配中など）は出さない。日付の約束になることは書かない
const STEPS = [
  {
    key: "リード", n: 1, title: "お問い合わせ・概算見積", short: "お問い合わせ",
    customer: ["ご希望の製品・台数・設置場所などのご要望をお知らせいただく"],
    us: ["ヒアリング内容をもとに、概算お見積書を提出する"],
  },
  {
    key: "打ち合わせ中", n: 2, title: "営業引継・最終見積提出", short: "最終見積",
    customer: ["詳細仕様のお打ち合わせ", "（必要な場合）現地調査の日程調整・お立ち会い"],
    us: ["専任の営業担当者へ引き継ぐ", "現地調査が必要な場合は、実施後に最終お見積書を提出する"],
  },
  {
    key: "受注済み", n: 3, title: "ご発注・請求・ご入金", short: "発注・入金",
    customer: ["最終お見積りを確認のうえ、発注書（ご注文書）をご発行いただく", "お取引条件書類・機器導入ご案内書に署名捺印して返送いただく", "請求書の受領後、お支払い（ご入金）"],
    us: ["発注書を受領後、請求書を提出する", "ご入金（全額または前金）の確認をもって、在庫の確保・生産を開始する"],
  },
  {
    key: "手配中:生産", n: 4, title: "在庫確保・生産", short: "生産・輸送",
    customer: ["特になし（お待ちいただく段階）"],
    us: ["在庫の確保、または海外での生産・輸送を進める", "海外生産・船便のため、天候や税関の影響で前後することがある", "具体的な日程は、入荷予定日が決まってから営業がお伝えする"],
  },
  {
    key: "手配中:納品", n: 5, title: "納品・設置作業", short: "納品・設置",
    customer: ["納品日の確定とお受け取り", "設置工事がある場合は、作業スペースの確保"],
    us: ["倉庫で検品のうえ、製品を納品する（設置作業がある場合は設置・調整まで）"],
  },
  {
    key: "残金請求済", n: 6, title: "製品保証書のご提出", short: "保証書",
    customer: ["製品保証書を大切に保管していただく（故障時は保証書番号が必要）"],
    us: ["納品完了後、製品保証書を提出する"],
  },
];

const md = (v) => {
  const m = String(v || "").match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return m ? `${+m[2]}/${+m[3]}` : "";
};

// 手配中は「物の状態」で2つに分ける：まだ生産・輸送中の物がある → STEP4、全部倉庫に入った → STEP5
function stepKeyOf(status, stock) {
  if (status !== "手配中") return status;
  if (stock && stock.total > 0 && !(stock.production > 0)) return "手配中:納品";
  return "手配中:生産"; // 生産・輸送中がある、または物の状態がまだ分からない
}

export function CustomerStep({ project }) {
  const stock = useStockSummary(project?.prefix, project?.ad_number);
  const prefix = String(project?.prefix || "AD").toUpperCase();
  if (!project || prefix !== "AD" || project.lost_flag || project.hold_flag) return null;
  const step = STEPS.find((s) => s.key === stepKeyOf(project.status, stock));
  if (!step) return null;

  const paid = project.revenue_source === "sheet" && Number(project.revenue) > 0;

  const next = STEPS.find((s) => s.n === step.n + 1);
  return (
    <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4 sm:p-5" aria-label="お客様向けの流れ（イマココ）">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <p className="text-xs font-bold text-gray-500">
          お客様向けの流れ<span className="font-normal text-gray-400 ml-2">「今後どうなるの？」と聞かれたら、この段を案内してください</span>
        </p>
        {step.n === 3 && (
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-full ${paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
            title="支払ナビに売上が登録されていれば入金ありとみなします（全額・前金どちらでも）"
          >
            {paid ? `ご入金あり${md(project.sales_registered_at) ? `（${md(project.sales_registered_at)}）` : ""}・手配を始められます` : "ご入金待ち"}
          </span>
        )}
      </div>

      {/* 5つのSTEP（名前つき）。今の段を強調 */}
      <ol className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 gap-y-3" aria-label={`6段階中${step.n}段目`}>
        {STEPS.map((s) => {
          const now = s.n === step.n, done = s.n < step.n;
          return (
            <li
              key={s.n}
              className={`relative rounded-lg px-2 py-2 text-center transition-colors ${
                now ? "bg-indigo-600 text-white shadow-sm" : done ? "bg-indigo-50 text-indigo-400" : "bg-gray-50 text-gray-400"
              }`}
              aria-current={now ? "step" : undefined}
            >
              {now && <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white ring-2 ring-white">イマココ</span>}
              <span className="block text-[10px] font-bold tracking-wider opacity-80">STEP {s.n}</span>
              <span className="block text-xs sm:text-sm font-bold leading-tight mt-0.5">
                <span className="sm:hidden">{s.short}</span>
                <span className="hidden sm:inline">{s.title}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {/* 今の段の中身（資料の表と同じ） */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-gray-50 px-3 py-2.5">
          <p className="text-[11px] font-bold text-gray-500 mb-1">お客様にしていただくこと</p>
          <ul className="text-sm text-gray-800 space-y-0.5 list-disc pl-4">{step.customer.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div className="rounded-lg bg-gray-50 px-3 py-2.5">
          <p className="text-[11px] font-bold text-gray-500 mb-1">弊社が行うこと</p>
          <ul className="text-sm text-gray-800 space-y-0.5 list-disc pl-4">{step.us.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
      {next && (
        <p className="mt-3 text-xs text-gray-500">
          次は <span className="font-bold text-gray-700">STEP {next.n}「{next.title}」</span> に進みます。
        </p>
      )}
    </section>
  );
}
