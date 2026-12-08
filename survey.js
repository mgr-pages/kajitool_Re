/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
'use strict';
(function(){
  const form = document.getElementById('survey-form');
  const submit = document.getElementById('survey-submit');
  const ratings = { overall: null, accuracy: null, usability: null };
  const sync = () => {
    submit.disabled = !Object.values(ratings).some(Boolean) && !form.elements.text.value.trim();
  };

  // ★は1列につないだ評価。選んだ所まで塗り、見出しの右に今の値を出す。値がある時だけ「消す」を出す
  for(const group of form.querySelectorAll('[data-rating]')){
    const key = group.dataset.rating;
    const stars = [...group.querySelectorAll('.sr-stars button')];
    const val = group.querySelector('.sr-val'), clear = group.querySelector('.sr-clear');
    const paint = () => {
      const v = ratings[key];
      stars.forEach(star => {
        const n = Number(star.dataset.star);
        star.classList.toggle('on', !!v && n <= v);
        star.setAttribute('aria-checked', String(n === v));
        star.tabIndex = (v ? n === v : n === 1) ? 0 : -1;
      });
      val.textContent = v ? `${v} / 5` : '—';
      clear.hidden = !v;
      sync();
    };
    stars.forEach(star => {
      star.addEventListener('click', () => { ratings[key] = Number(star.dataset.star); paint(); });
      star.addEventListener('keydown', e => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if(!d) return;
        e.preventDefault();
        ratings[key] = Math.min(5, Math.max(1, (ratings[key] || 0) + d));
        paint(); stars[ratings[key] - 1].focus();
      });
    });
    clear.addEventListener('click', () => { ratings[key] = null; paint(); stars[0].focus(); });
    paint();
  }
  form.addEventListener('input', sync);
  form.addEventListener('submit', event => {
    event.preventDefault();
    sync();
    if(submit.disabled) return;
    submit.disabled = true;
    const answeredAt = GameLog.queueSurvey({
      ...ratings, version: (() => { try{ return JSON.parse(localStorage.getItem('appVersionV1')) || ''; }catch(e){ return ''; } })(),
      text: form.elements.text.value.trim().slice(0, 1000)
    });
    try{ localStorage.setItem('appSurveyV1', JSON.stringify({ answeredAt })); }catch(e){}
    form.reset();
    location.replace('./');
  });

  document.addEventListener('keydown', event => {
    if(event.key === 'Escape' && !event.isComposing){
      event.preventDefault();
      location.replace('./');
    }
  });
  form.reset();
  sync();
  GameLog.flush();
})();
