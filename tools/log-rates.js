#!/usr/bin/env node
/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   対局の記録から、商材ごとの実戦の大成功率を出す(engine.js の PRESET_RATES に使う)。

   使い方: python3 tools/log-xlsx.py 記録.xlsx 記録.json && node tools/log-rates.js 記録.json [最低の局数 100] [職人Lv 80]
   ・数えるのは、光のハンマー★3・職人Lv(既定 80)以上で、結果(大成功・成功・失敗)を選んだ局。途中でやめた局は数に入れず、別に出す。
   ・最低の局数以上の商材に「目安」の値(5%刻み、ちょうど中間は低い方)を出す。95%の範囲は Wilson の式。
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const [file, minA, lvA] = process.argv.slice(2);
if(!file){ console.error('使い方: node tools/log-rates.js 記録.json [最低の局数] [職人Lv]'); process.exit(2); }
const MIN = +minA || 100, LV = +lvA || 80;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8'), { filename: 'engine.js' });
const P = vm.runInThisContext('PRESETS'), GR = vm.runInThisContext('PRESET_GREEDY');
const wil = (k, n) => { const p = k / n, z = 1.96, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d,
  h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [c - h, c + h]; };
const R = JSON.parse(fs.readFileSync(file, 'utf8')).filter(d => !String(d['ハンマー'] || '').endsWith('の針') && d['結果'] !== '試験'
  && d['ハンマー'] === 'light' && +d['できのよさ'] === 3 && +d['職人Lv'] >= LV);
const by = {};
for(const d of R) (by[d['素材']] = by[d['素材']] || []).push(d);
const rows = Object.entries(by).map(([k, a]) => {
  const fin = a.filter(d => ['大成功', '成功', '失敗'].includes(d['結果'])), g = fin.filter(d => d['結果'] === '大成功').length;
  return { k, name: P[k] ? P[k].name : k, n: fin.length, g, quit: a.length - fin.length, devs: new Set(fin.map(d => d['端末の番号(匿名)'])).size };
}).filter(r => r.n >= 20).sort((a, b) => b.n - a.n);
console.log(`光のハンマー★3・職人Lv${LV}以上。目安は ${MIN}局以上の商材だけ`);
for(const r of rows){
  const p = 100 * r.g / r.n, ci = wil(r.g, r.n), x = p / 5, fl = Math.floor(x);
  const step = 5 * (x - fl > 0.5 ? fl + 1 : fl);        // 5%刻み。ちょうど中間は低い方
  console.log(`${r.name.padEnd(12, '　')} ${String(r.n).padStart(4)}局 ${p.toFixed(1).padStart(5)}%(${(100 * ci[0]).toFixed(0)}〜${(100 * ci[1]).toFixed(0)}%)`
    + ` 途中でやめた ${r.quit}・端末 ${r.devs}・簡易 ${GR[r.k]}%${r.n >= MIN ? `  → 目安 ${step}%(キー ${r.k})` : ''}`);
}
