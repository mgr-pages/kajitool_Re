#!/usr/bin/env node
/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   2つの版のエンジンを比べるための測定(先読みなし・乱数テープ・職人Lv80・光のハンマー★3・コツあり・必殺なし)。
   指定したリポジトリ(別の版は git worktree で取り出す)の tools/kaji-batch.js で全商材(または一覧の商材)を打ち、
   局ごとの結果(大成功・到達・超過・誤差・残り集中力)を JSON に残す。突き合わせは tools/kaji-pair.js。

   使い方(どこからでも):
     git worktree add --detach ../前の版 origin/main
     node tools/kaji-measure.js ../前の版 前.json 1000 30001
     node tools/kaji-measure.js .        後.json 1000 30001
     node tools/kaji-pair.js 前.json 後.json
   引数: <リポジトリ> <出力.json> <局数> <種> ['<重み JSON>'] [商材の一覧のファイル(1行に1つ)]
   ・12商材ずつ、4並列(POOL_PROCS で変えられる)で打つ。途中で止まっても、同じ引数で続きから打てる(済んだ商材は飛ばす)。
   ・同じ種なら局 g の乱数テープは同じなので、2つの版の差は同じ局どうしで比べられる。
   ・走っている間に、測っているリポジトリの engine.js を変えない(後の組だけ別の版になる)。worktree の写しで測ると安全。
   ・2026-12-04(V5.40)の確かめに使った(V5.40 の版の全179商材×1000局は、4コアで約15分)。
   ===================================================================== */
'use strict';
const fs = require('fs'), path = require('path');
const [root, out, nA, seedA, pJ, listF] = process.argv.slice(2);
if(!seedA){ console.error('使い方: node tools/kaji-measure.js <リポジトリ> <出力.json> <局数> <種> [重み] [一覧]'); process.exit(2); }
const N = +nA, seed = +seedA, params = JSON.parse(pJ || '{}');
const R = path.resolve(root);
const { runKaji } = require(path.join(R, 'tools/kaji-batch.js'));
const vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(R, 'engine.js'), 'utf8'), { filename: 'engine.js' });
const ORDER = vm.runInThisContext('PRESET_ORDER');
const items = listF ? fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : ORDER.slice();
const res = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { root: R, N, seed, params, items: {}, sec: {} };
if(res.N !== N || res.seed !== seed || JSON.stringify(res.params) !== JSON.stringify(params)){ console.error('出力の条件が違う: ' + out); process.exit(2); }
const todo = items.filter(k => !res.items[k]);
const GROUP = 12;
(async () => {
  for(let i = 0; i < todo.length; i += GROUP){
    const grp = todo.slice(i, i + GROUP);
    const t0 = Date.now();
    const rows = await runKaji({ items: grp, N, seed, variants: [params], quiet: true, label: 'measure' });
    const sec = (Date.now() - t0) / 1000;
    for(const k of grp){
      const g = rows[k].map(r => r[0]);
      res.items[k] = { great: g.map(x => x.great), reached: g.map(x => x.reached), over: g.map(x => x.over), err: g.map(x => x.err), focus: g.map(x => x.focus) };
      res.sec[k] = sec / grp.length;
    }
    fs.writeFileSync(out + '.tmp', JSON.stringify(res)); fs.renameSync(out + '.tmp', out);
    const done = Object.keys(res.items).length;
    process.stderr.write(`${new Date().toTimeString().slice(0, 8)} 済 ${done}/${items.length}(この組 ${grp.length}品 ${Math.round(sec)}秒)\n`);
  }
  console.log('終わり ' + out);
})().catch(e => { console.error(e); process.exit(1); });
