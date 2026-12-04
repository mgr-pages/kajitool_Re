// 鍛冶・裁縫で共通の画面効果。再描画後のマスに一度だけ付ける。
function glintCell(boardId, index, before, after){
  if(before === after || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  requestAnimationFrame(() => {
    const board = document.getElementById(boardId);
    const cell = board.querySelector(`[data-cell-index="${index}"]`);
    if(!cell || cell.classList.contains('fx-pulse')) return;
    cell.classList.add('fx-pulse');
    cell.addEventListener('animationend', () => cell.classList.remove('fx-pulse'), { once:true });
  });
}

function clearPickerSearch(button){
  const input = button.previousElementSibling;
  input.value = '';
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles:true }));
}
