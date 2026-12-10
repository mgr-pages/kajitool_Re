#!/usr/bin/env node
/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   対局の記録から、会心率の上乗せ(基礎の会心率に対する倍率)を偏りなく推定する。

   使い方: python3 tools/log-xlsx.py 記録.xlsx 記録.json && node tools/crit-fit.js 記録.json

   なぜ要るか: 記録のスプレッドシートの「会心の集計」(tools/log-collector.gs)は、値で会心かどうかを区別できる打撃だけを数える
   (会心でも非会心でも出る値(both)は、会心でない側に入れられやすいため)。ところが、落とされやすさは会心かどうかで違う。
   ねらい系はロールが小さく、ゾーンの近くで打つので、非会心の値はほとんどが「会心でも出る値」になり、多く落ちる。
   その結果、残った打撃では会心が多く見える(2026-12-10 の記録で、落とすだけの集計では ねらい系が 1.15〜1.27倍)。

   推定のしかた: 打撃ごとに、打つ前の値・7通りのロール(等確率)・ゾーン(理想値はゾーン内で一様)から、
     会心なら区別できる値になる確率 cU・会心ならどちらとも取れる値になる確率 cB(会心は理想値で止まる)、
     非会心なら区別できる値になる確率 nU・非会心ならどちらとも取れる値になる確率 nB を求め、
     起こり方(区別できる会心 / 区別できる非会心 / どちらとも取れる値)の尤度
       p·cU / (1−p)·nU / p·cB + (1−p)·nB    (p = エンジンの見込みの会心率 × 倍率の補正 s)
     を最大にする s を、区分(地金・状況・技)ごとに求める。どちらとも取れる値の打撃は、会心かどうかの入力を使わない。
     当てはめた s で予想した3つの数と実際の数も出す(合っていれば、仮定が記録と矛盾していない)。
   見込みの会心率は、記録した時のアプリの値(cr)。V5.80 より前の記録は、+400% と ねらい系が重なる時に 11倍で記録している。
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const file = process.argv[2];
if(!file){ console.error('使い方: node tools/crit-fit.js 記録.json(tools/log-xlsx.py で作る)'); process.exit(2); }
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8'), { filename: 'engine.js' });
// 打撃の取り出しは、記録のスプレッドシートの集計(log-collector.gs の critHitsOf_)と同じものを使う
let gs = fs.readFileSync(path.join(ROOT, 'tools/log-collector.gs'), 'utf8');
gs = gs.replace('pend.push({ sit, cls,', 'pend.push({ st, sit, cls,');
vm.runInThisContext(gs.split('function critAggregate_')[0], { filename: 'log-collector.gs' });
const E = s => vm.runInThisContext(s);
const G = E('G'), skillByName = E('skillByName'), getRollCandidates = E('getRollCandidates');

const R = JSON.parse(fs.readFileSync(file, 'utf8'))
  .filter(d => !String(d['ハンマー'] || '').endsWith('の針') && d['結果'] !== '試験');   // 裁縫の記録が混ざっていた時期の行を除く
const TR = { kaishin: '威力会心率上昇', shuchu: '集中力変化', tataki: 'たたき変化', modori: '戻り' };
const hits = [];
let skipped = 0;
for(const d of R){
  let j; try{ j = JSON.parse(d['手順(JSON)']); }catch(e){ continue; }
  const zones = {}; for(const [i, lo, hi] of (j.zones || [])) zones[i] = [lo, hi];
  const kotsu = d['コツ'] !== 'なし';
  critHitsOf_(d['地金特性'], d['職人Lv'], d['ハンマー'], d['できのよさ'], j.steps, h => {
    if(!h.isNew) return;                                   // 古い版の記録は、打った時の技・温度が値に付いていない
    const st = h.st, z = zones[st.mass], sk = skillByName(st.sk);
    if(!z || !sk || !sk.key) return;
    G.trait = d['地金特性']; E('simFirstMove = false');      // 開始直後の1手は critHitsOf_ が除いている
    const rolls = getRollCandidates(sk, st.hitTemp, d['地金特性'], !!st.lit);
    const x = rolls && prob(st.before, rolls, z[0], z[1], st.val);
    if(!x){ skipped++; return; }
    hits.push(Object.assign(x, { trait: d['地金特性'], sit: h.sit, cls: h.cls, sk: st.sk, cr: h.cr, crit: h.crit }));
  }, kotsu);
}
// 打つ前の情報だけで決まる、起こり方の確率(engine.js の hitOutcomes と同じ値の集まりを使う)
function prob(b, rolls, zl, zh, val){
  const PN = new Map(); for(const r of rolls) PN.set(b + r, (PN.get(b + r) || 0) + 1 / rolls.length);
  const o = E('hitOutcomes')(b, rolls, zl, zh), C = new Set(o.crit);
  const PC = new Map(), w = 1 / ((zh - zl + 1) * rolls.length);
  for(let I = zl; I <= zh; I++) for(const r of rolls){ const v = b >= I ? b : Math.min(b + 2 * r, I); PC.set(v, (PC.get(v) || 0) + w); }
  let cU = 0, cB = 0, nU = 0, nB = 0;
  for(const [v, q] of PC){ if(PN.has(v)) cB += q; else cU += q; }
  for(const [v, q] of PN){ if(C.has(v)) nB += q; else nU += q; }
  const inN = PN.has(val), inC = C.has(val);
  if(!inN && !inC) return null;
  return { obs: inN && inC ? 'B' : inC ? 'C' : 'N', cU, cB, nU, nB };
}
function ll(a, s){
  let L = 0;
  for(const h of a){
    const p = Math.min(0.999, h.cr * s);
    const q = h.obs === 'C' ? p * h.cU : h.obs === 'N' ? (1 - p) * h.nU : p * h.cB + (1 - p) * h.nB;
    L += Math.log(Math.max(q, 1e-300));
  }
  return L;
}
function fit(a){
  let best = -Infinity, bs = 1;
  for(let s = 0.3; s <= 2.0001; s += 0.005){ const L = ll(a, s); if(L > best){ best = L; bs = s; } }
  let lo = bs, hi = bs;                                    // 尤度比で 95% の範囲(対数尤度が 1.92 下がるまで)
  while(lo > 0.3 && ll(a, lo) > best - 1.92) lo -= 0.005;
  while(hi < 2 && ll(a, hi) > best - 1.92) hi += 0.005;
  return [bs, lo, hi];
}
const f2 = v => v.toFixed(2);
function line(label, a){
  if(a.length < 50) return;
  const [s, lo, hi] = fit(a);
  const U = a.filter(h => h.obs !== 'B');
  const naive = U.filter(h => h.crit).length / U.reduce((x, h) => x + h.cr, 0);
  let eC = 0, eN = 0, eB = 0;
  for(const h of a){ const p = Math.min(0.999, h.cr * s); eC += p * h.cU; eN += (1 - p) * h.nU; eB += p * h.cB + (1 - p) * h.nB; }
  const n = k => a.filter(h => h.obs === k).length;
  console.log(`${label.padEnd(16, '　')} ${String(a.length).padStart(6)}  ${f2(naive).padStart(5)}  ${f2(s)}(${f2(lo)}〜${f2(hi)})  `
    + `予想 ${eC.toFixed(0)}/${eN.toFixed(0)}/${eB.toFixed(0)} 実際 ${n('C')}/${n('N')}/${n('B')}`);
}
console.log(`対局 ${R.length}・打撃 ${hits.length}(値が候補に無く使えなかった打撃 ${skipped})`);
console.log('比 = 実際の会心率 ÷ 記録した時のエンジンの見込み。1 なら見込みどおり');
console.log('区分                         打撃数  落とすだけの比  偏りを直した比(95%)  区別できる会心/非会心/どちらとも');
const by = {};
for(const h of hits){ const k = (TR[h.trait] || h.trait) + '・' + h.sit + '・' + h.cls; (by[k] = by[k] || []).push(h); }
for(const k of Object.keys(by).sort()) line(k, by[k]);
console.log('');
for(const sit of ['ふつう', '点灯', '会心ターン']) for(const cls of ['それ以外', 'ねらい系'])
  line('全地金・' + sit + '・' + cls, hits.filter(h => h.sit === sit && h.cls === cls));
