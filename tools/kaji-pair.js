#!/usr/bin/env node
/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   tools/kaji-measure.js の2つの記録(前・後)を、同じ種・同じ局どうしで突き合わせる。
   全体と地金ごとの率、50%・60%・70% 未満の商材の数、商材ごとの片方だけ大成功の局の数(前だけ a・後だけ b)と
   z = (b − a) / √(a + b) を出す。

   使い方: node tools/kaji-pair.js 前.json 後.json [--all]
     --all で全商材の行を出す(後の率の低い順)。無ければ z の小さい8・大きい8・後で低い10だけ。
   ・「打つ時間」の比は、2つの測定を同じ条件(ほかに重い処理が無い・同じ並列の数)で打った時だけ意味がある。
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const [fa, fb, flag] = process.argv.slice(2);
const A = JSON.parse(fs.readFileSync(fa, 'utf8')), B = JSON.parse(fs.readFileSync(fb, 'utf8'));
if(A.N !== B.N || A.seed !== B.seed) console.error('注意: 局数か種が違う');
vm.runInThisContext(fs.readFileSync(path.join(B.root, 'engine.js'), 'utf8'), { filename: 'engine.js' });
const P = vm.runInThisContext('PRESETS');
const TR = { shuchu: '集中力変化', tataki: 'たたき変化', kaishin: '威力会心率上昇', modori: '戻り' };
const ci = (k, n) => { const p = k / n, h = 1.96 * Math.sqrt(p * (1 - p) / n); return [p * 100, h * 100]; };
const rows = [];
let ta = 0, tb = 0, da = 0, db = 0, T = 0, ua = 0, ub = 0;
const byT = {};
for(const k of Object.keys(B.items)){
  if(!A.items[k]) continue;
  const ga = A.items[k].great, gb = B.items[k].great, n = Math.min(ga.length, gb.length);
  let sa = 0, sb = 0, oa = 0, ob = 0, ra = 0, rb = 0;
  for(let g = 0; g < n; g++){ sa += ga[g]; sb += gb[g]; if(ga[g] && !gb[g]) oa++; if(gb[g] && !ga[g]) ob++;
    ra += 1 - A.items[k].reached[g]; rb += 1 - B.items[k].reached[g]; }
  const z = oa + ob ? (ob - oa) / Math.sqrt(oa + ob) : 0;
  rows.push({ k, name: P[k] ? P[k].name : k, t: P[k] ? P[k].trait : '?', n, pa: 100 * sa / n, pb: 100 * sb / n, oa, ob, z, ra, rb,
              sa: (A.sec || {})[k], sb: (B.sec || {})[k] });
  ta += sa; tb += sb; da += oa; db += ob; T += n; ua += ra; ub += rb;
  const t = P[k] ? P[k].trait : '?'; (byT[t] = byT[t] || []).push(rows[rows.length - 1]);
}
const f1 = x => x.toFixed(1);
const zAll = da + db ? (db - da) / Math.sqrt(da + db) : 0;
const [pA, hA] = ci(ta, T), [pB, hB] = ci(tb, T);
console.log(`${rows.length}商材・各${A.N}局・種${A.seed}: 前 ${f1(pA)}%(±${f1(hA)}) → 後 ${f1(pB)}%(±${f1(hB)})  前だけ ${da}・後だけ ${db}・z=${zAll.toFixed(2)}  未到達 ${ua} → ${ub}`);
const avg = (xs, f) => xs.reduce((s, r) => s + f(r), 0) / xs.length;
for(const th of [50, 60, 70]) console.log(`  ${th}%未満: ${rows.filter(r => r.pa < th).length} → ${rows.filter(r => r.pb < th).length}`);
for(const t of Object.keys(byT)) console.log(`  ${TR[t] || t} ${byT[t].length}品: 平均 ${f1(avg(byT[t], r => r.pa))} → ${f1(avg(byT[t], r => r.pb))}`);
const sA = rows.reduce((s, r) => s + (r.sa || 0), 0), sB = rows.reduce((s, r) => s + (r.sb || 0), 0);
if(sA && sB) console.log(`  打つ時間(4並列の壁時計の合計): 前 ${Math.round(sA)}秒 → 後 ${Math.round(sB)}秒(×${(sB / sA).toFixed(2)})`);
console.log(`  z ≤ −2: ${rows.filter(r => r.z <= -2).length}品 / z ≥ 2: ${rows.filter(r => r.z >= 2).length}品`);
const line = r => `${r.name}(${TR[r.t] || r.t}) ${f1(r.pa)} → ${f1(r.pb)}  前だけ ${r.oa}・後だけ ${r.ob} z=${r.z.toFixed(2)}  未到達 ${r.ra} → ${r.rb}`;
const sorted = rows.slice().sort((x, y) => x.z - y.z);
if(flag === '--all'){ for(const r of rows.slice().sort((x, y) => x.pb - y.pb)) console.log(line(r)); }
else {
  console.log('--- 悪くなった方(z の小さい順 8)'); sorted.slice(0, 8).forEach(r => console.log(line(r)));
  console.log('--- 良くなった方(z の大きい順 8)'); sorted.slice(-8).reverse().forEach(r => console.log(line(r)));
  console.log('--- 後で低い 10'); rows.slice().sort((x, y) => x.pb - y.pb).slice(0, 10).forEach(r => console.log(line(r)));
}
