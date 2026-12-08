/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   レベルと道具を選ぶ画面(鍛冶・裁縫で共通の部品)。
   ・初めてその職人の品を作る時は、作り始める前に開く(利用者 2026-12-03「初めて開く人に対しては職人レベルおよび
     使用ハンマーが何かを選択できる画面も作り始める前に選べるようにすべき」)。設定の欄の「レベルと道具」からも同じ画面を開く。
   ・欄は3つ: レベル(1〜80)・道具の種類(銅〜光)・道具の★(★0〜★3。ゲームの「できのよさ」。主語の無い「できのよさ」
     では何の★か分からなかったので「ハンマーの★」「さいほう針の★」と書く)。
   ・3つともそろうまで主ボタンは押せない(既定値を黙って入れない)。閉じたら何も変えない。
   ・2つの職人で同じ物を別々に書くと、片方だけ直ってずれる(docs/画面の決まり.md)。この画面は両方がここを使う。
   使い方: GearSheet.open({ title, levelLabel, toolLabel, level, tool, star, okLabel, onOk(level, tool, star) })
     tool は道具のキー(copper・iron・silver・platinum・super・miracle・light。鍛冶の HAMMERS・裁縫の NEEDLES と同じ)。
   ===================================================================== */
'use strict';
const GearSheet = (function(){
  const TOOLS = [['copper', '銅'], ['iron', '鉄'], ['silver', '銀'], ['platinum', 'プラチナ'],
                 ['super', '超'], ['miracle', '奇跡'], ['light', '光']];
  let cur = null;   // 開いている間の選択: { tool, star, onOk }
  const $ = id => document.getElementById(id);

  // 画面の部品は、初めて開く時に作る(2つのページの HTML に同じ物を書かない)
  function build(){
    if($('gearModal')) return;
    const m = document.createElement('div');
    m.className = 'modal'; m.id = 'gearModal';
    m.innerHTML = `<div class="pad gear-pad" role="dialog" aria-labelledby="gearTitle">
        <button class="pad-close" type="button" data-act="close">閉じる</button>
        <div class="pad-hd gear-title" id="gearTitle"></div>
        <label class="gear-sec"><span class="gear-h" id="gearLvH"></span>
          <input type="number" class="gear-lv" id="gearLv" inputmode="numeric" pattern="[0-9]*" min="1" max="80" placeholder="1〜80"></label>
        <div class="gear-sec"><div class="gear-h" id="gearToolH"></div><div class="gear-opts" id="gearTool"></div></div>
        <div class="gear-sec"><div class="gear-h" id="gearStarH"></div><div class="gear-opts stars" id="gearStar"></div></div>
        <button class="calc gear-ok" type="button" id="gearOk" data-act="ok"></button>
      </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if(e.target === m){ close(); return; }
      const b = e.target.closest('button');
      if(!b || !cur) return;
      if(b.dataset.act === 'close') close();
      else if(b.dataset.act === 'ok') ok();
      else if(b.dataset.tool){ cur.tool = b.dataset.tool; sync(); }
      else if(b.dataset.star !== undefined){ cur.star = Number(b.dataset.star); sync(); }
    });
    $('gearLv').addEventListener('input', sync);
    // 数字の欄で決定(Enter)を押した時も、そろっていれば決める
    $('gearLv').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); ok(); } });
  }
  // 入れたレベル。1〜80 の整数でなければ null
  function levelOf(){
    const v = $('gearLv').value.trim();
    if(!/^\d{1,2}$/.test(v)) return null;
    const n = Number(v);
    return n >= 1 && n <= 80 ? n : null;
  }
  function ready(){ return !!(cur && levelOf() && cur.tool && Number.isInteger(cur.star)); }
  function sync(){
    if(!cur) return;
    $('gearTool').querySelectorAll('button').forEach(b => b.classList.toggle('cur', b.dataset.tool === cur.tool));
    $('gearStar').querySelectorAll('button').forEach(b => b.classList.toggle('cur', Number(b.dataset.star) === cur.star));
    $('gearLv').classList.toggle('bad', $('gearLv').value !== '' && !levelOf());
    $('gearOk').disabled = !ready();
  }
  function open(opt){
    build();
    cur = { tool: opt.tool || null, star: Number.isInteger(opt.star) ? opt.star : null, onOk: opt.onOk };
    $('gearTitle').textContent = opt.title;
    $('gearLvH').textContent = opt.levelLabel;
    $('gearToolH').textContent = opt.toolLabel;
    $('gearStarH').textContent = opt.toolLabel + 'の★';
    $('gearLv').value = opt.level ? String(opt.level) : '';
    $('gearTool').innerHTML = TOOLS.map(([id, nm]) => `<button type="button" class="cand" data-tool="${id}">${nm}</button>`).join('');
    $('gearStar').innerHTML = [0, 1, 2, 3].map(s => `<button type="button" class="cand" data-star="${s}" aria-label="星 ${s}">${s}</button>`).join('');
    $('gearOk').textContent = opt.okLabel;
    sync();
    openCraftSheet('gearModal');
  }
  function close(){
    closeCraftSheet('gearModal');
    cur = null;
  }
  function ok(){
    if(!ready()) return;
    const f = cur.onOk, lv = levelOf(), tool = cur.tool, star = cur.star;
    close();
    f(lv, tool, star);
  }
  function isOpen(){ const m = $('gearModal'); return !!(m && m.classList.contains('show')); }
  return { open, close, isOpen, TOOLS };
})();
