/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
// 画面の決まり(CLAUDE.md の「守ること」・docs/画面の決まり.md)を、コードから機械で確かめる(ブラウザは使わない)。
//   使い方: node tests/ui-rules.js   (違反があれば内容を出して 1 で終わる)
// 決まりが文章だけだと、前からのコードに残った違反に気づけなかった(2026-12-03 の見直し。引き継ぎ資料の 11)。
// ここに書いた決まりは、破ると試験が止まる。画面の流れ(品を選ぶ・初回の設定・取り消し)は tools/first-run.js で確かめる。
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// コメントを除く(文字列・テンプレートの中の // や /* は残す)
function stripJs(src){
  let out = '', i = 0, q = null;
  while(i < src.length){
    const c = src[i], d = src[i + 1];
    if(q){
      out += c;
      if(c === '\\'){ out += d || ''; i += 2; continue; }
      if(c === q) q = null;
      i++; continue;
    }
    if(c === '"' || c === "'" || c === '`'){ q = c; out += c; i++; continue; }
    if(c === '/' && d === '/'){ while(i < src.length && src[i] !== '\n') i++; continue; }
    if(c === '/' && d === '*'){ const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
    out += c; i++;
  }
  return out;
}
const stripHtml = src => src.replace(/<!--[\s\S]*?-->/g, '');

const UI_JS = ['ui.js', 'sew-ui.js', 'gear.js', 'craft-ui.js', 'top.js', 'gamelog.js', 'survey.js'];
const PAGES = ['index.html', 'kaji.html', 'sew.html', 'survey.html'];
const code = Object.fromEntries(UI_JS.map(f => [f, stripJs(read(f))]));
const page = Object.fromEntries(PAGES.map(f => [f, stripHtml(read(f))]));
const all = Object.assign({}, code, page);

let ng = 0;
function check(cond, msg){ console.log((cond ? 'ok  ' : 'NG  ') + msg); if(!cond) ng++; }
function nowhere(re, msg, files){
  const hits = [];
  for(const [f, s] of Object.entries(files || all)) if(re.test(s)) hits.push(f);
  check(!hits.length, msg + (hits.length ? ' → ' + hits.join(', ') : ''));
}

// 1. 確かめ・警告の画面を出さない(「取り消す」で戻す。決まりの「確かめの画面の代わりに取り消す」)
nowhere(/\b(confirm|alert|prompt)\s*\(/, 'ブラウザの確かめ・警告の画面(confirm・alert・prompt)を使っていない', code);

// 2. 主語の無い「できのよさ」を画面に出さない(何の★か分からなかった。利用者 2026-12-03)
nowhere(/できのよさ/, '画面に「できのよさ」が無い(「ハンマーの★」「さいほう針の★」と書く)');

// 3. やめた案内・注意書きの文が戻っていない(主ボタンの一言・盤の印・欄の値で分かる)
for(const t of ['職人を選んでください', '「推奨手を計算」を押してください', '仕上げてください', 'ゲームと違う時は',
                '当たらなかったマスはそのまま', '温度・集中力は反映済み', 'レシピを選んでください', '(リセットしない)',
                'タップで選び直し'])
  nowhere(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `案内の文「${t}」が無い`);

// 画面の操作名・見出しとキャッシュ警告だけを許す。コンソールの診断は画面に出ない。
const cacheWarning = '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>';
const withoutAllowed = Object.fromEntries(Object.entries(all).map(([file, src]) => [file,
  src.replaceAll(cacheWarning, '')
    .replace(/console\.warn\([^\n]*\);/g, '')
    .replace(/(['"])推奨手を計算\1/g, '')
    .replace(/>推奨(?:手を計算|手順\(目安\)|手の正確性)</g, '><')
    .replace(/aria-label="推奨手の正確性"/g, '')   // アンケートの項目の名前(読み上げ用の名前にも同じ名前を付ける)
]));
nowhere(/ください|推奨/, '画面に「ください」「推奨」の案内が無い', withoutAllowed);

// 主ボタンを組み立てる関数の sub (プロパティ・代入)だけを調べる。
const primary = {};
for(const [file, name] of [['ui.js', 'primaryAction'], ['sew-ui.js', 'syncPrimary']]){
  const body = code[file].match(new RegExp(`^function ${name}\\(\\)\\{([\\s\\S]*?)^\\}`, 'm'));
  check(!!body, `${file}: 主ボタンの補足を点検する関数がある`);
  primary[file] = body ? body[1] : '';
}
nowhere(/\bsub\s*[:=]\s*[^,;]*?(['"`])(?:推奨手を計算|結果の入力へ|結果を選ぶ)\1/,
        '主ボタンの補足に押した後の案内(推奨手を計算・結果の入力へ・結果を選ぶ)が無い', primary);

// 4. 鍛冶と裁縫で同じ部品・同じ作り(片方だけ直ってずれないように)
for(const f of ['kaji.html', 'sew.html']){
  const s = page[f];
  check(/<script src="gear\.js\?v=/.test(s), `${f}: レベルと道具の画面(gear.js)を読み込む`);
  for(const id of ['s-gear', 'v-gear2', 's-kotsu', 'resetBtn', 'skAcc', 'outcomeTitle', 'outcomeRow', 'pkSearch', 'undoBtn', 'calcBtn'])
    check(new RegExp(`id="${id}"`).test(s), `${f}: 部品 #${id} がある`);
  for(const id of ['s-level', 's-hammer', 's-needle', 's-star'])
    check(!new RegExp(`id="${id}"`).test(s), `${f}: 古い設定の欄 #${id} が無い(gear.js の画面で選ぶ)`);
  check(/onclick="closeOutcome\(\)">戻る</.test(s), `${f}: 結果の選択の戻るボタンは「戻る」`);
}
check(/function withOutcome\(/.test(code['ui.js']) && /function withOutcome\(/.test(code['sew-ui.js']),
      '切り替え・最初から は両方とも withOutcome(記録の前は取り消し・後は結果)を通る');
check(/GearSheet\.open\(/.test(code['ui.js']) && /GearSheet\.open\(/.test(code['sew-ui.js']), '両方とも GearSheet でレベルと道具を選ぶ');

// 5. 中国語のフォントを指定しない(厳禁。CLAUDE.md)
const css = stripJs(read('style.css')) + stripJs(read('sew.css'));
nowhere(/(Noto (Sans|Serif)( CJK)? (SC|TC|HK)|Source Han (Sans|Serif) (SC|TC|CN|HK)|Microsoft YaHei|Microsoft JhengHei|SimSun|SimHei|NSimSun|KaiTi|FangSong|PingFang|Hiragino Sans GB|STHeiti|STSong|WenQuanYi|wqy|Heiti SC|Songti SC|DengXian|Unifont)/i,
        'CSS に中国語のフォントを指定していない', { 'style.css+sew.css': css });

// 6. 試験や作業用の道具を、配布するファイルの版の印の計算に入れ忘れていない(新しい部品は印に入れる)
check(/'gear\.js'/.test(read('tools/stamp.py')), 'gear.js は tools/stamp.py の印の計算に入っている');

console.log(ng ? `\n${ng} 件 NG` : '\nすべて ok');
process.exit(ng ? 1 : 0);
