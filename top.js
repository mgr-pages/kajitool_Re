/* =====================================================================
   トップページ(index.html)。鍛冶と裁縫のどちらを使うかを選ぶ。
   ・打ちかけ・縫いかけの盤がある職人には、その品の名前を出す(「打ちかけ: ネビュラスブレード」)。
     盤の保存(各画面の SKEY)に品があり、打ち始めている(記録がある・値を入れた)時だけ。盤の無い記録だけでは出さない。
   ・一番下に版を出す(各画面の設定欄と同じ形)。
   ===================================================================== */
'use strict';
(function(){
  const rd = k => { try{ return JSON.parse(localStorage.getItem(k)); }catch(e){ return null; } };
  // 盤の保存(ui.js・sew-ui.js の SKEY)と、打ち始めた後・結果を選ぶまでの記録(gamelog.js の GLOG_CUR・sew-ui.js の SEW_LOG_CUR)
  const kaji = rd('kajiAdvisorStateV1'), kLog = !!rd('kajiAdvisorLogCurV1');
  const sew = rd('sewAdvisorStateV1'), sLog = !!rd('sewAdvisorLogCurV1');
  let kOn = false;
  if(kaji?.preset && Array.isArray(kaji.masses) && [6,8].includes(kaji.masses.length) && kaji.masses.every(Boolean)){
    const preset = PRESETS[kaji.preset];
    const savedLevel = kaji.v >= 2 ? kaji.levels?.[preset?.job || 'custom'] : Math.round(Number(kaji.level));
    const level = savedLevel >= 1 && savedLevel <= 80 ? savedLevel : 80;
    const board = { ...kaji, trait:kaji.trait || preset?.trait || 'shuchu' };
    if(level < HS_SKILL.lv){ board.hs = 0; board.hsUsed = false; }
    kOn = kajiBoardTouched(board, kajiStartingFocus(level, HAMMERS[kaji.hammerId] ? kaji.hammerId : G.hammerId), kaji.lit, kLog);
  }
  const sOn = !!sew?.recipeId && Array.isArray(sew.g?.cum) && sewBoardTouched(sew, sLog);
  const put = (id, on, word, name) => {
    const el = document.getElementById(id);
    if(el && on) el.textContent = word + (name ? ': ' + name : '');
  };
  put('st-kaji', kOn, '打ちかけ', kaji && kaji.name);
  put('st-sew', sOn, '縫いかけ', sew && sew.recipeName);
  const el = document.getElementById('v-ver');
  if(el){
    const me = document.querySelector('script[src^="top.js"]');
    const js = me ? ((me.getAttribute('src').split('?v=')[1]) || '—') : '—';
    const css = getComputedStyle(document.documentElement).getPropertyValue('--css-ver').trim().replace(/"/g, '') || '—';
    const title = (document.title.match(/V[\d.]+/) || [''])[0];
    el.innerHTML = title
      + (js !== css ? '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>' : '');
  }
})();
