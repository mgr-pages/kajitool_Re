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
  const kOn = kaji && kaji.preset && Array.isArray(kaji.masses) && kaji.masses.length
    && (kLog || (Array.isArray(kaji.hist) && kaji.hist.length) || kaji.masses.some(m => m && m.current > 0) || kaji.temp !== 1000);
  const sOn = sew && sew.recipeId && sew.g && (sLog || sew.g.turn > 0 || (Array.isArray(sew.g.cum) && sew.g.cum.some(c => c > 0)));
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
    el.innerHTML = `${title} ・ 画面 ${js} ・ 見た目 ${css}`
      + (js !== css ? '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>' : '');
  }
})();
