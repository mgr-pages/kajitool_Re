/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   トップページ(index.html)。鍛冶と裁縫のどちらを使うかを選ぶ。
   ・打ちかけ・縫いかけの盤がある職人には、その品の名前を出す(「打ちかけ: ネビュラスブレード」)。
     盤の保存(各画面の SKEY)の touched は「最初から」が押せる時に立つ。旧保存では記録や盤の値を見る。
   ・一番下に版を出す(各画面の設定欄と同じ形)。
   ===================================================================== */
'use strict';
(function(){
  const rd = k => { try{ return JSON.parse(localStorage.getItem(k)); }catch(e){ return null; } };
  // 盤の保存(ui.js・sew-ui.js の SKEY)と、打ち始めた後・結果を選ぶまでの記録(gamelog.js の GLOG_CUR・sew-ui.js の SEW_LOG_CUR)
  const kaji = rd('kajiAdvisorStateV1'), kLog = !!rd('kajiAdvisorLogCurV1');
  const sew = rd('sewAdvisorStateV1'), sLog = !!rd('sewAdvisorLogCurV1');
  const kOn = kaji?.preset && Array.isArray(kaji.masses) && kaji.masses.length
    && (kaji.touched ?? (kLog || !!kaji.hist?.length || kaji.masses.some(m => m && m.current > 0)
      || kaji.temp !== 1000));
  const sOn = sew?.recipeId && sew.g
    && (sew.touched ?? (sLog || sew.g.turn > 0 || (Array.isArray(sew.g.cum) && sew.g.cum.some(c => c > 0))));
  const put = (id, on, word, name) => {
    const el = document.getElementById(id);
    if(el && on) el.textContent = word + (name ? ': ' + name : '');
  };
  put('st-kaji', kOn, '打ちかけ', kaji && kaji.name);
  put('st-sew', sOn, '縫いかけ', sew && sew.recipeName);
  const dot = document.getElementById('survey-dot');
  function showSurveyDot(){ dot.hidden = !!rd('appSurveyV1')?.answeredAt; }
  showSurveyDot();
  window.addEventListener('pageshow', showSurveyDot);
  const el = document.getElementById('v-ver');
  if(el){
    const me = document.querySelector('script[src^="top.js"]');
    const js = me ? ((me.getAttribute('src').split('?v=')[1]) || '—') : '—';
    const css = getComputedStyle(document.documentElement).getPropertyValue('--css-ver').trim().replace(/"/g, '') || '—';
    const title = (document.title.match(/V[\d.]+/) || [''])[0];
    try{ localStorage.setItem('appVersionV1', JSON.stringify(title)); }catch(e){}   // アンケートの記録に付ける版(アンケートの画面には出さない)
    el.innerHTML = title
      + (js !== css ? '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>' : '');
  }
})();
