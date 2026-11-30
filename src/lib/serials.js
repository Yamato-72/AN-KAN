// シリアルを見やすくまとめる（表示用）
//   YS0566-11, YS0566-12, … YS0566-20 → 「YS0566-11〜20」
//   形がちがうもの（YS0643 や YS0643(2-5) など）はそのまま並べる
export function compactSerials(list) {
  const out = [];
  const groups = new Map(); // base -> 番号の配列
  (list || []).forEach((s) => {
    const m = String(s).match(/^(.*?)-(\d+)$/);
    if (!m) { out.push({ key: s, text: s }); return; }
    if (!groups.has(m[1])) { groups.set(m[1], []); out.push({ key: m[1], base: m[1] }); }
    groups.get(m[1]).push(parseInt(m[2], 10));
  });
  return out
    .map((o) => {
      if (!o.base) return o.text;
      const nums = [...new Set(groups.get(o.base))].sort((a, b) => a - b);
      const parts = [];
      let a = nums[0], b = nums[0];
      for (let i = 1; i <= nums.length; i++) {
        if (nums[i] === b + 1) { b = nums[i]; continue; }
        parts.push(a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}〜${b}`);
        a = b = nums[i];
      }
      return `${o.base}-${parts.join(", ")}`;
    })
    .join("　");
}
