/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   画面(鍛冶アドバイザー)
   ・描画、テンキー、設定、保存、起動処理。
   ・計算は engine.js の関数を呼ぶ。engine.js の後に読み込む。
   ・入り方は裁縫と同じ: 商材を選ぶまで盤は無い(engine.js の既定の商材は試験用。画面では使わない)。
     初めてその職人の商材を作る時は、作り始める前に「レベルとハンマー」の画面(gear.js)を出す(利用者 2026-12-03)。
   ===================================================================== */

/* ====== 職人・レベル・コツ ======
   ゲームでは武器・防具・道具鍛冶は別の職人で、レベルも職人ごとに別(ハンマーは3つで同じ物を使う)。
   だからレベルは職人ごとに覚える(G.levels)。手動設定はどの職人の品か分からないので、別に持つ(入った時の商材のレベルを引き継ぐ)。
   レシピのコツはゲームでは品ごとにつかむので、商材ごとに覚える(G.kotsuOf)。初めての商材は最後に選んだ値(G.kotsuLast)。 */
G.preset = null; G.masses = [];
G.levels = {}; G.gearSet = false; G.kotsuOf = {}; G.kotsuLast = true; G.randIn = []; G.recent = [];
const JOB_LABEL = { 武器:'武器鍛冶', 防具:'防具鍛冶', 道具:'道具鍛冶', custom:'職人' };
function jobOf(k){ return k === 'custom' ? 'custom' : (PRESETS[k] && PRESETS[k].job) || 'custom'; }
function kotsuFor(k){ return typeof G.kotsuOf[k] === 'boolean' ? G.kotsuOf[k] : G.kotsuLast !== false; }
function itemName(){ return G.preset === 'custom' ? '手動設定' : PRESETS[G.preset] ? PRESETS[G.preset].name : ''; }
function hsOpen(){ return G.level >= HS_SKILL.lv; }      // 必殺(ヘパイトスの炎)を覚えているか
function fullFocus(){ return kajiStartingFocus(G.level, G.hammerId); }
// 盤を始めた時のままか(最初から を押しても何も変わらない時は、ボタンを押せない見た目にする)
function boardTouched(){
  return kajiBoardTouched(G, fullFocus(), litMassIndex, GameLog.active());
}

/* ====== 点灯マスの選択(威力会心率上昇) ====== */
// 点灯マスの選択が必要な局面か。
// 威力会心率上昇の地金は200℃の倍数のたびに未到達マスから1つが光る。
// どのマスが光ったかで威力も会心率も変わるので、選んでもらわないと計算できない。
// 数値の入力待ちが残っている間は、入力を先に済ませてもらう(同時に2つ求めない)。
function needLitPick(){ return litMassIndex === null && litPickMode(); }
// 点灯の番は、計算中や手が出た後も、手を反映するまでは選び直せる。
function litPickMode(){
  if(G.trait !== 'kaishin') return false;
  if(isStartState()) return false;            // 開始直後は地金特性が乗らない
  if(G.temp <= 0 || G.temp % 200 !== 0) return false;
  if(G.pending.length) return false;
  return G.masses.some(m => !m.off && m.current < m.zoneLow);
}
let calcRevision = 0; // 計算中に変更を重ねて同じ値へ戻っても、古い計算を捨てる
let noMove = false, calcFailed = false;
function invalidateRec(){
  calcRevision++; noMove = false; calcFailed = false;
  G.rec = null; G.plan = [];
}
function pickLit(i){
  const m = G.masses[i];
  if(!litPickMode() || i === litMassIndex || !m || m.off || m.current >= m.zoneLow) return;
  litMassIndex = i;
  GameLog.ev('lit', { mass: i + 1 });
  invalidateRec(); G.msg = null;
  renderAll(); save();
  autoCalc();
}

/* ====== 戻り(メーター減少)の予告 ====== */
// この温度に着いた後で戻りが起きるか(始まりの1000℃は打った後ではないので対象外)
function modoriAfter(nt){ return G.trait === 'modori' && nt > 0 && nt % 200 === 0; }
// steps の k 手目の後に戻りが起きうるか。値のあるマスが1つも無い間は減らせないので起きない
// (始まりの火力上げ2回で1600℃に着いた時など)。打つ手が挟まれば値が出るので、起きうるとみなす。
function modoriCanAt(steps, k){
  if(!modoriAfter(steps[k].tempAfter)) return false;
  return G.masses.some(m => m.current > 0) || steps.slice(0, k + 1).some(st => st.tg.length > 0);
}
function possibleUnsplitModori(hit){
  return G.masses.flatMap((m, i) => !m.off && (m.current > 0 || hit.has(i)) ? [i] : []);
}
// 推奨手を打った後に戻りの対象になりうるマス。打つマスの取りうる値を全て組み合わせて求める。
// 描画のたびに呼ばれるので、同じ推奨手・同じ盤面の間は結果を使い回す。
let _mdrCache = { key: null, val: null };
function modoriHint(){
  const r = G.rec;
  if(!r || !modoriAfter(r.nt)) return null;
  if(r.sk.random) return new Set(possibleUnsplitModori(new Set(r.tg)));
  const key = r.sk.id + '|' + r.tg.join(',') + '|' + G.temp + '|' + G.masses.map(m => m.current).join(',');
  if(_mdrCache.key === key) return _mdrCache.val;
  const outcomes = {};
  for(const i of r.tg){
    const m = G.masses[i]; if(m.current >= m.zoneLow) continue;
    const rr = rollsForMass(r.sk, G.temp, G.trait, i); if(!rr) continue;
    const o = hitOutcomes(m.current, rr, m.zoneLow, m.zoneHigh);
    outcomes[i] = o.normal.concat(o.crit);
  }
  const T = possibleModoriTargets(G.masses, outcomes);
  const val = T.size ? T : null;            // 減らせるマスが無ければ戻りは起きない
  _mdrCache = { key, val };
  return val;
}

/* ====== 描画 ====== */
// バーの最大値(全マス共通)。使うマスのゾーン上限の最大値に少し余裕を足した値を自動で決める
// (手動設定でも、入れたゾーンに合わせて決まる。使わないマスはゾーンが0なので効かない)。
function barScaleMax(){
  let hi = 0;
  for(const m of G.masses) if(m.zoneHigh > hi) hi = m.zoneHigh;
  return Math.max(50, Math.ceil((hi * 1.15) / 10) * 10);
}

// そのマスについて、バー上の各マーカー位置を求める。
// 推奨技の有無にかかわらず常に表示する(基準の技は推奨手、無ければ たたく)。
//   緑   = 成功ゾーン
//   青   = 選んだ技を通常ロールで打った時の到達範囲(最小〜最大)
//   赤   = 同じ技で会心(2倍)が出た時の到達範囲(最小〜最大)
//   白   = 現在値
function markersFor(m, skill, massIdx){
  const lo = m.zoneLow, hi = m.zoneHigh;
  // バーの左端は常に0に固定する。ゾーン付近だけを拡大すると
  // 「どこまで進んだか」の実感が持てないため、0からの絶対位置で示す。
  // バーの目盛りは全マス共通にする。
  // マスごとに終点が違うと、同じ長さでも意味が変わって比較できないため。
  // 既定は全マスのゾーン上限のうち最大値に余裕を持たせた値。設定で変更できる。
  const scaleMin = 0;
  const scaleMax = barScaleMax();
  const pct = v => Math.max(0, Math.min(100, (v-scaleMin)/(scaleMax-scaleMin)*100));

  const out = {
    zone:[pct(lo), pct(hi)], cur:pct(m.current),
    blue:null, red:null,
    raw:{ lo, hi, cur:Math.round(m.current) }
  };

  if(skill && skill.key){
    // 点灯マスは前進量が2倍。共通のロールで描くと、盤面のバーが実際の半分の幅になる
    const r = (massIdx === undefined) ? getRollCandidates(skill, G.temp, G.trait, false)
                                      : rollsForMass(skill, G.temp, G.trait, massIdx);
    if(r){
      const n0=m.current+r[0], n1=m.current+r[r.length-1];
      const c0=m.current+2*r[0], c1=m.current+2*r[r.length-1];
      out.blue = [pct(n0), pct(n1)];
      out.red  = [pct(c0), pct(c1)];
      out.raw.blue = [Math.round(n0), Math.round(n1)];
      out.raw.red  = [Math.round(c0), Math.round(c1)];
    }
  }
  return out;
}

function traitNote(){
  if(G.trait === 'shuchu') return `<div class="mk-note">
      <div><b class="mk-boost">★ 会心率+400%</b> 温度が200の倍数(400の倍数を除く)。
           会心率が5倍になる代わりに消費集中力が1.5倍。狙い打ちを撃つ好機。</div>
      <div><b class="mk-half">◆ 消費半減</b> 温度が400の倍数。
           消費集中力が半分になる。超4連打ちなど重い技を撃つ好機。</div></div>`;
  if(G.trait === 'tataki') return `<div class="mk-note">
      <div><b class="mk-boost">◎ 威力2倍</b> 温度が400の倍数。
           前進量が倍になる。超4連打ちなど多マス技を乗せたい。</div>
      <div><b class="mk-weak">▽ 威力1/2</b> 温度が200の倍数(400の倍数を除く)。
           前進量が半分。仕上げの微調整には使えるが、大きく進めたい時は避ける。</div></div>`;
  if(G.trait === 'modori'){
    const r = modoriRange();
    return `<div class="mk-note">
      <div><b class="mk-weak">戻り</b> 温度が200の倍数になると、1マスの値が${r.min}〜${r.max}減る。
           ゾーンを超えたマスがあれば上限から一番離れたマス、無ければ値のある未到達のマスのうちゾーンに一番近いマスが対象。
           超過しても取り戻せる。値が0のマスは減らないので、全マス0の間(始まりの火力上げなど)は起きない。</div></div>`;
  }
  if(G.trait === 'kaishin') return `<div class="mk-note">
      <div><b class="mk-boost">✦ 点灯</b> 温度が200の倍数。未到達のマスから1つが光る。
           光ったマスだけ威力2倍・会心率+${Math.round(LIT_BONUS*100)}%。</div></div>`;
  return '';
}

function renderBoard(){
  const mdr = modoriHint();                  // 推奨手の後に戻りで減りそうなマス
  const el = document.getElementById('board');
  // 結果の入力待ちの間は、打ったマスに印を残し、ゲージも打った手の伸び幅で描く(推奨手は消えているため)
  const done = lastExecParts();
  const hiTg = G.rec ? G.rec.tg : done ? done.tg : [];
  const pick = litPickMode();
  // バーの基準技:推奨手が出ていればその技の伸び幅を表示する。
  // まだ計算していない(または温度操作が推奨された)場合は「たたく」を既定とする。
  // 入力待ちの間は温度が変わっているので、打った時に控えた見込み(打つ前の値と伸び幅)から、打った結果のありうる範囲を描く
  const skill = (G.rec && G.rec.sk && G.rec.sk.key) ? G.rec.sk
              : done ? null : SKILLS.find(s=>s.id==='tataku');
  let html = '';
  // 使わないマスは出さない(利用者の指示)。段・列が丸ごと使われていなければ詰め、
  // 1マスだけ空く所は見えない空白にして、ほかのマスの上下左右の並び(技の形)は崩さない。
  const usedRow = r => !G.masses[2*r].off || !G.masses[2*r+1].off;
  const rows = Math.ceil(G.masses.length / 2);          // 縦3行(6マス)か4行(8マス)
  const usedCol = c => Array.from({ length: rows }, (_, r) => r).some(r => !G.masses[2*r+c].off);
  const anyUsed = G.masses.some(m => !m.off);
  // 1列だけの盤は、段の幅をふつうの盤の半分にして中央に置く(ゲージが横いっぱいに伸びないように)
  const oneCol = anyUsed && (usedCol(0) !== usedCol(1));
  for(let row=0; row<rows; row++){
    if(anyUsed && !usedRow(row)) continue;
    html += `<div class="brow${oneCol ? ' half' : ''}">`;
    for(let col=0; col<2; col++){
      if(anyUsed && !usedCol(col)) continue;
      const i = row*2+col;
      const m = G.masses[i];
      if(anyUsed && m.off){
        const gap = `<div class="cell gap" aria-hidden="true"></div>`, bar = `<div class="bar-wrap ${col===0?'left':'right'}"></div>`;
        html += col===0 ? bar+gap : gap+bar;
        continue;
      }
      const mk = markersFor(m, skill, i);
      const ob = done && done.tg.includes(i) && G.obs && G.obs[i];
      if(ob && Array.isArray(ob.rolls) && ob.rolls.length && typeof ob.before === 'number'){
        const sc = barScaleMax(), pc = v => Math.max(0, Math.min(100, v / sc * 100)), r = ob.rolls;
        mk.blue = [pc(ob.before + r[0]), pc(ob.before + r[r.length - 1])];
        mk.red = [pc(ob.before + 2 * r[0]), pc(ob.before + 2 * r[r.length - 1])];
      }
      const flip = (col===0);
      const st = m.off ? ''
               : m.current > m.zoneHigh ? 'over'
               : m.current >= m.zoneLow ? 'done' : '';
      const pickable = pick && !m.off && m.current < m.zoneLow && litMassIndex !== i;
      const disabled = m.off || (pick && litMassIndex === null && !pickable);
      const cls = (m.off ? ' off' : '')
                + (!m.off && hiTg.includes(i)?' hi':'') + (st?' '+st:'')
                + (!m.off && G.pending.includes(i)?' need':'')
                + (pickable ? ' litpick' : '')
                + (disabled && !m.off ? ' litdim' : '')
                + (litMassIndex === i ? ' lit' : '')
                + (!m.off && mdr && mdr.has(i) ? ' mdr' : '');
      // ゲージの上のゾーンの数字(マスの中と同じ)と、下の伸びの数字は出さない(利用者の指示)。色の帯と印だけで見る
      // マスの札(入力・対象・戻り・点灯)。点灯マスを叩く手のように重なることがあるので、並べて全部出す
      // (前は CSS で1つだけ出していたため、点灯マスでは「対象」「入力」が「点灯」に隠れていた)
      const tags = m.off ? '' :
          (G.pending.includes(i) ? '<span class="tag">入力</span>' : hiTg.includes(i) && (!done || done.sure.has(i)) ? `<span class="tag">${done ? '打った' : '対象'}</span>` : '')
        + (mdr?.has(i) || (G.pending.includes(i) && observationFor(i)?.modori) || G.modoriIn?.includes(i) ? '<span class="tag mdr">戻り</span>' : '')
        + (litMassIndex === i ? '<span class="tag lit">点灯</span>' : '');
      const barBlock = m.off ? `<div class="bar-wrap ${flip?'left':'right'}"></div>` :
        `<div class="bar-wrap ${flip?'left':'right'}">${buildBar(mk, flip)}</div>`;
      const action = pickable ? `pickLit(${i})` : `openPad('mass',${i})`;
      const edit = pick && !pickable && !disabled ? '<span class="edit" aria-hidden="true"></span>' : '';
      const cell =
        `<button type="button" class="cell${cls}" data-cell-index="${i}"${disabled ? ' disabled' : ` onclick="${action}"`}>
           <span class="idx">マス${i+1}${tags}${edit}</span>
           <span class="cur">${Math.round(m.current)}</span>
           <span class="zn"><span>${m.zoneLow}〜${m.zoneHigh}</span></span>
         </button>`;
      html += flip ? barBlock+cell : cell+barBlock;
    }
    html += '</div>';
  }
  // 計算の前後で盤を描き直しても、マスのフォーカスと入力画面からの戻り先を保つ。
  const sheet = document.getElementById('modal');
  const active = el.contains(document.activeElement) ? document.activeElement.dataset.cellIndex : null;
  const opener = craftSheetOpeners.get(sheet);
  const openedFrom = el.contains(opener) ? opener.dataset.cellIndex : null;
  paintCraftBoard(el, html);
  if(active != null) el.querySelector(`[data-cell-index="${active}"]`)?.focus({ preventScroll:true });
  if(openedFrom != null) craftSheetOpeners.set(sheet, el.querySelector(`[data-cell-index="${openedFrom}"]`));
}

function buildBar(mk, flip){
  // マーカーごとに座標を反転させると重なり順や位置がずれるため、
  // 座標計算は常に左→右で行い、左列だけバー全体をCSSでミラーする。
  const band = (a,b,cls) => {
    const lo=Math.min(a,b), hi=Math.max(a,b);
    return `<i class="${cls}" style="left:${lo}%;width:${Math.max(hi-lo,1)}%"></i>`;
  };
  const line = (v,cls) => `<i class="${cls}" style="left:${v}%"></i>`;
  let s = '';
  if(mk.zone) s += band(mk.zone[0], mk.zone[1], 'm-green');
  if(G.showRange && mk.blue) s += band(mk.blue[0], mk.blue[1], 'm-blue');
  if(G.showRange && mk.red)  s += band(mk.red[0],  mk.red[1],  'm-red');
  // 現在値は0から今の位置までを塗り、右端に白線を立てる
  s += `<i class="m-cur" style="width:${Math.max(mk.cur,0.5)}%"></i>`;
  s += line(mk.cur,'m-curline');
  return `<div class="bar${flip?' flip':''}">${s}</div>`;
}

const TRAIT_LABEL = {shuchu:'集中力変化', none:'特性なし', tataki:'たたき変化',
                     modori:'戻り', kaishin:'威力会心率上昇'};
function traitLabel(t){ return TRAIT_LABEL[t] || t; }

// 必殺の状態。[G.hs, G.hsUsed]。G.hs: 0 = 使えない / 1 = チャージ / 2 = 使った後で、次に叩く技が必ず会心(engine.js の HS)
function canChargeHS(){ return !!G.preset && hsOpen() && !G.hs && !G.hsUsed; }
function chargeHS(){
  if(!canChargeHS()) return;
  // 取り消すと、チャージだけを戻す(後で入れた値は残す)。それまでの取り消し(直前の「打った」など)は prev に持ち、戻した後にまた使える。
  G.undoSnap = { hsCharge: true, prev: G.undoSnap || null };
  G.hs = 1;
  GameLog.ev('hs', { state: G.hs, used: G.hsUsed });
  invalidateRec(); G.msg = null;
  renderAll(); save();
  autoCalc();
}
// 見出しの種類と地金特性を、品名の前に2段の小さな字で出す(1行に並べると品名が「ネビュラスブレ…」と切れた。裁縫と同じ作り)
function setGrp(el, lines){
  el.replaceChildren(...lines.map(t => { const s = document.createElement('span'); s.textContent = t; return s; }));
}
function renderHeader(){
  // 複数商材を扱うので、今どれを打っているかを最上段に常時出す。種類の横に地金特性も出す(裁縫の「からだ上・光布」と同じ形)。
  const has = !!G.preset, pp = PRESETS[G.preset];
  const nm = document.getElementById('v-name'), gp = document.getElementById('v-grp');
  if(nm) nm.textContent = !has ? '—' : G.preset === 'custom' ? '手動設定' : (pp ? pp.name : '');
  if(gp) setGrp(gp, !has ? ['商材'] : G.preset !== 'custom' && pp && pp.grp ? [pp.grp, traitLabel(G.trait)] : []);
  // 手動設定のときだけ、使用中のマス数と地金特性をヘッダに出す
  const chip = document.getElementById('v-cust');
  if(chip){
    if(G.preset === 'custom'){
      const on = G.masses.filter(m=>!m.off).length;
      const set = G.masses.some(m=>!m.off && m.zoneHigh > 0);
      chip.textContent = set ? (on + 'マス/' + traitLabel(G.trait)) : '要設定';
      chip.style.display = '';
    }else chip.style.display = 'none';
  }
  // 設定の見出しと「レベルとハンマー」の欄: 「光のハンマー★3 / 武器鍛冶Lv80」(何の★か・どの職人のレベルかを書く)
  const hm = HAMMERS[G.hammerId];
  const gear = !G.gearSet ? '' : (hm ? hm.name : G.hammerId) + '★' + G.star
             + (has ? ' / ' + JOB_LABEL[jobOf(G.preset)] + 'Lv' + G.level : '');
  document.getElementById('v-gear').textContent = gear + (has && G.kotsu === false ? ' / コツなし' : '');
  renderGearButton(gear);
  // 商材を選ぶまでは、盤に関わる欄・ボタンは押せない見た目にする(押しても何も起きないため)
  document.getElementById('s-gear').disabled = !has;
  const ko = document.getElementById('s-kotsu');
  ko.disabled = !has; ko.value = G.kotsu === false ? '0' : '1';
  // 地金特性は商材で決まる。手動設定の時だけ選べる
  const tr = document.getElementById('s-trait');
  tr.disabled = G.preset !== 'custom'; tr.value = G.trait;
  ['st-temp', 'st-focus'].forEach(id => {
    const stat = document.getElementById(id);
    stat.disabled = !has;
    stat.classList.toggle('off', stat.disabled);
  });
  document.getElementById('resetBtn').disabled = !has || !boardTouched();
  document.getElementById('skAcc').style.display = has ? '' : 'none';
  document.getElementById('lgRow').style.display = has ? '' : 'none';
  document.getElementById('v-temp').textContent = has ? G.temp : '—';
  document.getElementById('v-focus').textContent = has ? G.focus : '—';
  // チャージは1回だけ押せる。効果が続いている間も光らせる。
  const hsBox = document.getElementById('hsBox'), hsV = document.getElementById('v-hs');
  if(hsBox && hsV){
    // 必殺(ヘパイトスの炎)を覚えるレベルに届いていない時は欄を出さない(裁縫の無我の境地と同じ)
    hsBox.style.display = hsOpen() ? '' : 'none';
    hsV.textContent = has ? 'チャージ' : '—';
    hsBox.disabled = !canChargeHS();
    hsBox.classList.toggle('off', hsBox.disabled && !G.hs);
    hsBox.classList.toggle('on', G.hs === 1 || G.hs === 2);
    hsBox.setAttribute('aria-label', hsLabel(has, G.hs === 1 || G.hs === 2, !hsBox.disabled, G.hsUsed));
  }
  const b = [];
  // 出すのは点灯中のマス(今の状態)だけ。温度の効果と「開始直後」は、見ても分かりにくく打ち方も変わらないので出さない。
  // 数値の入力待ちと光ったマスの選択は、マスの「入力」の印・入力の画面・主ボタンで分かるので出さない(どれも利用者の指示)
  if(!G.pending.length && !needLitPick() && litMassIndex !== null)
    b.push(`<span class="badge rate">マス${litMassIndex+1}が点灯中</span>`);   // 選び直せるマスは盤の印(litpick)で分かる
  const bx = document.getElementById('badges');
  bx.innerHTML = b.join('');
  bx.style.display = b.length ? '' : 'none';
}

function renderSkills(){
  const rows = ['<tr><th>技</th><th>伸び</th><th class="cst">消費</th><th class="cst">会心</th></tr>'];
  // 技の倍率(SKILL_MULT)の小さい順に並べる。同じ倍率は覚えるレベルの順のまま、数値の無い温度操作は最後
  const order = s => s.key ? SKILL_MULT[s.key] : 99;
  const list = SKILLS.filter(s => s.lv <= G.level).sort((a, b) => order(a) - order(b))
    .map(s => ({ s, r: s.key ? getRollCandidates(s, G.temp, G.trait, false) : null }));
  // ロールは1つずつ同じ幅の枠に右そろえで入れ、桁が違っても列がそろうようにする。枠の幅は表の中で一番長い桁数に合わせる
  const digits = Math.max(1, ...list.filter(x => x.r).map(x => String(x.r[x.r.length-1]).length));
  document.getElementById('skTable').style.setProperty('--rvw', digits + 'ch');
  for(const { s, r } of list){
    const c = actualCostOf(s, G.temp, G.trait);
    const cr = s.key ? computeCritRate(s,G.level,G.hammerId,G.star,G.trait,G.temp) : 0;
    rows.push(`<tr><td>${s.name}</td><td class="rolls">${r ? r.map(v => `<span class="rv">${v}</span>`).join('') : '—'}</td>`
      + `<td class="cst">${c}</td><td class="cst">${s.key?(cr*100).toFixed(0)+'%':'—'}</td></tr>`);
  }
  // 表は技ごとなのでマス単位の値を出せない。点灯中はその旨を添えて、表の値を鵜呑みにさせない
  if(G.trait === 'kaishin' && litMassIndex !== null)
    rows.push(`<tr><td colspan="4" style="font-size:11px;color:var(--dim)">`
      + `上は通常マスの値。点灯中のマス${litMassIndex+1}は伸び2倍・会心率+${Math.round(LIT_BONUS*100)}%</td></tr>`);
  document.getElementById('skTable').innerHTML = rows.join('');
  // 温度の効果の説明(会心率+400%・消費半減など)。毎手見るものではないので、技一覧の中に置く
  const note = document.getElementById('skNote'); if(note) note.innerHTML = traitNote();
}

// 最後に反映した手の並び(結果の入力待ちの間だけ)。古い保存で手の番号(ex)が無ければ、控えの位置か最後の1手を使う
function lastExec(){
  if(!G.pending.length || !G.hist.length) return null;
  const last = G.hist[G.hist.length - 1];
  if(last.ex !== undefined) return G.hist.filter(h => h.ex === last.ex);
  const from = G.undoSnap && typeof G.undoSnap.histLen === 'number' && G.undoSnap.histLen < G.hist.length ? G.undoSnap.histLen : G.hist.length - 1;
  return G.hist.slice(from);
}
// 打った手の名前(同じ手が続けば ×回数)と、当てたマス
function lastExecParts(){
  const steps = lastExec();
  if(!steps) return null;
  // 同じ手を同じマスに続けた時だけ ×回数にまとめる。手ごとに当てたマスを持つ(まとめて反映した時に、どの手をどこに打ったかが分かるように)
  const groups = [];
  steps.forEach((st, k) => {
    const t = groups[groups.length - 1], key = st.tg.join(',');
    if(t && t.name === st.name && t.key === key) t.n++;
    else groups.push({ name: st.name, key, tg: st.tg.slice(), n: 1, lit: k === 0 ? st.lit : null });
  });
  const isRandom = name => { const sk = skillByName(name); return !!(sk && sk.random); };
  const whereOf = g => !g.tg.length ? ''
    : isRandom(g.name) ? `マス${g.tg.map(i => i + 1).join('・')}のどこかにランダムで4回`
    : g.tg.map(i => 'マス' + (i + 1) + (i === g.lit ? '(点灯)' : '')).join('・');
  const label = g => g.name + (g.n > 1 ? ` ×${g.n}` : '');
  const tg = [...new Set(steps.flatMap(st => st.tg))].sort((a, b) => a - b);
  const random = steps.some(st => isRandom(st.name));
  const aimed = groups.filter(g => g.tg.length);
  // マスに当てた手が1つなら「マス1・マス3」、2つ以上なら手ごとに「たたく マス2」「たたく強 マス1」
  const where = aimed.length === 1 ? [whereOf(aimed[0])] : aimed.map(g => `${label(g)} ${whereOf(g)}`);
  // 当たったと分かるマス(みだれ打ちは当たったか分からないので入れない)
  const sure = new Set(steps.filter(st => !isRandom(st.name)).flatMap(st => st.tg));
  return { names: groups.map(label).join(' → '), tg, random, sure, where };
}
function lastExecHtml(){
  const x = lastExecParts();
  if(!x) return '';
  return `<div class="rec-main rec-done"><span class="rec-was">打った</span>
      <div class="rec-skill">${x.names}</div>
      ${x.where.length ? `<div class="rec-stats">${x.where.map(w => `<span>${w}</span>`).join('')}</div>` : ''}
    </div>`;
}
function redoLine(r){
  if(!r.redo || typeof r.er !== 'number') return '';
  const pc = x => Math.round(x * 100) + '%';
  return `<div class="rec-sub">ゾーン内からもう一度ねらう: 大成功の見込み ${pc(r.erStop)} → ${pc(r.er)}</div>`;
}
// 打ち始めの温度操作(火力上げなど)が、この先も同じ手に決まる回数。まとめて「火力上げ ×3」と出し、主ボタン1回で反映する。
// 全マスが0の間だけ見る(まだ叩いていないので結果が確定していて、手を決めるのも先読みを使わない決め打ちになる)。
// 途中の温度ごとにアプリの判断(mcPrepare)をそのまま呼び、先読み無しで同じ手に決まる時だけ数えるので、
// 1回ずつ「使った」を押した時と推奨手は同じになる。手順(G.plan)の先頭に並ぶ同じ手の数も超えない。
// 威力会心率上昇は200℃の倍数で光ったマスを選ぶ必要があるので、そこで止める。
function recChain(){
  const r = G.rec;
  if(!r || r.sk.key || r.tg.length || !G.plan.length || G.plan[0].name !== r.sk.name) return 1;
  if(G.masses.some(m => !m.off && m.current !== 0)) return 1;
  const saved = { temp: G.temp, focus: G.focus, prev: PREV_SK, lit: litMassIndex };
  let k = 1;
  try{
    let t = r.nt, f = G.focus - r.c;
    while(k < G.plan.length && G.plan[k].name === r.sk.name && !G.plan[k].tg.length && G.plan[k].temp === t){
      if(G.trait === 'kaishin' && t % 200 === 0) break;
      G.temp = t; G.focus = f; PREV_SK = r.sk.id; litMassIndex = null;
      const ms = G.masses.map(m => ({ current:m.current, zoneLow:m.zoneLow, zoneHigh:m.zoneHigh }));
      const prep = mcPrepare(ms, f, t, PARAMS, cfgOf());
      if(prep.move === undefined || !prep.move || prep.move.sk.id !== r.sk.id || prep.move.c !== G.plan[k].cost) break;
      k++; f -= prep.move.c; t = prep.move.nt;
    }
  } finally {
    G.temp = saved.temp; G.focus = saved.focus; PREV_SK = saved.prev; litMassIndex = saved.lit;
  }
  return k;
}
// 主ボタン1回で反映する手の数(まとめていなければ1)
function recCount(){ return (G.rec && G.recN > 1 && G.plan.length >= G.recN) ? G.recN : 1; }

function renderRec(){
  const el = document.getElementById('rec');
  // 結果を入れ終わるまでは、反映した手(何を・どこに・何回)を「打った」の札で残す。
  // ゲームとアプリを行き来する間に、打つ手や当てたマスを覚えておかなくてよいように(利用者 2026-12-12)
  if(G.pending.length){ paintCraftRec(el, lastExecHtml(), 'done:' + G.hist.length); return; }
  if(!G.rec){
    // 案内の文は出さない(画面の決まり)。ゲームと違う時に直せることは、温度・集中力の欄の ✎ と盤のマスで分かる
    paintCraftRec(el, G.msg ? '<div class="rec-empty">' + G.msg + '</div>' : '');
    return;
  }
  const r = G.rec;
  const tgt = r.sk.hs ? '必殺: 次に叩く技は当たったマスがすべて会心'
            : r.sk.random ? `マス${r.tg.map(i=>i+1).join('・')}のどこかにランダムで4回`
            : r.tg.length ? r.tg.map(i=>'マス'+(i+1)).join('・') : '';
  const sub = (cost, detail = '') =>
    `<div class="rec-stats"><span>消費 <b>${cost}</b></span>${tgt ? `<span>${tgt}</span>` : ''}</div>`
    + (detail ? `<div class="rec-sub">${detail}</div>` : '');
  const cr = r.sk.key ? computeCritRate(r.sk,G.level,G.hammerId,G.star,G.trait,G.temp) : 0;
  // 点灯マスを含む手は、そのマスだけ会心率が違う。1つの数字に丸めると誤解を招くので分けて出す
  let critTxt = r.sk.key ? (G.hs === 2 ? '必ず会心(必殺)' : '会心'+(cr*100).toFixed(0)+'%') : '';
  if(r.sk.key && G.trait === 'kaishin' && litMassIndex !== null && r.tg.includes(litMassIndex)){
    const crL = critForMass(r.sk, cfgOf(), G.temp, litMassIndex);
    const others = r.tg.filter(i => i !== litMassIndex);
    critTxt = others.length
      ? `会心${(cr*100).toFixed(0)}%(点灯マス${litMassIndex+1}は${(crL*100).toFixed(0)}%・威力2倍)`
      : `会心${(crL*100).toFixed(0)}%(点灯・威力2倍)`;
  }
  // この手を打った後に残る集中力と温度も出す。
  // 仕上げに何発残せるかの判断に直結するため。
  const n = recCount();
  const key = JSON.stringify([r.sk.id, r.tg, n]);
  if(n > 1){
    // 打ち始めの火力上げなど、続けて同じ手に決まる温度操作はまとめて出す(recChain)
    const steps = G.plan.slice(0, n), cost = steps.reduce((a, x) => a + x.cost, 0), leftN = G.focus - cost;
    const warnN = leftN < 40 ? ' style="color:var(--ember)"' : '';
    paintCraftRec(el, `<div class="rec-main">
      <div class="rec-skill">${r.sk.name} ×${n}</div>
      ${sub(`${cost} <small>(${steps.map(x => x.cost).join('・')})</small>`)}
      <div class="rec-after"><span>実行後</span><span>集中力 <b${warnN}>${leftN}</b></span><span>温度 <b>${steps[n-1].tempAfter}℃</b></span></div>
    </div>`, key);
    return;
  }
  const leftF = G.focus - r.c;
  const warn = leftF < 40 ? ' style="color:var(--ember)"' : '';
  paintCraftRec(el, `<div class="rec-main">
      <div class="rec-skill">${r.sk.name}</div>
      ${sub(r.c, critTxt)}
      <div class="rec-after"><span>実行後</span><span>集中力 <b${warn}>${leftF}</b></span><span>温度 <b>${r.nt}℃</b></span></div>${redoLine(r)}
    </div>`, key);
  // 1手ずつ進める時は下の主ボタン(打った)、まとめて打った時は手順の「ここまで打った」を使う。
}

function renderDetail(){
  const el = document.getElementById('detail'), acc = document.getElementById('planAcc');
  // 手順が無い時(計算前・入力の後)は、見出しだけ残っても意味が無いので欄ごと隠す
  if(acc) acc.style.display = G.plan.length ? '' : 'none';
  if(!G.plan.length){ el.innerHTML = ''; return; }
  let h = '';
  // 打った手の履歴は出さない。取り消しは「直前の反映を取り消す」で足りる。
  if(G.plan.length){
    // 2手目以降は1手目の結果で変わるが、見出しの「(目安)」で足りるので、決まり文句は出さない(利用者の指示。
    // 前は「※あくまでも目安です」と「ここまで打った」の使い方を常に添えていた)
    let f = G.focus;
    // 理想値が絞れるのは「会心が理想値ちょうどで止まりうる位置」で叩いた時だけ。
    // 会心で最大まで伸ばしても成功ゾーンに届かない位置なら、結果は理想値と無関係に
    // 決まるので、何手まとめて実行しても失う情報は無い。
    // 逆に届きうる手を含めてまとめると、その分の判定ができなくなる。
    // 途中の値は分からないので、最大ロールの会心が続いた場合の上限で判定する。
    // 判定が壊れるのは、同じマスを2打以上まとめてしまい、なおかつ
    // そのマスが成功ゾーンに入った場合だけ。
    //   1打しか当たっていない → 前後の値が分かるので何手まとめても分解できる
    //   ゾーンに入っていない   → 本会心が起きていないので失う情報が無い
    // 途中の値は分からないので、最大ロールの会心が続いた場合の上限で判定する。
    const ub = G.masses.map(m => m.current);          // 各マスの取りうる最大値
    const cnt = {};                                   // まとめた中で叩いた回数
    let cutAt = -1;
    G.plan.forEach((st,i)=>{
      const sk = skillByName(st.name);
      const rr = (sk && sk.key) ? getRollCandidates(sk, st.temp, G.trait, false) : null;
      let lost = false;
      if(rr){
        st.tg.forEach(j => {
          // 点灯が効くのは今の手番(1手目)だけ。以降は温度が変わっていて点灯は引き直される
          const rj = (i === 0) ? (rollsForMass(sk, st.temp, G.trait, j) || rr) : rr;
          const top = 2 * rj[rj.length-1];
          const m = G.masses[j];
          // 手順に載っている時点で、その手番では未到達のマス。
          // 上限値で対象から外すと、まだ遠いマスの打撃回数を数え落とす。
          cnt[j] = (cnt[j] || 0) + 1;
          ub[j] = Math.min(m.zoneHigh, ub[j] + top);
          // 2打目以降で、かつゾーンに入りうるなら判定不能になる
          if(cnt[j] >= 2 && ub[j] >= m.zoneLow) lost = true;
        });
      }
      if(lost && cutAt < 0) cutAt = i;
    });
    h += '<div class="plist-body">' + G.plan.map((st,i)=>{
      f -= st.cost;
      const mark = (st.mk ? ` <b class="mk-${st.mk.k}">${st.mk.l}</b>` : '')
                 + ((i === 0 ? !!modoriHint() : modoriCanAt(G.plan, i)) ? ' <b class="mk-weak">戻り</b>' : '');
      const cls  = (st.mk ? ' on-'+st.mk.k : '') + (i===0?' first':'');
      const tg   = st.name === 'みだれ打ち' ? 'ランダムで4回'
                 : st.tg.length ? st.tg.map(x=>'マス'+(x+1)).join('・') : '';
      const btn  = (f < 0 || i === 0) ? ''   // 1手目は主ボタンと同じなので出さない(利用者の指示)
        : `<button class="pexec" onclick="applyExecuted(${i+1})"${cutAt >= 0 && i >= cutAt ? ' disabled' : ''}>
             <span class="t">${st.tg.length ? 'ここまで打った' : 'ここまで使った'}</span>
             <span class="s">${st.tempAfter}℃ / 集中${f}</span>
           </button>`;
      return `<div class="pstep${cls}">
          <span class="n">${i+1}</span>
          <div class="pinfo">
            <div class="pname">${st.name}${mark}</div>
            ${tg ? `<div class="ptg">${tg}</div>` : ''}
          </div>${btn}
        </div>`;
    }).join('') + '</div>';
  }
  el.innerHTML = h;
}

// ゲージの色の見方を出す・隠す
function toggleLegend(){
  const l = document.getElementById('legend'), b = document.getElementById('lgBtn');
  l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); b.classList.toggle('on', !l.hidden);
}

function renderAll(){ renderHeader(); renderBoard(); renderSkills(); renderRec();
  renderExec(); renderDetail(); syncCalcButton(); }

// 数値の入力待ち・点灯待ちの間はボタンを押せなくし、何をすべきかをラベルに出す。
// ボタンの状態はここだけで決める(複数箇所で書き換えると後から呼ばれた側が勝ち、
// 入力待ちなのに押せる状態へ戻っていた)。
function syncCalcButton(){
  const btn = document.getElementById('calcBtn');
  if(!btn) return;
  document.getElementById('undoBtn').style.display = G.undoSnap ? '' : 'none';
  const other = document.getElementById('otherBtn');
  other.style.display = G.preset ? '' : 'none';
  other.disabled = !G.preset || CALC_BUSY || G.pending.length > 0 || needLitPick();
  if(CALC_BUSY) return;
  const a = primaryAction();
  btn.disabled = !a.run;
  // 大きく「何をするか」、その下に小さく補足を出す(1行に詰め込むと読みにくかった)
  // (クラス名は .main だと PC 版の2列レイアウトの .main と衝突するので btn- を付ける)
  btn.innerHTML = '<span class="btn-main">' + a.label + '</span>' + (a.sub ? '<span class="btn-sub">' + a.sub + '</span>' : '');
  btn.classList.toggle('done-step', a.kind === 'exec');
  btn.classList.toggle('wait', a.kind === 'lit');
}
// 画面下の主ボタンが今すべきこと。利用者が迷わないよう、次の操作をいつも1つだけ示す。
//   入力待ち   → 結果の入力を開く(計算はさせない。打つ前の値で計算してしまうため)
//   点灯待ち   → 押せない(盤面の光ったマスをタップしてもらう)
//   推奨手あり → 「打った」= 手順の1手目を実行済みとして反映する
//   それ以外   → 推奨手を計算
function primaryAction(){
  if(!G.preset) return { kind:'pick', label:'商材を選ぶ', run: openPicker };
  if(G.pending.length){
    const n = G.pending.length;
    return { kind:'input', label:'結果を入力', sub:`マス${G.pending[0]+1}` + (n > 1 ? `・残り${n}マス` : ''),
             run: () => openPad('mass', G.pending[0]) };
  }
  if(needLitPick()) return { kind:'lit', label:'光ったマスを選ぶ' };
  if(G.rec && G.plan.length){
    const n = recCount();
    return { kind:'exec', label: G.rec.tg.length ? '打った' : (n > 1 ? `${n}回使った` : '使った'),
             run: () => applyExecuted(n) };
  }
  // 全マス到達(戻りの地金では超過も取り戻せるので、超過が残る間は続ける。boardDone)・温度切れで、やり直しの推奨も無ければ、
  // 仕上げる。結果を選ぶと同じ商材の次の盤になる(裁縫の「しあげた」と同じ)
  if(noMove || (!calcFailed && boardFinished()))
    return { kind:'finish', label:'仕上げた', run: finishGame };
  return { kind:'calc', label:'推奨手を計算', run: doCalc };
}
function boardFinished(){
  return G.temp <= 0 || (G.masses.some(m => !m.off) && boardDone(G.masses, G.trait));
}
function onPrimary(){
  if(CALC_BUSY) return;
  const a = primaryAction();
  if(a.run) a.run();
}

/* ====== 実行済みの反映 ======
   実プレイでは推奨手を何手かまとめて打ってから再計算する。
   何手目まで打ったかを選ぶだけで、温度と集中力は自動で差し引く。
   マスの数値だけはゲーム画面を見ないと分からないので、手入力を促す。 */
function renderExec(){
  const el = document.getElementById('execPanel');

  // 入力を待つマスは、主ボタン(「結果を入力 マス1・残り2マス」)と盤の「入力」の札で分かるので、文では出さない(裁縫と同じ)。
  // 入力は主ボタンから順に進む。別の順で入れたい時は盤面のマスをタップすればよい。
  // 戻りを分けられなかった時の文(G.msg)だけは、どのマスを直すかを盤の印で示せないので残す
  if(G.pending.length && G.msg){
    el.innerHTML = `<div class="exec"><div class="need-box"><div class="d">${G.msg}</div></div></div>`;
    return;                                   // 主ボタンと取り消しの状態は syncCalcButton が決める
  }
  el.innerHTML = '';
}

function applyExecuted(k){
  if(CALC_BUSY || !G.plan.length || k<1 || k>G.plan.length) return;
  applySteps(G.plan.slice(0, k));
}

function applySteps(steps){
  const cost = steps.reduce((a,x)=>a+x.cost, 0);
  if(cost > G.focus) return;     // 集中力の足りない手順は押せない(「ここまで打った」は足りる所までしか出さない)

  // 点灯マスは今の手番だけのもの。温度が変わると引き直されるので、実行前に控える。
  // 手順は200℃の倍数で打ち切っているので、点灯が効くのは1手目だけ。
  const litNow = (G.trait === 'kaishin') ? litMassIndex : null;
  // やり直せるように、変更前の状態を控える
  ensurePosts();
  G.undoSnap = { temp:G.temp, focus:G.focus, lit:litMassIndex, hs:G.hs, hsUsed:G.hsUsed,
    masses:G.masses.map(m=>({...m})), pending:G.pending.slice(), histLen:G.hist.length,
    posts:G.posts.map(p=>p.slice()), obs:(G.obs||[]).slice(), corrected:G.corrected, randIn:G.randIn.slice(), modoriIn:G.modoriIn,
    // 押し間違えたチャージの控えは、この手を取り消した後にまた使えるように持つ。ただし、その先の控えは外す:
    // 手の取り消しは今までどおり1つ前まで(2つ前の手まで戻すと、会心率の集計 tools/log-collector.gs と食い違う)、
    // 盤全体の控え(商材の切り替え・最初から の前)に戻すと、始まった記録が別の盤に混ざる
    prev: G.undoSnap && G.undoSnap.hsCharge ? { hsCharge: true, prev: null } : null };
  G.corrected = [];
  // ex: 何回目の反映か。結果を入れ終わるまで、最後に反映した手を札・盤・値の画面に残すのに使う(lastExec)
  const ex = (G.hist.length ? G.hist[G.hist.length - 1].ex || 0 : 0) + 1;
  steps.forEach((st, k) => G.hist.push({name:st.name, tg:st.tg.slice(), tempAfter:st.tempAfter,
                                        lit: k === 0 ? litNow : null, ex}));
  const rec = G.rec;
  const recTg = rec ? rec.tg.map(i => i + 1) : null;
  const same = !!rec && rec.sk.name === steps[0].name && rec.tg.length === steps[0].tg.length
    && rec.tg.every(i => steps[0].tg.includes(i));
  GameLog.ev('exec', { rec: same, recSk: rec?.sk.name ?? null, recTg, steps: steps.map(st => ({ sk: st.name, tg: st.tg.map(i => i + 1), tempAfter: st.tempAfter })),
                       cost, lit: litNow === null ? null : litNow + 1 });

  G.focus -= cost;
  G.temp   = steps[steps.length-1].tempAfter;

  // 叩いたマスは値が変わっているはずなので、手入力の対象にする。
  // 温度操作だけの手は対象マスが無いので何も増えない。
  // 理想値を絞り込むには「1回の打撃ごとの前後の値」が要る。
  // まとめて実行して同じマスを2回以上叩いた場合は分解できないので、
  // そのマスの推定は諦めて分布を一様に戻す。
  // みだれ打ちはどのマスに何回当たったか分からないので、分解できない扱いにする
  const cnt = {};
  const isRandom = st => { const sk = skillByName(st.name); return !!(sk && sk.random); };
  steps.forEach(st => st.tg.forEach(i => { cnt[i] = (cnt[i]||0) + (isRandom(st) ? 2 : 1); }));
  ensurePosts();
  if(!G.obs) G.obs = new Array(G.masses.length).fill(null);
  let t2 = G.undoSnap.temp;
  const firstOf = {};
  // 必殺: 使った後の最初の打撃は、当たったマスがすべて会心(会心率 1)。打つと効果が消える
  let hsNow = hsOpen() ? (G.hs || 0) : 0;
  steps.forEach((st, k) => {
    const sk = skillByName(st.name);
    const sure = hsNow === 2 && !!(sk && sk.key);
    if(sk && sk.hs){ hsNow = 2; G.hsUsed = true; }
    else if(sure) hsNow = 0;
    st.tg.forEach(i => {
      if(firstOf[i] === undefined && sk && sk.key){
        // その手の時点の特性状態を再現してから求める。
        // 点灯マスはロール2倍・会心率+400%なので、候補値もその前提で作る。
        // (これを怠ると、点灯マスを叩いた後の選択肢が通常の値しか出ず、正しく入力できない)
        const saved = simFirstMove;
        simFirstMove = (st.traitOn === undefined) ? saved : !st.traitOn;
        const lit = (k === 0 && litNow !== null && i === litNow);
        firstOf[i] = { before: G.masses[i].current,
                       rolls: getRollCandidates(sk, st.temp, G.trait, lit),
                       cr: sure ? 1 : computeCritRate(sk, G.level, G.hammerId, G.star, G.trait, st.temp, lit),
                       name: st.name, key: sk.key, temp: st.temp, lit,
                       mult: getPowerMultiplier(G.trait, st.temp, lit) };
        simFirstMove = saved;
      }
    });
  });
  G.hs = hsNow;
  const hit = new Set(G.pending);
  steps.forEach(st => st.tg.forEach(i => hit.add(i)));
  for(const i of hit){
    // 2打以上まとめた場合は分解できないので更新を見送るだけ。
    // それまでに絞り込んだ分布は有効なので捨てない。
    if(cnt[i] > 1 || !firstOf[i]) G.obs[i] = null;
    else if(!G.obs[i]) G.obs[i] = firstOf[i];
    else G.obs[i] = null;
  }
  // ---- 戻り ----
  // 200℃の倍数に着いた手の後は、ゲームが自動で1マスを減らす。利用者には戻りの後の値を
  // 1回だけ入れてもらい、どのマスがいくつ減ったかはこちらで判断する。
  G.modoriIn = [];
  const mdSteps = steps.filter((st, k) => modoriCanAt(steps, k));
  if(mdSteps.length){
    const multi = [...hit].some(i => !G.obs[i]);
    if(mdSteps.length === 1 && mdSteps[0] === steps[steps.length-1] && !multi){
      const outcomes = {};
      for(const i of hit){
        const ob = G.obs[i], m = G.masses[i];
        const o = hitOutcomes(ob.before, ob.rolls, m.zoneLow, m.zoneHigh);
        outcomes[i] = o.normal.concat(o.crit);
      }
      const T = possibleModoriTargets(G.masses, outcomes);
      // 対象が1マスに決まり、かつ戻りが起きない場合(全マスがゾーンに入る・0で減らせない)が無い時だけ確定
      const sure = T.size === 1 && !T.none, range = modoriRange();
      for(const t of T){
        if(hit.has(t)){
          G.obs[t].modori = sure ? 'yes' : 'maybe'; G.obs[t].range = range;
          // 実際に起こりうる値だけを候補にする(対象になる時/ならない時の、打った直後の値)
          G.obs[t].canRed = [...T.asTarget[t]]; G.obs[t].canPlain = [...T.asOther[t]];
        }
        else{
          // 打っていないのに減るマス。入力の対象に加える
          G.obs[t] = { modoriOnly: true, before: G.masses[t].current, name: '戻り',
                       modori: sure ? 'yes' : 'maybe', range };
          hit.add(t);
        }
      }
    } else {
      // 戻りが2回以上起きた、または同じマスを2打以上まとめた場合は分解できない
      G.modoriIn = possibleUnsplitModori(hit);
      for(const i of G.modoriIn){
        G.obs[i] = null;
        hit.add(i);
      }
    }
  }
  // みだれ打ちは当たったマスが分からない。入力の画面に「当たらなかった(今の値)」の候補を出す(openPad)。前は文で案内していた
  G.randIn = [];
  steps.forEach(st => { if(isRandom(st)) st.tg.forEach(i => { if(!G.randIn.includes(i)) G.randIn.push(i); }); });
  // 打っていないのに戻るかもしれないマスを先に聞く(候補が少なく、減っていれば他のマスの候補を絞れる)
  G.pending = [...hit].sort((a,b) => ((G.obs[b] && G.obs[b].modoriOnly) ? 1 : 0) - ((G.obs[a] && G.obs[a].modoriOnly) ? 1 : 0) || a - b);

  invalidateRec(); clearLit();
  // 入力するものが無い手(温度操作だけ)なら、そのまま次の一手まで出す
  if(!G.pending.length){ G.msg = null; renderAll(); save(); autoCalc(); return; }
  G.msg = null;
  renderAll(); save();
  // 叩いたマスの結果入力をそのまま開く(ゲームで結果を見たらすぐ選べるように)
  openPad('mass', G.pending[0]);
}

// 手動で打った手を記録できるよう、探索の絞り込みを使わずに列挙する。
let otherOptions = [], otherMoves = [];
function otherChoices(){
  const skills = G.hs === 1 && !G.hsUsed ? SKILLS.concat(HS_SKILL) : SKILLS;
  return skills.flatMap(sk => {
    const nt = G.temp + sk.tempDelta;
    if(sk.lv > G.level || nt <= 0) return [];
    if(sk.key && !getRollCandidates(sk, G.temp, G.trait, false)) return [];
    const sets = sk.random
      ? [G.masses.flatMap((m, i) => m.off ? [] : [i])].filter(tg => tg.length)
      : enumerateTargetSets(sk);
    const cost = actualCostOf(sk, G.temp, G.trait);
    return sets.length ? [{ sk, cost, targets: sets.map(tg => ({ sk, tg, c:cost, nt })) }] : [];
  });
}
function openOther(){
  if(document.getElementById('otherBtn').disabled) return;
  otherOptions = G.temp > 0 ? otherChoices() : [];
  document.getElementById('otherTitle').textContent = '別の手';
  document.getElementById('otherBody').innerHTML = '<div class="oth-list kaji-other-list">' + otherOptions.map(({ sk, cost }, i) =>
    `<button type="button" onclick="pickOther(${i})"${cost > G.focus ? ' disabled' : ''}>${sk.name}<small>消費 ${cost}</small></button>`
  ).join('') + '<button type="button" onclick="closeOther(); finishGame()">仕上げた<small>ここで終える</small></button></div>';
  openCraftSheet('otherModal');
}
function closeOther(){
  closeCraftSheet('otherModal');
  otherOptions = [];
  otherMoves = [];
}
function pickOther(i){
  const option = otherOptions[i];
  if(!option || option.cost > G.focus) return;
  otherMoves = option.targets;
  if(!option.sk.masses){ useOther(0); return; }

  document.getElementById('otherTitle').textContent = option.sk.name;
  const body = document.getElementById('otherBody');
  // エンジンの組の先頭は、技の形の起点(上下打ちなら上、4連打ちなら有効なマスの左上)。
  const anchors = new Map(otherMoves.map(({ tg }, k) => [tg[0], k]));
  if(anchors.size !== otherMoves.length){
    body.innerHTML = '<div class="oth-list kaji-other-list">' + otherMoves.map(({ tg }, k) =>
      `<button type="button" onclick="useOther(${k})">${tg.map(j => 'マス'+(j+1)).join('・')}</button>`
    ).join('') + '</div>';
  }else{
    const cells = G.masses.map((m, j) => {
      if(m.off) return '<span aria-hidden="true"></span>';
      const k = anchors.get(j);
      if(k === undefined) return `<button type="button" disabled>${j+1}</button>`;
      const tg = otherMoves[k].tg;
      const tags = tg.length > 1 ? '<span class="oth-targets">' + tg.map(n =>
        `<span class="tag">マス${n+1}</span>`).join('') + '</span>' : '';
      return `<button type="button" data-cell-index="${j}" onclick="useOther(${k})">${j+1}${tags}</button>`;
    });
    body.innerHTML = '<div class="oth-grid kaji-other-grid">' + cells.join('') + '</div>';
  }
  body.querySelector('button:enabled')?.focus({ preventScroll:true });
}
function useOther(i){
  const mv = otherMoves[i];
  if(!mv) return;
  closeOther();
  applySteps([{ name:mv.sk.name, tg:mv.tg, temp:G.temp, cost:mv.c,
    tempAfter:mv.nt, traitOn:traitActive(G.temp) }]);
}

function undoExec(){
  if(!G.undoSnap) return;
  const u = G.undoSnap;
  // 必殺のチャージの押し間違い。チャージだけを戻す
  if(u.hsCharge){
    GameLog.ev('undo', { hs: true });
    G.hs = 0; G.hsUsed = false;
    G.undoSnap = u.prev || null;
    invalidateRec(); G.msg = null;
    renderAll(); save();
    autoCalc();
    return;
  }
  // 盤全体の控え(商材の切り替え・最初から・手動設定・ゾーンの反映の前の状態。記録が始まる前の切り替えなど。withOutcome)
  if(u.full){
    GameLog.ev('undo', { full: true });
    applyState(u.full);
    renderAll(); save(); autoCalc();
    return;
  }
  GameLog.ev('undo');
  G.temp = u.temp; G.focus = u.focus;
  litMassIndex = (typeof u.lit === 'number') ? u.lit : null;
  G.hs = u.hs || 0; G.hsUsed = !!u.hsUsed;
  G.masses = u.masses.map(m=>({...m}));
  G.pending = u.pending.slice();
  if(typeof u.histLen === 'number') G.hist.length = u.histLen;
  // 理想値の分布も戻す。戻さないと、取り消した打撃の観測が残ったままになる
  if(Array.isArray(u.posts)) G.posts = u.posts.map(p=>p.slice());
  if(Array.isArray(u.obs))   G.obs = u.obs.slice();
  G.corrected = (u.corrected || []).slice();
  G.randIn = Array.isArray(u.randIn) ? u.randIn.slice() : [];
  G.modoriIn = u.modoriIn || [];
  G.undoSnap = u.prev || null;             // チャージの控えがあれば、続けて取り消せる
  invalidateRec(); G.msg = null;
  renderAll(); save(); autoCalc();
}

/* ====== 計算 ====== */
let CALC_BUSY = false;
let CALC_AGAIN = null;   // 計算中に求められた、最後の局面の計算
// 計算に使う局面。変更のたびに invalidateRec で数(calcRevision)を進めるが、進め忘れた変更があっても
// 古い計算の手を出さないよう、局面そのものも比べる
function calcKey(){
  return JSON.stringify([G.preset, G.trait, G.level, G.hammerId, G.star, G.kotsu, G.temp, G.focus, G.hs || 0, litMassIndex,
    G.hist.length, G.pending, G.masses.map(m => [m.current, m.zoneLow, m.zoneHigh, !!m.off])]);
}
// 全マス到達でも温度が残っていれば、必殺・やり直しの手を調べる(先読みは回らないので軽い)。
// 手の反映・チャージ・取り消し・値の手直し・再開のどの後でも、同じ盤なら同じ推奨にする
function autoCalc(){
  const ready = G.preset && !G.rec && !noMove && !G.pending.length && !needLitPick() && G.temp > 0;
  if(CALC_BUSY){ CALC_AGAIN = ready; return; }
  if(ready) doCalc();
}
function setCalcProgress(pct, label){
  const btn = document.getElementById('calcBtn');
  btn.querySelector('.btn-main').textContent = label;
  document.getElementById('calcBar').firstChild.style.width = Math.round(pct*100) + '%';
}
async function doCalc(){
  if(CALC_BUSY || !G.preset || G.pending.length || needLitPick()) return;
  CALC_BUSY = true; CALC_AGAIN = null; calcFailed = false;
  const started = performance.now();
  G.recN = 1;
  const revision = calcRevision, key0 = calcKey();
  let stale = false;
  const moved = () => calcRevision !== revision || calcKey() !== key0;
  const btn = document.getElementById('calcBtn');
  btn.disabled = true;
  btn.classList.add('busy');
  syncCalcButton();
  btn.innerHTML = '<span class="btn-main">先読み中 0%</span><span id="calcBar" class="calcbar" aria-hidden="true"><span></span></span>';
  try{
    await new Promise(r=>setTimeout(r, 20));
    if(!moved()){
      const cfg = cfgOf();
      HS = hsOpen() ? (G.hs || 0) : 0;  // 必殺の状態(先読みの Worker には mcSnapshot で渡る)。覚える前のレベルなら無い
      // 直前に打った手(火力上げの直後に冷やし込み、のような打ち消し合う温度操作を選ばないため)
      const lastH = G.hist.length ? G.hist[G.hist.length - 1] : null, lastSk = lastH ? skillByName(lastH.name) : null;
      PREV_SK = lastSk ? lastSk.id : null;
      const ms = G.masses.map(m=>({current:m.current, zoneLow:m.zoneLow, zoneHigh:m.zoneHigh}));
      // 戻りの地金では、全マスがゾーンに入った後も、もう一度ねらった方が大成功の見込みが上がる時はその手を出す
      // 必殺が残っていれば先に使う(必ず会心なので、やり直しより確実)
      const done = boardDone(ms, G.trait) && G.temp > 0;
      const redo = done ? (hsEndMove(ms, G.focus, G.temp, cfg, PARAMS) || endRedo(ms, G.focus, G.temp, PARAMS, cfg)) : null;
      let rec = redo;
      G.msg = null;
      if(!redo && !boardDone(ms, G.trait) && G.temp > 0){
        // 先読みは Worker に分担させる(使えない環境では画面側で計算する。どちらも同じ手になる)
        rec = await MCPool.strat(ms, G.focus, G.temp, PARAMS, cfg, (done, total, n, ext)=>{
          if(!moved()) setCalcProgress(done/total, `先読み中 ${Math.round(done/total*100)}% (候補${n}手${ext ? '・接戦のため追加中' : ''})`);
        });
        if(!moved()) setCalcProgress(1, '手順を組み立て中…');
        await new Promise(r=>setTimeout(r, 0));
      }
      if(!moved()) await MCPool.plan(ms, cfg, rec);
      // 手順までそろい、局面が同じ時だけ推奨手を盤に出す。
      stale = moved();
      if(!stale){
        G.rec = rec;
        noMove = !rec;
        if(!redo) G.recN = recChain();
        if(rec) GameLog.ev('rec', Object.assign({
          sk: rec.sk.name, tg: rec.tg.map(i => i + 1), calcMs: Math.round(performance.now() - started)
        }, redo ? { redo: true } : G.recN > 1 ? { n: G.recN } : {}));
      }
    }else stale = true;
    if(stale) G.plan = [];
    renderAll();
  }catch(e){
    stale = moved();
    G.plan = [];
    if(!stale){ G.rec = null; noMove = false; calcFailed = true; console.warn('鍛冶の計算に失敗しました', e); }
    renderAll();
  }
  CALC_BUSY = false; btn.classList.remove('busy'); syncCalcButton();
  // 計算中に計算を求められていて(必殺の切り替え・最後の値の入力など)、局面が変わっていれば計算し直す。
  // 同じ局面なら今の結果で足りる
  const again = CALC_AGAIN && stale;
  CALC_AGAIN = null;
  if(again) autoCalc();
}

/* ====== テンキー ====== */
// 電卓と同じ操作感にする。
//   数字だけ入力して決定 → その値をそのまま設定
//   ＋ / － を押してから数字を入力 → 現在値に加算 / 減算
let padTarget=null, padIdx=null, padOp=null, padBuf='';

function observationFor(idx){
  const ob = G.corrected[idx]?.obs || G.obs?.[idx];
  // 戻りは1マスだけ。他のマスで確定していれば、戻っていない候補だけを出す。
  if(ob?.modori && G.corrected.some((entry, i) => i !== idx && entry?.red))
    return ob.modoriOnly ? null : { ...ob, modori: null };
  return ob;
}
function restoreCandidate(idx){
  const prev = G.corrected[idx];
  if(!prev) return;
  G.posts[idx] = prev.post.slice();
  if(prev.skipped?.length){
    const restored = prev.skipped.filter(([i]) => !G.masses[i].off);
    for(const [i, obs] of restored) G.obs[i] = obs;
    const indices = restored.map(([i]) => i);
    G.pending = [...new Set(indices.concat(G.pending))];
    G.modoriIn = [...new Set((G.modoriIn || []).concat(indices))];
  }
  G.corrected[idx] = { obs: prev.obs, post: prev.post };
}
// 打撃後に起こりうる値を全て列挙する。
function candidateValues(idx){
  const ob = observationFor(idx);
  if(!ob) return null;
  const m = G.masses[idx];
  // 戻りで減った後の値(減る量は範囲内のどれか)
  const minus = (arr, red) => { const out = new Set();
    for(const v of arr) for(let a = red.min; a <= red.max; a++) out.add(Math.max(0, v - a));
    return [...out].sort((a,b)=>a-b); };
  const groups = [];
  if(ob.modoriOnly){
    // 打っていないが戻りで減るマス
    if(ob.modori === 'maybe') groups.push({ label:'変わっていない', cls:'n', vals:[ob.before], crit:null, red:false });
    groups.push({ label:'戻りで減った', cls:'r', vals: minus([ob.before], ob.range), crit:null, red:true });
    return { groups, name: ob.name, modori: true };
  }
  if(!ob.rolls) return null;
  // 会心が理想値ちょうどで止まる場合も「会心が出た」に含める(値はゾーン内の任意の位置になりうる)
  const o = hitOutcomes(ob.before, ob.rolls, m.zoneLow, m.zoneHigh);
  if(ob.cr >= 1) o.normal = [];       // 必殺の効果中は必ず会心なので、会心でない値は出さない
  // 戻りの対象になる/ならない時に実際に起こりうる値だけに絞る(戻りの規則で決まるため)
  const only = (arr, allow) => allow ? arr.filter(v => allow.includes(v)) : arr;
  if(ob.modori !== 'yes'){
    const plainN = ob.modori ? only(o.normal, ob.canPlain) : o.normal;
    const plainC = ob.modori ? only(o.crit, ob.canPlain) : o.crit;
    if(plainN.length) groups.push({ label:'会心が出なかった', cls:'n', vals:plainN, crit:false, red:false });
    if(plainC.length) groups.push({ label:'会心が出た', cls:'c', vals:plainC, crit:true, red:false });
  }
  if(ob.modori){
    const redN = minus(only(o.normal, ob.canRed), ob.range), redC = minus(only(o.crit, ob.canRed), ob.range);
    if(redN.length) groups.push({ label:'会心なし・戻りで減った', cls:'r', vals: redN, crit:false, red:true });
    if(redC.length) groups.push({ label:'会心あり・戻りで減った', cls:'rc', vals: redC, crit:true, red:true });
  }
  return { groups, name: ob.name, modori: !!ob.modori };
}
// 候補を選んだとき。会心の有無まで受け取って理想値の分布を更新する
// red: 戻りで減った後の値を選んだ(減る前の値は範囲内のどれか)
function pickValue(idx, val, wasCrit, red){
  if(!Number.isFinite(val)) return;      // 想定外の値では状態を壊さない
  const prev = G.corrected[idx];
  const ob = observationFor(idx);
  if(prev){
    if(!red) restoreCandidate(idx);
    else G.posts[idx] = prev.post.slice();
  } else if(ob){
    ensurePosts();
    G.corrected[idx] = { obs: G.obs[idx], post: G.posts[idx].slice() };
  }
  // 会心率の集計用(tools/log-collector.gs): 叩いた技・叩いた時の温度・点灯マスか・見込みの会心率と、
  // その値が会心でも会心でなくても出る値か。どの打撃か分からない値(まとめて実行して2回以上叩いた等)は amb
  let hit = { amb: true };
  if(ob && ob.rolls && !ob.modoriOnly){
    const m = G.masses[idx], o = hitOutcomes(ob.before, ob.rolls, m.zoneLow, m.zoneHigh);
    hit = { sk: ob.name, hitTemp: ob.temp, lit: !!ob.lit, cr: Math.round(ob.cr * 10000) / 10000,
            both: o.normal.includes(val) && o.crit.includes(val) };
  }
  // 同じ打撃の選び直しは re を付ける。会心率の集計(tools/log-collector.gs)は、そのマスの前の値を外してから数える
  const before = prev && ob ? ob.before : G.masses[idx].current;
  GameLog.ev('val', Object.assign({ mass: idx + 1, before, val, crit: !!wasCrit, red: !!red }, hit, prev ? { re: true } : {}));
  // 打っていないマスの戻りは理想値と無関係なので、推定は更新しない
  if(ob && ob.rolls && !ob.modoriOnly) updatePost(idx, ob.before, ob.rolls, ob.cr, val, wasCrit, red ? ob.range : undefined);
  glintCell('board', idx, G.masses[idx].current, val);
  G.masses[idx].current = val;
  litMassIndex = validKajiLit(G, litMassIndex);
  if(G.obs) G.obs[idx] = null;
  G.pending = G.pending.filter(i => i !== idx);
  G.randIn = G.randIn.filter(i => i !== idx);
  G.modoriIn = (G.modoriIn || []).filter(i => i !== idx);
  // 戻りだけを聞くマスは入力待ちから外し、戻りの選び直しに備えて控える。
  if(red && G.corrected[idx]){
    const skipped = prev?.skipped || G.pending.filter(j => G.obs?.[j]?.modoriOnly).map(j => [j, G.obs[j]]);
    G.corrected[idx] = { ...G.corrected[idx], red: true, skipped };
    for(const [j] of skipped) G.obs[j] = null;
    const indices = skipped.map(([j]) => j);
    G.pending = G.pending.filter(j => !indices.includes(j));
    G.modoriIn = G.modoriIn.filter(j => !indices.includes(j));
  }
  invalidateRec();
  closePad();
  // 残りがあれば続けて次のマスの入力を開く(1マスごとに盤面へ戻らなくて済むように)
  if(G.pending.length){ renderAll(); save(); openPad('mass', G.pending[0]); return; }
  G.msg = null;
  // 先に盤面へ反映する。計算が点灯待ちで止まる場合、ここで描かないと
  // 最後に入れた値が盤面に出ないまま点灯選択の案内だけが出てしまう。
  renderAll();
  save(); autoCalc();
}
function openPad(kind, idx){
  if(!G.preset) return;                     // 商材を選ぶ前は欄を押せない(見た目も押せない形)
  padTarget=kind; padIdx=idx; padBuf=''; padOp=null;
  let title='';
  const cand = (kind === 'mass') ? candidateValues(idx) : null;
  // みだれ打ちの後で当たったか分からないマス: 「当たらなかった(今の値)」を1つ押すだけで入れられるようにし、
  // 戻りを分けられないマスにも、現在値を選ぶ候補とテンキーを出す。
  const fallback = kind === 'mass' && !cand && G.pending.includes(idx)
    ? G.modoriIn?.includes(idx) ? '変わらなかった' : G.randIn.includes(idx) ? '当たらなかった' : ''
    : '';
  if(kind==='mass'){
    // 見出しはマスの番号だけ(利用者の指示)。戻りの後の値を入れる時は、入れる値を間違えないようにその旨を添える
    title = `マス${idx+1}` + (cand && cand.modori ? '(戻りの後の値)' : '');
  } else if(kind==='temp'){
    title='温度(℃)';
  } else {
    title='残り集中力';
  }
  document.getElementById('padTitle').textContent=title;
  // 結果の入力待ちの間は、見出しの下に打った手と当てたマスを出す(値の画面が札を隠しても、何を打ったかが分かるように)
  const pm = document.getElementById('padMove'), dx = kind === 'mass' && G.pending.length ? lastExecParts() : null;
  pm.hidden = !dx;
  pm.innerHTML = dx ? `<b>${dx.names}</b>${dx.where.map(w => `<span>${w}</span>`).join('')}` : '';
  const cells = document.getElementById('padMasses');
  // 点灯を選び直せる番だけ、値の入力画面に盤と同じ並びでマスを出す。
  cells.hidden = kind !== 'mass' || litMassIndex === null || !litPickMode();
  cells.innerHTML = cells.hidden ? '' : G.masses.map((m, i) => m.off
    ? '<span aria-hidden="true"></span>'
    : `<button type="button" class="cand${i === idx ? ' cur' : ''}" aria-pressed="${i === idx}" data-pad-mass="${i}" onclick="switchPadMass(${i})">マス${i+1}</button>`
  ).join('');
  const box = document.getElementById('padCand');
  const keys = document.getElementById('padKeys');
  if(box){
    if(kind === 'temp'){
      box.innerHTML = tempCandHtml();
      box.style.display = 'block';
      if(keys) keys.style.display = 'none';
    } else if(cand){
      const btn = (v,g) => `<button class="cand${g.crit ? ' crit' : ''}${g.red ? ' red' : ''}"`
        + ` onclick="pickValue(${idx},${v},${g.crit},${g.red})">${v}</button>`;
      box.innerHTML =
        cand.groups.map(g => `<div class="cand-grp"><span class="cand-h ${g.cls}">${g.label}</span>`
          + `<div class="cand-row">${g.vals.map(v => btn(v, g)).join('')}</div></div>`).join('')
      + `<button class="cand-more" onclick="showKeys()">一覧に無い値を自分で入力する</button>`;
      box.style.display = 'block';
      if(keys) keys.style.display = 'none';       // 候補があるならテンキーは畳む
    } else if(fallback){
      const v = Math.round(G.masses[idx].current);
      box.innerHTML = `<div class="cand-grp"><span class="cand-h n">${fallback}</span>`
        + `<div class="cand-row"><button class="cand" onclick="pickValue(${idx},${v},false,false)">${v}</button></div></div>`;
      box.style.display = 'block';
      if(keys) keys.style.display = '';
    } else {
      box.innerHTML=''; box.style.display='none';
      if(keys) keys.style.display = '';
    }
  }
  updatePad();
  openCraftSheet('modal');
  // 温度の一覧は、開いた時に今の温度(50℃刻みでなければ一番近い値)を真ん中に置く
  const tw = kind === 'temp' && document.getElementById('tempWheel');
  const near = tw && tw.querySelector('.tw-item.near');
  if(near) tw.scrollTop = near.offsetTop - (tw.clientHeight - near.offsetHeight) / 2;
}

function switchPadMass(i){
  if(i !== padIdx) openPad('mass', i);
  document.querySelector(`#padMasses [data-pad-mass="${i}"]`)?.focus({ preventScroll:true });
}

// 温度は技で 50℃ 刻み(−50・−150・−300・+300)にしか動かないので、テンキーで4桁打つ代わりに
// 50℃ 刻みの値を並べて1回押すだけで入れられるようにする。全部(45個ほど)を並べると多すぎて見にくいので、
// 一度に5つ見えるスクロールの一覧にし、開いた時は今の温度を真ん中に置く(手直しで入れる温度は、たいてい今の近く。
// 利用者の指示)。上は 2200℃ か、今の温度から火力上げ1回分の高い方まで。
function tempCandHtml(){
  const cur = G.temp;
  const top = Math.max(2200, Math.ceil((cur + 300) / 50) * 50);
  const vals = []; for(let v = 0; v <= top; v += 50) vals.push(v);
  const near = Math.min(top, Math.max(0, Math.round(cur / 50) * 50));
  return `<div class="tw" id="tempWheel">${vals.map(v =>
        `<button class="tw-item${v === cur ? ' cur' : ''}${v === near ? ' near' : ''}" onclick="pickTemp(${v})">${v}</button>`).join('')}</div>`
    + `<button class="cand-more" onclick="showKeys()">一覧に無い値を自分で入力する</button>`;
}
function pickTemp(v){
  if(v === G.temp){ closePad(); return; }   // 今と同じ値なら何も変えない(推奨手も消さない)
  padBuf = String(v); padOp = null; commit();
}
function showKeys(){
  const k = document.getElementById('padKeys');
  const b = document.getElementById('padCand');
  if(k) k.style.display = '';
  if(b) b.style.display = 'none';
}
function closePad(){ closeCraftSheet('modal'); }

function key(k){
  if(k==='del'){
    if(padBuf) padBuf=padBuf.slice(0,-1);
    else padOp=null;               // 数字が無ければ演算子を取り消す
  } else if(k==='plus' || k==='minus'){
    padOp = (padOp===k) ? null : k;  // 同じキーをもう一度押すと解除
    padBuf='';
  } else if(padBuf.length<5){
    padBuf+=k;
  }
  updatePad();
}

function curValue(){
  return padTarget==='mass' ? Math.round(G.masses[padIdx].current)
       : padTarget==='temp' ? G.temp : G.focus;
}

function updatePad(){
  const cur = curValue();
  const n = Number(padBuf||'0');
  let pre='', val=padBuf||'0', res='';
  if(padOp==='plus'){  pre = `${cur} ＋`; res = cur + n; }
  else if(padOp==='minus'){ pre = `${cur} －`; res = Math.max(0, cur - n); }
  document.getElementById('padPre').textContent = pre;
  document.getElementById('padVal').textContent = val;
  const rEl = document.getElementById('padRes');
  if(rEl) rEl.textContent = padOp ? `= ${res}` : `現在 ${cur}`;
  // 数字を入れるまで「決定」は押せない(裁縫と同じ。前は空のまま押すと今の値のまま閉じていた)
  const ok = document.getElementById('padOk');
  if(ok) ok.disabled = padBuf === '';
  const p=document.getElementById('kPlus'), m=document.getElementById('kMinus');
  if(p) p.classList.toggle('on', padOp==='plus');
  if(m) m.classList.toggle('on', padOp==='minus');
}

function commit(){
  if(padBuf === '') return;                  // 数字を入れるまで押せない(updatePad)
  const cur = curValue();
  const n = Number(padBuf||'0');
  let v;
  if(padOp==='plus') v = cur + n;
  else if(padOp==='minus') v = cur - n;
  else v = n;
  v = Math.max(0, v);
  GameLog.ev('edit', { target: padTarget, mass: padTarget === 'mass' ? padIdx + 1 : null, val: v });
  if(padTarget==='mass'){
    restoreCandidate(padIdx);
    glintCell('board', padIdx, G.masses[padIdx].current, v);
    G.masses[padIdx].current = v;
    litMassIndex = validKajiLit(G, litMassIndex);
    // 手入力は会心の有無が分からないので理想値の絞り込みには使わないが、
    // 打撃の記録(打つ前の値とロール候補)はここで使い終わったので必ず消す。
    // 残すと、次にこのマスを叩いた時に候補ボタンが出ず、
    // 再びこのマスを開いた時には古い値を元にした候補が並んでしまう。
    if(G.obs) G.obs[padIdx] = null;
    G.pending = G.pending.filter(i => i !== padIdx);
    G.randIn = G.randIn.filter(i => i !== padIdx);
    G.modoriIn = (G.modoriIn || []).filter(i => i !== padIdx);
    if(!G.pending.length) G.msg = null;
  }
  else if(padTarget==='temp') G.temp = v;
  else G.focus = v;
  // 温度・集中力・マス値を手で直した時点で、前の計算結果は別局面のものになる。
  // 点灯マスは温度で決まるので、温度を直した時だけ消す。
  // (マス値や集中力の修正で消すと、同じ手番なのに点灯の選び直しを求めてしまう)
  invalidateRec();
  if(padTarget === 'temp') clearLit();
  closePad(); renderAll(); save();
  // 候補ボタンから選んだ時(pickValue)と同じく、残りがあれば続けて開き、揃ったら次の一手まで出す
  if(padTarget === 'mass' && G.pending.length){
    openPad('mass', G.pending[0]);
  }
  autoCalc();
}

/* ====== 設定 ====== */
// レベルとハンマーの画面(gear.js。裁縫と同じ部品)。job のレベルと、ハンマー・ハンマーの★を選ぶ。
// ハンマーは3つの鍛冶で同じ物なので、選んであれば選んだ状態で開く。レベルはその職人を初めて作る時は空で開く
function openGear(job, okLabel, onOk){
  GearSheet.open({ title:'レベルとハンマー', levelLabel: job === 'custom' ? '職人レベル' : JOB_LABEL[job] + 'のレベル',
    toolLabel:'ハンマー', level: G.levels[job] || null, tool: G.gearSet ? G.hammerId : null, star: G.gearSet ? G.star : null,
    okLabel, onOk: (level, tool, star) => onOk({ level, tool, star }) });
}
function setGear(job, g){ G.levels[job] = g.level; G.hammerId = g.tool; G.star = g.star; G.gearSet = true; }
// 設定の欄の「レベルとハンマー」から直す(今の商材の職人のレベルと、ハンマー)。
// 打ち始める前なら、集中力を新しい上限で入れ直す。打ち始めた後は、集中力は今の値(ゲームに合わせた値)のまま
// (前は上限の差をどうするか確かめの画面で聞いていた。差でずらすと、合わせた値が変わったり負になったりする)
function openGearEdit(){
  if(!G.preset) return;
  const job = jobOf(G.preset);
  openGear(job, '決定', g => {
    const fresh = !GameLog.active() && !boardTouched();
    const before = [G.level, G.hammerId, G.star].join('/');
    setGear(job, g);
    G.level = g.level;
    if(before === [G.level, G.hammerId, G.star].join('/')) return;
    if(fresh) G.focus = fullFocus();
    if(!hsOpen()){ G.hs = 0; G.hsUsed = false; }     // 必殺を覚える前のレベルにした
    // レベル・ハンマー・★は伸びと会心率に効く。古い推奨手は別の条件の計算なので消す
    invalidateRec(); G.msg = null;
    renderAll(); save(); autoCalc();
  });
}
// この商材のコツ(商材ごとに覚える)
function onKotsuChange(v){
  if(!G.preset) return;
  G.kotsu = v === '1'; G.kotsuOf[G.preset] = G.kotsu; G.kotsuLast = G.kotsu;
  invalidateRec();
  renderAll(); save(); autoCalc();
}
// 地金特性(手動設定の時だけ選べる。登録してある商材は商材で決まる)
function onTraitChange(v){
  if(G.preset !== 'custom' || v === G.trait) return;
  G.trait = v;
  // 地金特性を切り替えたら点灯の記録は意味を失う。残すと威力会心率上昇に戻したとき、古い点灯が復活する
  clearLit();
  invalidateRec();
  renderAll(); save(); autoCalc();
}

/* ====== 商材の選択・最初から・仕上げた ======
   ・記録が始まる前(1手目を「打った」より前)は、すぐ行い、「取り消す」で前の状態(商材・設定・盤・値・入力待ち・観測)に戻せる。
     確かめの画面は出さない(画面の決まり。前はブラウザの確かめの画面を出していた)。
   ・記録が始まった後は、結果を選んでから行う(利用者の指示の記録のため)。選んだ結果で記録を閉じて送るので、
     取り消しでは戻さない(戻すと同じ対局を2回記録してしまう)。 */
function stateObj(includeUndo = true){
  return JSON.parse(JSON.stringify({ v:2, preset:G.preset, name:itemName(), trait:G.trait,
    temp:G.temp, focus:G.focus, masses:G.masses, lit:litMassIndex, pending:G.pending, hist:G.hist, posts:G.posts, obs:G.obs,
    corrected:G.corrected, hs:G.hs, hsUsed:G.hsUsed, randIn:G.randIn, modoriIn:G.modoriIn, showRange:G.showRange,
    undoSnap:includeUndo ? G.undoSnap : undefined,
    levels:G.levels, gearSet:G.gearSet, hammerId:G.hammerId, star:G.star, kotsuOf:G.kotsuOf, kotsuLast:G.kotsuLast,
    recent:G.recent }));
}
function withOutcome(fn, mode){
  if(GameLog.active()){ askOutcome(fn, mode); return; }
  const snap = G.preset ? { full: stateObj(false) } : null;
  fn();
  if(snap){ G.undoSnap = snap; syncCalcButton(); save(); }
}
// 選ぶ画面で商材を選んだ時。今と同じ商材なら何もしない。その職人のレベル(とハンマー)をまだ選んでいなければ、先に選んでもらう
function pickItem(k){
  closePicker();
  if(k === G.preset) return;
  const job = jobOf(k);
  // 手動設定は、今の商材のレベルを引き継ぐ(打っている途中でゾーンを直すために入ることが多い)
  const known = G.gearSet && (k === 'custom' && G.preset ? true : !!G.levels[job]);
  const go = g => {
    if(k === 'custom'){ enterCustom(g); return; }
    withOutcome(() => {
      if(g) setGear(job, g);
      G.preset = k;
      G.recent = [k, ...G.recent.filter(id => id !== k)].slice(0, 4);
      resetAll();
    }, 'reset');
  };
  if(known) go(null); else openGear(job, '始める', go);
}
// 手動設定に入る。今の盤(ゾーン・値・記録)はそのままで、ゾーンを自分で直せるようにする。取り消しで前の商材に戻せる
function enterCustom(g){
  const snap = G.preset ? { full: stateObj(false) } : null;
  if(g) setGear('custom', g);
  else if(G.preset){ G.levels.custom = G.level; G.kotsuOf.custom = G.kotsu; }   // 今の商材の条件のまま
  G.preset = 'custom';
  G.level = G.levels.custom || G.level; G.kotsu = kotsuFor('custom');
  if(G.masses.length !== 6 && G.masses.length !== 8) resetAll();               // 盤が無ければ作る
  else { applyThreshold(); invalidateRec(); }
  const box = document.getElementById('zoneEdit');
  box.style.display = 'block';
  renderZoneRows();
  // ゾーンの入力欄は設定の中にあるので、開いて見せる
  const acc = document.getElementById('setAcc');
  if(acc) acc.open = true;
  if(snap) G.undoSnap = snap;
  renderAll(); save(); autoCalc();
  box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function finishGame(){ askOutcome(resetAll, 'finish'); }

// 各マスのゾーン入力欄を描く
function renderZoneRows(){
  const el = document.getElementById('zoneRows');
  if(!el) return;
  document.querySelectorAll('#zoneSize button').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === G.masses.length));
  el.innerHTML = G.masses.map((m,i)=>{
    const on = !m.off;
    // 無効化したマスはゾーンを0にしているので、入力欄には控えを表示する
    const lo = on ? m.zoneLow  : (m.oLo || '');
    const hi = on ? m.zoneHigh : (m.oHi || '');
    return `<div class="zrow${on?'':' zoff'}" id="z-row-${i}">
       <input type="checkbox" class="zchk" id="z-on-${i}" ${on?'checked':''}
              onchange="onZoneToggle(${i})">
       <span class="zl">マス${i+1}</span>
       <input type="number" id="z-lo-${i}" value="${lo}" min="1" max="999"
              oninput="readZones()">
       <span class="zs">〜</span>
       <input type="number" id="z-hi-${i}" value="${hi}" min="1" max="999"
              oninput="readZones()">
     </div>`;}).join('');
  showZoneThreshold();
  readZones(false);
}
// 手動設定の盤の大きさ(6マス=3段 / 8マス=4段)。8マスにすると、マス7・8を使わない状態で足す(チェックを入れて使う)。
// 6マスに戻す時は、マス7・8を消す。盤の形が変わるので、盤面と履歴は最初に戻す。
// 確かめの画面は出さず、取り消しで戻せる(打ち始めた後は結果を選んでから。withOutcome)
function setCustomSize(n){
  if(G.preset !== 'custom' || (n !== 6 && n !== 8) || G.masses.length === n) return;
  withOutcome(() => resizeCustom(n), 'reset');
}
function resizeCustom(n){
  if(n === 8) while(G.masses.length < 8) G.masses.push({ current:0, zoneLow:0, zoneHigh:0, off:true });
  else G.masses = G.masses.slice(0, 6);
  resetAll();                       // 手動設定はゾーンと使うマスを引き継いで、数値だけ最初に戻す
}
// 許容誤差はチェックの入ったマスの数で決まるので、入切に合わせてその場で出す
function showZoneThreshold(){
  const el = document.getElementById('z-th-auto');
  if(!el) return;
  let n = 0;
  for(let i = 0; i < G.masses.length; i++){ const c = document.getElementById('z-on-'+i); if(c ? c.checked : !G.masses[i].off) n++; }
  el.textContent = thresholdForMasses(n) + ' 以下で大成功(' + n + 'マス)';
}

// チェックの入切で行の見た目だけ切り替える(反映はボタンで行う)
function onZoneToggle(i){
  const row = document.getElementById('z-row-'+i);
  const on  = document.getElementById('z-on-'+i).checked;
  if(row) row.classList.toggle('zoff', !on);
  showZoneThreshold();
  readZones();
}

// 入力欄の状態を更新し、有効なゾーンだけを反映できるようにする。
function readZones(dirty = true){
  const next = G.masses.map((_, i) => {
    const check = document.getElementById('z-on-'+i);
    const low = document.getElementById('z-lo-'+i), high = document.getElementById('z-hi-'+i);
    const on = check.checked, lo = Number(low.value), hi = Number(high.value);
    low.disabled = high.disabled = !on;
    const badLow = on && (!Number.isInteger(lo) || lo < 1 || lo > 999);
    const badHigh = on && (!Number.isInteger(hi) || hi < 1 || hi > 999 || (!badLow && hi < lo));
    low.setAttribute('aria-invalid', String(badLow));
    high.setAttribute('aria-invalid', String(badHigh));
    return { i, on, lo, hi, invalid: badLow || badHigh };
  });
  const empty = !next.some(x => x.on);
  const button = document.getElementById('zoneApply');
  document.getElementById('zoneRows').classList.toggle('zempty', empty);
  document.getElementById('zoneRows').classList.toggle('zdirty', dirty);
  button.disabled = !dirty || empty || next.some(x => x.invalid);
  return button.disabled ? null : next;
}

function applyZones(){
  const next = readZones();
  if(!next) return;
  const snap = { full: stateObj(false) };          // 反映で変わる値・観測・入力待ちを、取り消しで戻せるように
  G.corrected = G.corrected.slice();
  for(const x of next){
    const m = G.masses[x.i];
    if(m.off === x.on || m.zoneLow !== x.lo || m.zoneHigh !== x.hi) G.corrected[x.i] = null;
    m.oLo = isFinite(x.lo) && x.lo > 0 ? x.lo : m.oLo;   // 控え(再有効化時の初期値)
    m.oHi = isFinite(x.hi) && x.hi > 0 ? x.hi : m.oHi;
    if(x.on){
      m.off = false; m.zoneLow = x.lo; m.zoneHigh = x.hi;
      if(m.current > x.hi + 50) m.current = 0;
    }else{
      // 使わないマスは「幅0のゾーンに到達済み」として扱う。
      // 既存の未到達判定(current < zoneLow)が全て自動で素通りするため、
      // 評価・終局判定・推奨のいずれにも影響しない。
      m.off = true; m.zoneLow = 0; m.zoneHigh = 0; m.current = 0;
    }
  }
  syncActiveMask();
  // 盤面の定義が変わったので点灯は選び直してもらう。
  // 残すと、外したマスや到達済みになったマスが「点灯中」のまま残る。
  clearLit();
  // 使わなくなったマスに実測値の入力要求が残ると、盤面に無いマスのボタンが出る
  G.pending = G.pending.filter(i => !G.masses[i].off);
  G.modoriIn = (G.modoriIn || []).filter(i => !G.masses[i].off);
  if(Array.isArray(G.obs)) G.masses.forEach((m,i)=>{ if(m.off) G.obs[i] = null; });
  G.preset = 'custom';
  applyThreshold();                  // 使うマスの数が変わるので、許容誤差も決め直す
  invalidateRec();
  G.undoSnap = snap;
  renderZoneRows(); renderAll(); save(); autoCalc();
}

// G.masses の有効/無効を技の対象計算へ反映する
function syncActiveMask(){
  setActiveMask(G.masses.map(m => !m.off));
}

// 最初から。押しても何も変わらない時は押せない(renderHeader)。打ち始めた後は結果を選んでから、その前は取り消しで戻せる
function confirmReset(){
  if(!G.preset || !boardTouched()) return;
  withOutcome(resetAll, 'reset');
}

// 今の商材で新しい盤を始める(レベル・コツ・地金特性は商材から決まる。前は設定の欄の値を読み直していた)
function resetAll(){
  const kind = G.preset;
  document.getElementById('zoneEdit').style.display = kind === 'custom' ? 'block' : 'none';
  if(!kind){ clearBoard(); renderAll(); save(); return; }
  const p = PRESETS[kind];
  if(kind !== 'custom' && p && p.trait) G.trait = p.trait;       // 地金特性は商材で決まる
  G.level = G.levels[jobOf(kind)] || G.level;
  G.kotsu = kotsuFor(kind);
  // 手動設定はやり直しても、入力したゾーンと使用マスの設定を引き継ぐ
  const keep = (kind === 'custom' && (G.masses.length === 6 || G.masses.length === 8))
    ? G.masses.map(m=>({lo:m.zoneLow, hi:m.zoneHigh, off:!!m.off, oLo:m.oLo, oHi:m.oHi}))
    : (p ? p.zones : PRESETS.kagayaki.zones)
        .map(([lo,hi],i)=>({lo, hi, off: !!(p && p.off && p.off.includes(i))}));
  // 使わないマスは「幅0のゾーンに到達済み」として保持する(手動設定のマス非表示と同じ扱い)
  G.masses = keep.map(k=>({current:0, zoneLow:k.off?0:k.lo, zoneHigh:k.off?0:k.hi, off:k.off,
                           oLo:k.oLo, oHi:k.oHi}));
  syncActiveMask();
  applyThreshold();
  G.temp = 1000; clearLit();
  G.focus = fullFocus();
  invalidateRec();
  G.corrected = [];
  G.pending=[]; G.undoSnap=null; G.msg=null; G.hist=[]; G.posts=null; G.obs=null; G.randIn=[]; G.modoriIn=[];
  G.hs = 0; G.hsUsed = false;
  renderZoneRows();
  renderAll(); save(); autoCalc();
}
// 商材を選ぶ前の状態(盤なし)
function clearBoard(){
  G.corrected = [];
  G.preset = null; G.masses = []; G.temp = 1000; G.focus = fullFocus();
  invalidateRec(); G.pending = []; G.undoSnap = null; G.msg = null; G.hist = []; G.posts = null; G.obs = null; G.randIn = []; G.modoriIn = [];
  G.hs = 0; G.hsUsed = false; clearLit();
  syncActiveMask(); applyThreshold();
}

/* ====== 保存 ====== */
// 盤と設定を1つにまとめて保存する(stateObj)。v:2 から、レベルは職人ごと・コツは商材ごと。
// 盤が無い時(商材を選ぶ前)も、選んだレベル・ハンマーは残す
const SKEY='kajiAdvisorStateV1';
function save(){
  try{ localStorage.setItem(SKEY, JSON.stringify({ ...stateObj(), touched: !!G.preset && !!boardTouched() })); }catch(e){}
}
// 前の版(v なし)の保存を今の形にする。何度読み直しても同じ結果になる
//   ・レベルは1つしか持っていなかった。保存していた商材の職人(手動設定・廃止した商材は手動設定)にだけ入れる。
//     ほかの職人は、初めてその職人の商材を選んだ時に聞く(ゲームでは職人ごとにレベルが別なので、同じとは限らない)
//   ・ハンマー・ハンマーの★は3つの鍛冶で同じなので、そのまま使う(選んである扱い)
//   ・廃止した商材は、盤(ゾーン・値・観測・入力待ち)をそのまま手動設定として開く(前は名前だけ別の商材になっていた)
//   ・コツは保存していた商材にだけ入れ、初めての商材の値にもする
function migrate(s){
  if(s.v >= 2) return s;
  const t = Object.assign({}, s, { v:2 });
  if(t.preset && t.preset !== 'custom' && !PRESETS[t.preset]) t.preset = 'custom';
  const lv = Math.round(Number(s.level));
  t.levels = {};
  if(t.preset && lv >= 1 && lv <= 80) t.levels[jobOf(t.preset)] = lv;
  t.gearSet = true;
  const k = typeof s.kotsu === 'boolean' ? s.kotsu : true;   // コツの欄を足す前の保存は「あり」(それまでの計算と同じ)
  t.kotsuLast = k; t.kotsuOf = t.preset ? { [t.preset]: k } : {};
  return t;
}
// 保存(または取り消しの控え)の状態を画面に戻す
function applyState(s){
  G.levels = (s.levels && typeof s.levels === 'object') ? Object.assign({}, s.levels) : {};
  G.gearSet = !!s.gearSet;
  if(HAMMERS[s.hammerId]) G.hammerId = s.hammerId;
  if([0, 1, 2, 3].includes(s.star)) G.star = s.star;
  G.kotsuOf = (s.kotsuOf && typeof s.kotsuOf === 'object') ? Object.assign({}, s.kotsuOf) : {};
  G.kotsuLast = s.kotsuLast !== false;
  G.recent = recentCraftItems(s.recent, k => Object.prototype.hasOwnProperty.call(PRESETS, k));
  G.showRange = typeof s.showRange === 'boolean' ? s.showRange : true;
  const okBoard = s.preset && (s.preset === 'custom' || PRESETS[s.preset])
               && Array.isArray(s.masses) && (s.masses.length === 6 || s.masses.length === 8);
  if(!okBoard){ clearBoard(); document.getElementById('zoneEdit').style.display = 'none'; return; }
  G.preset = s.preset;
  // 前の版の保存には最近の一覧が無い。今の品を最初の1つにして、次に切り替えた時から戻れるようにする
  if(!Array.isArray(s.recent) && PRESETS[s.preset]) G.recent = [s.preset];
  G.trait = s.trait || (PRESETS[s.preset] && PRESETS[s.preset].trait) || 'shuchu';
  if(!G.levels[jobOf(G.preset)]) G.levels[jobOf(G.preset)] = G.level;   // 盤があるのにレベルが無い保存(壊れた旧保存)
  G.level = G.levels[jobOf(G.preset)];
  G.kotsu = kotsuFor(G.preset);
  G.temp = Number.isFinite(s.temp) ? s.temp : 1000;
  G.masses = s.masses.map(m => Object.assign({}, m, { off: !!m.off }));
  G.focus = Number.isFinite(s.focus) ? s.focus : fullFocus();
  G.pending = Array.isArray(s.pending) ? s.pending.slice() : [];
  G.hist = Array.isArray(s.hist) ? s.hist : [];
  G.posts = Array.isArray(s.posts) ? s.posts : null;
  G.obs = Array.isArray(s.obs) ? s.obs : null;
  G.corrected = Array.isArray(s.corrected) ? s.corrected.slice() : [];
  G.randIn = Array.isArray(s.randIn) ? s.randIn.slice() : [];
  G.hs = (s.hs === 1 || s.hs === 2) ? s.hs : 0;
  G.hsUsed = !!s.hsUsed;
  if(!hsOpen()){ G.hs = 0; G.hsUsed = false; }      // 必殺を覚える前のレベルなら「なし」
  syncActiveMask();
  applyThreshold();                 // 許容誤差は素材で決まる(手動設定は使うマスの数)
  // 保存データの点灯が今の盤面で成立するか確かめてから戻す
  // (特性が違う・範囲外・使わないマス・到達済みなら捨てる)
  litMassIndex = validKajiLit(G, s.lit);
  invalidateRec(); G.msg = null;
  G.modoriIn = Array.isArray(s.modoriIn) ? s.modoriIn.filter(i => G.masses[i] && !G.masses[i].off) : [];
  G.pending = [...new Set(G.pending.concat(G.modoriIn))].sort((a,b) =>
    Number(!!G.obs?.[b]?.modoriOnly) - Number(!!G.obs?.[a]?.modoriOnly) || a - b);
  G.undoSnap = s.undoSnap || null;
  const box = document.getElementById('zoneEdit');
  if(box) box.style.display = G.preset === 'custom' ? 'block' : 'none';
  if(G.preset === 'custom') renderZoneRows();
}
// 起動時に読む。盤が戻れば true
function load(){
  let s = null;
  try{ s = JSON.parse(localStorage.getItem(SKEY)); }catch(e){}
  if(!s || typeof s !== 'object'){ clearBoard(); return false; }
  try{ applyState(migrate(s)); }catch(e){ clearBoard(); return false; }
  return !!G.preset;
}

/* ====== 起動 ====== */
// 職人 ▶ 種類 ▶ 商材 の順。種類の中では作成レベルが高い順(同じレベルは CRAFT_ITEMS の順)。
// 開くと今の商材の段から始まり、最近使った商材はどの段でも一番上に出す。
// 率は1品につき1つ。実戦の率(rate)は「約◯%」、それ以外は先読みなしの値(greedy)を「◯%〜」と出す(下限なので5%刻みで切り捨てる。四捨五入だと測った値を上回る)。
const PICK_JOBS = ['武器', '防具', '道具'];
const PICK_TREE = new Map();          // 職人 → 種類 → 商材のキーの並び
for(const j of PICK_JOBS) PICK_TREE.set(j, new Map());
for(const k of PRESET_ORDER){
  const p = PRESETS[k];
  if(!PICK_TREE.has(p.job)) PICK_TREE.set(p.job, new Map());
  const g = PICK_TREE.get(p.job);
  if(!g.has(p.grp)) g.set(p.grp, []);
  g.get(p.grp).push(k);
}
for(const g of PICK_TREE.values()) for(const ks of g.values())
  ks.sort((a, b) => (PRESETS[b].craft || 0) - (PRESETS[a].craft || 0));   // sort は同じ値の順を保つ
let PICK = { job: null, grp: null };
function openPicker(){
  const p = PRESETS[G.preset];
  PICK = (G.preset !== 'custom' && p && p.job) ? { job: p.job, grp: p.grp } : { job: null, grp: null };
  document.getElementById('pkSearch').value = '';
  renderPicker();
  openCraftSheet('pickModal');
  document.querySelector('#pickModal .pad').scrollTop = 0;
}
function closePicker(){ closeCraftSheet('pickModal'); }
// 商材の行。作れるレベルは「職人Lv60」(裁縫と同じ書き方)。名前で探した時は、どの職人・種類の商材かも出す
function itemBtn(k, where){
  const esc = t => String(t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const p = PRESETS[k];
  const rate = typeof p.rate === 'number' ? `約${p.rate}%` : typeof p.greedy === 'number' ? `${Math.floor(p.greedy / 5) * 5}%〜` : '';
  return `<button class="pk-item${k === G.preset ? ' cur' : ''}" data-key="${esc(k)}">`
    + `<span class="pk-name">${esc(p.name)}${where ? `<small class="pk-where">${esc(p.job)}鍛冶・${esc(p.grp)}</small>` : ''}</span>`
    + (rate ? `<span class="pk-rate">${rate}</span>` : '') + `<span class="pk-lv">職人Lv${p.craft}</span></button>`;
}
function itemList(ks, where, noNote, noteKs){
  const notes = [], nk = noteKs || ks;
  if(nk.some(k => typeof PRESETS[k].rate === 'number')) notes.push('約◯%=実戦の大成功率');
  if(nk.some(k => typeof PRESETS[k].rate !== 'number' && typeof PRESETS[k].greedy === 'number'))
    notes.push('◯%〜=先読みなしで測った値');
  return `<div class="pk-list">${ks.map(k => itemBtn(k, where)).join('')}</div>`
    + (notes.length && !noNote ? `<div class="pk-note">${notes.join(' / ')}(Lv80・光★3)</div>` : '');
}
function renderPicker(){
  const esc = t => String(t).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const cur = PRESETS[G.preset];
  // 名前で探す(裁縫と同じ)。作れるレベルの高い順
  const q = document.getElementById('pkSearch').value.trim();
  if(q){
    const hit = PRESET_ORDER.filter(k => PRESETS[k].name.includes(q))
      .sort((a, b) => (PRESETS[b].craft || 0) - (PRESETS[a].craft || 0)).slice(0, 80);
    document.getElementById('pkCrumbs').innerHTML = `<span class="pk-crumb now">「${esc(q)}」の検索結果 ${hit.length}件</span>`;
    document.getElementById('pkBody').innerHTML = itemList(hit, true);
    return;
  }
  const crumbs = [PICK.job ? '<button class="pk-crumb" data-nav="">職人</button>' : '<span class="pk-crumb now">職人</span>'];
  if(PICK.job) crumbs.push(PICK.grp ? `<button class="pk-crumb" data-nav="job">${esc(PICK.job)}鍛冶</button>`
    : `<span class="pk-crumb now">${esc(PICK.job)}鍛冶</span>`);
  if(PICK.grp) crumbs.push(`<span class="pk-crumb now">${esc(PICK.grp)}</span>`);
  document.getElementById('pkCrumbs').innerHTML = crumbs.join('<span class="pk-sep" aria-hidden="true"></span>');
  const recent = G.recent.some(k => k !== G.preset)
    ? `<section class="pk-recent"><h3>最近</h3>${itemList(G.recent, true, !!PICK.grp)}</section>` : '';
  // 下に商材の一覧が続く時は、注記は一覧の下の1つだけにする
  let h = '';
  if(!PICK.job){
    h += '<div class="pk-grid jobs">';
    for(const [job, grps] of PICK_TREE){
      let n = 0; for(const ks of grps.values()) n += ks.length;
      const on = G.preset !== 'custom' && cur && cur.job === job;
      h += `<button class="pk-btn${on ? ' cur' : ''}" data-job="${esc(job)}">${esc(job)}鍛冶<small>${n}件</small></button>`;
    }
    h += '</div>';
    h += `<button class="pk-custom${G.preset === 'custom' ? ' cur' : ''}" data-key="custom">手動設定(ゾーンを自分で入れる)</button>`;
  }else if(!PICK.grp){
    h = '<div class="pk-grid">';
    for(const [grp, ks] of PICK_TREE.get(PICK.job)){
      const on = G.preset !== 'custom' && cur && cur.job === PICK.job && cur.grp === grp;
      h += `<button class="pk-btn${on ? ' cur' : ''}" data-grp="${esc(grp)}">${esc(grp)}<small>${ks.length}件</small></button>`;
    }
    h += '</div>';
  }else{
    const ks = PICK_TREE.get(PICK.job).get(PICK.grp);
    h = itemList(ks, false, false, recent ? ks.concat(G.recent) : ks);
  }
  document.getElementById('pkBody').innerHTML = recent + h;
}
document.getElementById('pickModal').addEventListener('click', e => {
  const b = e.target.closest('button');
  if(!b || b.classList.contains('pad-close')) return;
  const d = b.dataset;
  if('nav' in d){ PICK = { job: d.nav === 'job' ? PICK.job : null, grp: null }; renderPicker(); }
  else if('job' in d){ PICK = { job: d.job, grp: null }; renderPicker(); }
  else if('grp' in d){ PICK.grp = d.grp; renderPicker(); }
  else if('key' in d) pickItem(d.key);             // 今と同じ商材を選んだ時は何もしない(pickItem)
});
document.getElementById('s-kotsu').addEventListener('change', e => onKotsuChange(e.target.value));
document.getElementById('s-trait').addEventListener('change', e => onTraitChange(e.target.value));

const LOADED = load();
GameLog.restore();
// 盤が読めないのに打ちかけの記録が残っていたら、その記録は結果「不明」で閉じる(次の対局の記録に混ぜない)
if(!LOADED && GameLog.active()) GameLog.finish('不明');
save();          // 前の版の保存は、読んだ所で今の形にして書き直す(トップページが品の名前を出せるように)

/* ====== 結果の選択(記録用) ====== */
let OUTCOME_NEXT = null;
// mode: 'finish' = 仕上げた(結果だけ) / 'reset' = 打ち始めた後に最初から・商材の切り替え(途中でやめた も選べる)。裁縫と同じ作り
function askOutcome(next, mode){
  OUTCOME_NEXT = next;
  const fin = mode === 'finish';
  document.getElementById('outcomeTitle').textContent = fin ? '仕上がり' : '今回の結果';
  document.getElementById('outcomeRow').innerHTML = ['大成功', '成功', '失敗'].concat(fin ? [] : ['途中でやめた'])
    .map(o => `<button class="cand" onclick="chooseOutcome('${o}')">${o}</button>`).join('');
  openCraftSheet('outcomeModal');
}
function closeOutcome(){ OUTCOME_NEXT = null; closeCraftSheet('outcomeModal'); }
function chooseOutcome(o){
  const next = OUTCOME_NEXT; closeOutcome();
  GameLog.finish(o);                 // 端末に貯めて送信は裏で行うので、すぐにリセットへ進む
  if(next) next();
}
renderAll();
// 商材を選ぶまでは、選ぶ画面を開いて出す(裁縫と同じ)
if(!G.preset) openPicker();
else autoCalc();

// 設定欄の一番下に、届いている版を出す。画面(ui.js)と見た目(style.css)の版が違えば、
// ブラウザが古いファイルを使っているので、その旨を出す。
(function(){
  const el = document.getElementById('v-ver');
  if(!el) return;
  const me = document.querySelector('script[src^="ui.js"]');
  const js = me ? ((me.getAttribute('src').split('?v=')[1]) || '—') : '—';
  const css = getComputedStyle(document.documentElement).getPropertyValue('--css-ver').trim().replace(/"/g, '') || '—';
  const title = (document.title.match(/V[\d.]+/) || [''])[0];
  el.innerHTML = title
    + (js !== css ? '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>' : '');
})();

// スマホでは下部の操作パネルが画面に固定されている。パネルの高さは状況で変わるので、
// その分だけページ下に余白を取り、設定などの最後の項目がパネルの裏に隠れないようにする。
(function(){
  const foot = document.getElementById('footPanel');
  const mq = window.matchMedia('(max-width: 759px)');
  const sync = () => { document.body.style.paddingBottom = mq.matches ? (foot.offsetHeight + 12) + 'px' : ''; };
  if(typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(foot);
  window.addEventListener('resize', sync);
  sync();
})();

