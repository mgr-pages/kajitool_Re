/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
// 計算結果で盤を書き直しても、入力時の動きは残り時間だけ続ける。
const craftCellEffects = new WeakMap();
function paintCraftBoard(board, html){
  board.innerHTML = html;
  const effects = craftCellEffects.get(board);
  if(!effects) return;
  for(const [selector, effect] of effects){
    const cell = board.querySelector(selector);
    const elapsed = performance.now() - effect.start;
    if(elapsed >= effect.duration || cell?.querySelector('.cur,.rem')?.textContent !== effect.value){
      effects.delete(selector);
      continue;
    }
    playCraftCellEffect(cell, effect.name, elapsed);
  }
}

function playCraftCellEffect(cell, name, elapsed){
  cell.style.setProperty('--fx-delay', `-${elapsed}ms`);
  cell.classList.add(name);
  cell.addEventListener('animationend', () => cell.classList.remove(name), { once:true });
}

// 鍛冶・裁縫で共通の画面効果。再描画後のマスに一度だけ付ける。
function glintCell(boardId, index, before, after){
  if(before === after) return;
  const board = document.getElementById(boardId);
  const selector = `[data-cell-index="${index}"]`;
  const reached = boardId === 'board' ? 'done' : 'yellow';
  const exceeded = boardId === 'board' ? 'over' : 'red';
  const oldCell = board.querySelector(selector);
  const wasReached = oldCell?.classList.contains(reached);
  const wasExceeded = oldCell?.classList.contains(exceeded);
  requestAnimationFrame(() => {
    const cell = board.querySelector(selector);
    if(!cell) return;
    const fx = !wasExceeded && cell.classList.contains(exceeded) ? 'fx-over'
             : !wasReached && cell.classList.contains(reached) ? 'fx-reach' : 'fx-pulse';
    const effects = craftCellEffects.get(board) ?? new Map();
    const value = cell.querySelector('.cur,.rem').textContent;
    playCraftCellEffect(cell, fx, 0);
    const duration = parseFloat(getComputedStyle(cell).getPropertyValue('--fx-time'));
    effects.set(selector, { name:fx, value, start:performance.now(), duration });
    craftCellEffects.set(board, effects);

    // 次の窓がすぐ開く場合は、暗幕の手前にも同じ色と動きの印を出す。
    const title = document.querySelector('.modal.show .pad-hd');
    if(!title) return;
    title.querySelector('.sheet-receipt')?.remove();
    const seal = document.createElement('span');
    seal.className = 'sheet-receipt ' + fx;
    seal.setAttribute('aria-hidden', 'true');
    seal.addEventListener('animationend', () => seal.remove(), { once:true });
    title.appendChild(seal);
  });
}

// 手と対象が変わった時だけ札を動かす。再描画で同じ札を出し直さない。
const craftRecCards = new WeakMap();
function paintCraftRec(el, html, key = null){
  const prev = craftRecCards.get(el);
  if(prev && prev.html === html && prev.key === key) return;
  el.innerHTML = html;
  if(key !== null && (!prev || prev.key !== key) && el.firstElementChild) el.firstElementChild.classList.add('rec-enter');
  craftRecCards.set(el, { html, key });
}

function clearPickerSearch(button){
  const input = button.previousElementSibling;
  input.value = '';
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles:true }));
}

// 前の版の保存では一覧が無い。重複と、今の一覧に無い品を除く。
function recentCraftItems(ids, exists){
  return Array.isArray(ids) ? [...new Set(ids)].filter(exists).slice(0, 4) : [];
}

// 必殺の欄は見た目では色で状態を分ける。読み上げでも分かるように、状態を名前に入れる。
function hsLabel(has, on, can, used){
  return '必殺 ' + (!has ? '—' : on ? 'チャージ済み' : can ? 'チャージする' : used ? '使用済み' : '今は押せない');
}

// 設定ボタンの道具名と職人レベルは、それぞれ一行に収める。
function renderGearButton(gear){
  const label = document.getElementById('v-gear2');
  const [tool, job] = (gear || '—').split(' / ');
  if(!job){
    label.textContent = tool;
    return;
  }
  const toolPart = document.createElement('span');
  toolPart.className = 'gear-part';
  toolPart.textContent = tool + ' /';
  const jobPart = document.createElement('span');
  jobPart.className = 'gear-part';
  jobPart.textContent = job;
  label.replaceChildren(toolPart, ' ', jobPart);
}

// シートを開いたら中にフォーカスを移し、閉じたら開く前の場所に戻す。
const craftSheetOpeners = new WeakMap();
function openCraftSheet(id){
  const sheet = document.getElementById(id);
  if(sheet.classList.contains('show')) return;
  craftSheetOpeners.set(sheet, document.activeElement);
  sheet.classList.add('show');
  const pad = sheet.querySelector('.pad');
  pad.tabIndex = -1;
  pad.focus({ preventScroll:true });
}

function closeCraftSheet(id){
  const sheet = document.getElementById(id);
  if(!sheet?.classList.contains('show')) return;
  sheet.classList.remove('show');
  craftSheetOpeners.get(sheet)?.focus({ preventScroll:true });
  craftSheetOpeners.delete(sheet);
}

document.addEventListener('keydown', e => {
  if(e.defaultPrevented || e.isComposing || (e.key !== 'Escape' && e.key !== 'Tab')) return;
  const sheets = document.querySelectorAll('.modal.show');
  const top = sheets[sheets.length - 1];
  if(!top) return;
  if(e.key === 'Escape'){
    e.preventDefault();
    top.querySelector('.pad-close, [data-sheet-close]')?.click();
    return;
  }
  const controls = [...top.querySelectorAll('button:enabled, input:enabled, select:enabled')]
    .filter(el => el.getClientRects().length);
  if(!controls.length) return;
  const at = controls.indexOf(document.activeElement);
  if(at < 0 || (e.shiftKey ? at === 0 : at === controls.length - 1)){
    e.preventDefault();
    controls[e.shiftKey ? controls.length - 1 : 0].focus();
  }
});

// トップの再開表示と、それぞれの盤の「最初から」で同じ判定を使う。
function kajiStartingFocus(level, hammerId){
  return (FOCUS_CAP[level] || FOCUS_CAP[80]) + (HAMMERS[hammerId]?.focusBonus || 0);
}

function validKajiLit(board, lit){
  const mass = board.masses[lit];
  return typeof lit === 'number' && board.trait === 'kaishin' && mass && !mass.off
    && mass.current < mass.zoneLow ? lit : null;
}

function kajiBoardTouched(board, startingFocus, lit, recording){
  const focus = Number.isFinite(board.focus) ? board.focus : startingFocus;
  const temp = Number.isFinite(board.temp) ? board.temp : 1000;
  return recording || !!board.hist?.length || board.masses.some(m => m.current > 0)
    || temp !== 1000 || focus !== startingFocus || !!board.hs || !!board.hsUsed
    || validKajiLit(board, lit) !== null;
}

function sewBoardTouched(state, recording){
  const g = state.g;
  if(!g) return false;
  const hasHS = state.level >= SEW.SKILL.muga.lv && (g.hsCharged || g.muga);
  const startingFocus = SEW.FOCUS_BASE[state.level - 1] + SEW.NEEDLES[state.needle]?.focus;
  return recording || g.turn > 0 || g.cum.some(c => c > 0) || state.openingDone
    || !!hasHS || g.focus !== startingFocus || g.cycleIdx !== 0;
}
