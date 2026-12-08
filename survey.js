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
