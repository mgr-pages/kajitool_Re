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
  if(before === after || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

function clearPickerSearch(button){
  const input = button.previousElementSibling;
  input.value = '';
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles:true }));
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
