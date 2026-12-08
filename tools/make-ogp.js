#!/usr/bin/env node
/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   X などで URL を貼った時に出るカードの絵(ogp.jpg 1200×630)を、トップページから作る。
   使い方(リポジトリの直下で): node tools/make-ogp.js
   トップページ(index.html)を Chromium で開き、カード向けに組み直して撮る。
   Playwright が要る(npm の全体に入っているものを使う。このリポジトリには依存を増やさない)。
   フォント: 中国語のフォントで描かない(CLAUDE.md)。撮る前に fc-match "sans-serif:lang=ja" が
   日本語のフォント(この入れ物では IPAPGothic)を指すことを確かめる。
   index.html・kaji.html・sew.html の og:image がこの絵を指す。絵を作り直したら、og:image の ?v= の数を1つ上げる
   (X などは同じ URL の絵を覚えていて、作り直しても前の絵を出すことがあるため)。
   ===================================================================== */
'use strict';
const path = require('path'), { execSync } = require('child_process');
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
const ROOT = path.join(__dirname, '..');

// カードの一言(画面には出さない。カードの絵の中だけ)
const SUB = 'ドラクエ10の鍛冶・裁縫で、大成功をめざす打ち方を一手ずつ提案';

// トップページをカード向けに組み直す: 背景の絵を全幅に広げ、題名を大きく、アンケート・版は隠す
const CSS = `
.top-survey,.top-ver,.craft-st{display:none!important}
.pg-top body{padding:0!important;overflow:hidden}
.pg-top body::before{width:100%!important;height:630px!important;mask-image:none!important;
  background-image:linear-gradient(90deg,rgba(243,234,218,.9),transparent 22% 78%,rgba(243,234,218,.9)),
    linear-gradient(180deg,rgba(250,244,233,.82),rgba(250,244,233,.35) 38%,transparent 60%),var(--workshop-art)!important;
  background-size:cover!important;background-position:center,center,center 58%!important}
.top{max-width:820px!important;padding:30px 20px 0!important}
.top-hd{min-height:0!important;margin:0 0 118px!important}
.top-emblem{width:66px!important;height:66px!important;margin-bottom:12px!important;animation:none!important}
.top-title{font-size:40px!important}
.ogp-sub{margin-top:14px;font-size:24px;font-weight:800;color:#4a2f1f;
  text-shadow:0 0 6px #fbf4e6,0 0 14px #fbf4e6,0 0 20px #fbf4e6}
.top-crafts{gap:28px!important}
.craft{min-height:196px!important;opacity:.97}
.craft-nm{font-size:30px!important}
`;

(async () => {
  const font = execSync('fc-match "sans-serif:lang=ja" || true').toString();
  console.log('日本語の既定のフォント: ' + font.trim());
  const browser = await chromium.launch();
  // 前の訪問の記録(「続きから」の印など)が写らないよう、まっさらな状態で開く
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto('file://' + path.join(ROOT, 'index.html'));
  await page.addStyleTag({ content: CSS });
  await page.evaluate(sub => {
    const d = document.createElement('div');
    d.className = 'ogp-sub'; d.textContent = sub;
    document.querySelector('.top-title').after(d);
  }, SUB);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const out = path.join(ROOT, 'ogp.jpg');
  await page.screenshot({ path: out, type: 'jpeg', quality: 88 });
  await browser.close();
  console.log('作った: ogp.jpg (1200×630)');
})();
