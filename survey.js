'use strict';
(function(){
  const form = document.getElementById('survey-form');
  const submit = document.getElementById('survey-submit');
  const ratings = { overall: null, accuracy: null, usability: null };
  const sync = () => {
    submit.disabled = !Object.values(ratings).some(Boolean) && !form.elements.text.value.trim();
  };

  for(const group of form.querySelectorAll('[data-rating]')){
    const key = group.dataset.rating;
    const buttons = group.querySelectorAll('button');
    group.addEventListener('click', event => {
      const button = event.target.closest('button');
      if(!button) return;
      const value = Number(button.dataset.star);
      ratings[key] = ratings[key] === value ? null : value;
      for(const star of buttons){
        const score = Number(star.dataset.star);
        star.textContent = score <= ratings[key] ? '★' : '☆';
        star.classList.toggle('cur', score <= ratings[key]);
        star.setAttribute('aria-pressed', score === ratings[key]);
      }
      sync();
    });
  }
  form.addEventListener('input', sync);
  form.addEventListener('submit', event => {
    event.preventDefault();
    sync();
    if(submit.disabled) return;
    submit.disabled = true;
    const answeredAt = GameLog.queueSurvey({
      ...ratings, version: (document.title.match(/V[\d.]+/) || [''])[0],
      name: form.elements.name.value.trim(),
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
