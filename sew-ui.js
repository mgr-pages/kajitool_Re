/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
/* =====================================================================
   裁縫の画面(sew.html)
   ・ルールは sew-engine.js(SEW)、推奨手は sew-ai.js(SEW_AI)、レシピは sew-recipes.js(SEW_RECIPES)。
   ・ゲームで起きたこと(ぬいパワー・布の特性・縫った後の残り)を入れてもらい、エンジンの局面(g)を進める。
     乱数は使わない(SEW.startTurn・SEW.applyMove)。
   ・1ターンの流れ:
       1. ターンの始め: ぬいパワーが決まっていなければ選んでもらう(「？」・シフトの後)。
          布の特性のターン(5・9・13…)なら、再生したマスの残り・光ったマスを入れてもらう。
       2. 入力がそろったら推奨手を自動で計算して出す。
       3. 「使った」を押したら、当たったマスの新しい残りを入れてもらう(候補を出す)。そろったら次のターンへ。
   ・ゲームの盤面の数字は「進み」(縫った量。0 から始まり、基準値に向かって積み上がる。利用者 2026-10-20)。
     画面に出す数字・入力される数字は進みで、中の計算(エンジン・記録)は残り(基準値 − 縫った量)で持つ(prog・fromProg で変える)。
   ・対局の記録は鍛冶と同じ送り先に送る(gamelog.js の GLOG_QUEUE に貯めて GameLog.flush)。画面には出さない。
   ===================================================================== */
'use strict';

const SKEY = 'sewAdvisorStateV1';
const SEW_LOG_CUR = 'sewAdvisorLogCurV1';
// 試し打ち(先読み)。終盤の際どい判断(sew-ai.js の chooseEndMC)と、削りの手(chooseBulkMC)。引き継ぎ資料の 9-4
// ms: 1手の試し打ちの時間の上限(遅い端末で待たせすぎないため。上限に届かなければ、上限なしと同じ手)
const SEW_AI_PARAMS = { endMC: { K: 3, R: 32, z: 2, lo: 0.02, hi: 0.98, gap: 0.1, seed: 1, ms: 5000 },
                        bulkMC: { K: 3, R: 24, z: 2, seed: 7, ms: 5000 } };
const CAT_JA = { head: 'アタマ', body_upper: 'からだ上', body_lower: 'からだ下', arm: 'ウデ', leg: '足' };
const CAT_ORDER = ['body_upper', 'body_lower', 'head', 'arm', 'leg'];
const CLOTH_JA = { normal: '通常の布', regen: '再生布', rainbow: '虹布', light: '光布' };
const CLOTH_SHORT = { normal: '通常', regen: '再生', rainbow: '虹', light: '光' };
const POW_SHORT = { weak: '弱', normal: '普', strong: '強', strongest: '最', critx2: '会', unknown: '？' };

/* ===== 状態 ===== */
// S.g はエンジンの局面(SEW.newGame の形)。保存する時はレシピを番号にして持つ
// gearSet: レベル・さいほう針・さいほう針の★を選んだか。初めて縫う前に選んでもらう(利用者 2026-12-03。鍛冶と同じ gear.js の画面)
// kotsuOf: レシピのコツ(ゲームではレシピごとにつかむ)。初めてのレシピは最後に選んだ値(kotsuLast)
let S = null;
function defaultState(){
  return { v: 2, recipeId: null, recipeName: null, level: 80, needle: 'light', star: 3, kotsu: true,
           gearSet: false, kotsuOf: {}, kotsuLast: true, recent: [],
           g: null, phase: 'none', turnIn: null, rec: null, move: null, pend: [], obs: {}, undo: [], msg: null, regenIn: null };
}
function kotsuFor(id){ return typeof S.kotsuOf[id] === 'boolean' ? S.kotsuOf[id] : S.kotsuLast !== false; }
function cfgOf(){ return { level: S.level, needle: S.needle, star: S.star, kotsu: S.kotsu }; }
function recipeOf(id){ return SEW_RECIPES.find(r => r.id === id) || null; }
function rem(i){ return S.g.base[i] - S.g.cum[i]; }
// 残り ⇔ 画面に出す進み(縫った量)
function prog(i, r){ return S.g.base[i] - r; }
function fromProg(i, v){ return S.g.base[i] - v; }
function cellName(i){ return 'マス' + (i + 1); }

// 保存の形(局面のレシピは番号だけにする)。取り消しの控え(切り替えの前の状態)も同じ形で持つ
function stateObj(){
  const g = S.g ? Object.assign({}, S.g, { recipe: undefined }) : null;
  const undo = S.undo.map(u => u.full ? u : Object.assign({}, u, { g: u.g ? Object.assign({}, u.g, { recipe: undefined }) : null }));
  return JSON.parse(JSON.stringify(Object.assign({}, S, { g, undo })));
}
function save(){
  try{ localStorage.setItem(SKEY, JSON.stringify({ ...stateObj(), touched: !!boardTouched() })); }catch(e){}
}
// 保存(または控え)を戻す。局面にレシピを付け直す(控えはそれぞれ自分のレシピの番号を持つ)
function applyState(d){
  S = Object.assign(defaultState(), d);
  S.recent = recentCraftItems(S.recent, id => recipeOf(id));
  const rec = recipeOf(S.recipeId);
  if(!rec){ S.g = null; S.phase = 'none'; S.undo = []; return; }
  S.recipeName = rec.name;
  // 前の版の保存には最近の一覧が無い。今の品を最初の1つにして、次に切り替えた時から戻れるようにする
  if(!Array.isArray(d && d.recent)) S.recent = [S.recipeId];
  if(S.g){
    S.g.recipe = rec;
    if(clearUnavailableHS(S.g)) S.rec = null;
  }
  for(const u of S.undo) if(u.g){
    u.g.recipe = rec;
    if(clearUnavailableHS(u.g)) u.rec = null;
  }
}
// 前の版(v なし)の保存: レベル・針・★は選んであった扱い(初めての画面は出さない)。コツは保存していたレシピにだけ入れる
function migrate(d){
  if(d.v >= 2) return d;
  const k = typeof d.kotsu === 'boolean' ? d.kotsu : true;
  return Object.assign({}, d, { v: 2, gearSet: true, kotsuLast: k, kotsuOf: d.recipeId ? { [d.recipeId]: k } : {} });
}
function load(){
  S = defaultState();
  let d = null; try{ d = JSON.parse(localStorage.getItem(SKEY)); }catch(e){}
  if(!d || typeof d !== 'object') return;
  try{ applyState(migrate(d)); }catch(e){ S = defaultState(); }
}

/* ===== 対局の記録(鍛冶と同じ送り先。画面には出さない) ===== */
const SewLog = (function(){
  const rd = k => { try{ return JSON.parse(localStorage.getItem(k)); }catch(e){ return null; } };
  const wr = (k, v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
  function rid(){ const a = new Uint8Array(8); (self.crypto || window.crypto).getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); }
  function device(){
    let d = null; try{ d = localStorage.getItem(GLOG_DEV); }catch(e){}
    if(!d){ d = rid(); try{ localStorage.setItem(GLOG_DEV, d); }catch(e){} }
    return d;
  }
  function snap(){ return S.g ? { turn: S.g.turn + 1, focus: S.g.focus, rems: S.g.base.map((b, i) => b - S.g.cum[i]) } : null; }
  let cur = rd(SEW_LOG_CUR);
  function ensure(){
    if(cur) return cur;
    const r = S.g.recipe, T = ((r.oldLimit && SEW.EVAL_OLD[S.g.n]) || SEW.EVAL[S.g.n]).star3;
    cur = { craft: 'sew', id: rid(), device: device(), started: new Date().toISOString(),
            version: (document.title.match(/V[\d.]+/) || [''])[0],
            // 鍛冶の記録と同じ列に入るように名前をそろえる(素材 = レシピ・地金特性 = 布・ハンマー = 針・許容誤差 = ★3 の上限)
            preset: r.name, recipeId: r.id, trait: CLOTH_JA[r.cloth], level: S.level, hammer: SEW.NEEDLES[S.needle].name + 'の針',
            star: S.star, kotsu: S.kotsu, threshold: T,
            env: (typeof navigator !== 'undefined') ? glogEnv(navigator.userAgent, navigator.maxTouchPoints) : null,
            zones: [], steps: [] };
    return cur;
  }
  function ev(type, data){
    if(!cur && type !== 'move') return;      // 打ち始める前の操作は記録しない
    const log = ensure();
    log.steps.push(Object.assign({ t: type, at: snap(), ms: glogElapsed(log) }, data || {}));
    wr(SEW_LOG_CUR, cur);
  }
  function active(){ return !!cur; }
  function finish(outcome){
    if(!cur) return;
    const s = snap() || {};
    const rec = Object.assign(cur, { outcome, finished: new Date().toISOString(),
      // 鍛冶の記録の「最後の温度」の列には、終えたターンを入れる
      final: { focus: s.focus, temp: s.turn, masses: s.rems || [] },
      reached: S.g ? S.g.base.every((b, i) => Math.abs(b - S.g.cum[i]) <= SEW.P.yellow) : false });
    cur = null; wr(SEW_LOG_CUR, null);
    const q = (rd(GLOG_QUEUE) || []).concat([rec]).slice(-GLOG_MAXQ);
    wr(GLOG_QUEUE, q);
    GameLog.flush();
  }
  return { ev, active, finish };
})();

/* ===== 推奨手の計算(Worker が使えればそちらで。ファイルを直接開いた時などは画面側で) =====
   Worker は端末の論理コア数(最大8)だけ作る。1つ目の Worker が試し打ちの手前まで計算し(SEW_AI.plan)、
   試し打ちが要る時は、本数を Worker で分けて打ち(SEW_AI.mcRuns)、画面側で同じ決まり(SEW_AI.mcPick・mcAlive)で選ぶ。
   本数が同じなら、1つで計算した時と同じ手になる。時間の上限(設定の ms)を過ぎたら、そこまでの本数で選ぶ。
   Worker が使えない・途中で失敗した時は、画面側で計算する(遅く、計算中は画面が止まる)。 */
const AI = (function(){
  let workers = null, seq = 0;
  const wait = new Map();
  const ctxCache = new Map();
  function fail(){
    if(workers) workers.forEach(w => { try{ w.terminate(); }catch(e){} });
    workers = null;
    for(const w of wait.values()) w({ error: 'worker' });
    wait.clear();
  }
  try{
    const me = document.querySelector('script[src^="sew-ui.js"]');
    const v = me ? (me.getAttribute('src').split('?v=')[1] || '') : '';
    if(location.protocol !== 'file:' && typeof Worker !== 'undefined'){
      const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
      workers = [];
      for(let k = 0; k < Math.max(1, Math.min(8, hc)); k++){
        const w = new Worker('sew-worker.js' + (v ? '?v=' + v : ''));
        w.onmessage = e => { const f = wait.get(e.data.id); if(f){ wait.delete(e.data.id); f(e.data); } };
        w.onerror = e => { if(e && e.preventDefault) e.preventDefault(); fail(); };
        workers.push(w);
      }
    }
  }catch(e){ fail(); }
  function local(g, cfg){
    const key = [g.recipe.id, cfg.level, cfg.needle, cfg.star, cfg.kotsu ? 1 : 0].join('/');
    let ctx = ctxCache.get(key);
    if(!ctx){ ctx = SEW_AI.prepare(g.recipe, cfg, SEW_AI_PARAMS); ctxCache.set(key, ctx); }
    return SEW_AI.choose(SEW.cloneGame(g), cfg, ctx);
  }
  function call(w, msg){
    return new Promise((res, rej) => {
      const id = ++seq;
      wait.set(id, d => d.error ? rej(new Error(d.error)) : res(d));
      w.postMessage(Object.assign({ id }, msg));
    });
  }
  // 試し打ち: 本数の番号 j を Worker に分け、各 Worker は受け持ちの j について候補 ks をすべて打つ
  async function runMC(base, req){
    const { cands, P, h } = req, W = workers.length, t0 = Date.now();
    const res = cands.map(() => []);
    const deal = async (ks, j0, j1) => {
      const js = []; for(let j = j0; j < j1; j++) js.push(j);
      const per = Math.ceil(js.length / W);
      const parts = await Promise.all(workers.map((w, i) => {
        const part = js.slice(i * per, (i + 1) * per);
        return part.length ? call(w, Object.assign({ type: 'runs', cands, h, ks, js: part }, base)).then(r => ({ part, out: r.out })) : null;
      }));
      for(const p of parts) if(p) ks.forEach((k, a) => p.part.forEach((j, b) => { res[k][j] = p.out[a][b]; }));
    };
    if(!P.batch){
      const all = cands.map((c, k) => k);
      let n = 0;
      while(n < P.R){
        const to = Math.min(P.R, n + W * 2);
        await deal(all, n, to); n = to;
        if(P.ms && Date.now() - t0 > P.ms) break;
      }
      return SEW_AI.mcPick(cands, res, n, P, null);
    }
    let alive = cands.map((c, k) => k).slice(1), n = 0;
    while(n < P.R && alive.length){
      const to = Math.min(P.R, n + P.batch);
      await deal([0].concat(alive), n, to); n = to;
      alive = SEW_AI.mcAlive(alive, res, n, P);
      if(P.ms && Date.now() - t0 > P.ms) break;
    }
    return SEW_AI.mcPick(cands, res, n, P, alive);
  }
  async function choose(g, cfg){
    if(!workers) return local(g, cfg);
    const base = { recipeId: g.recipe.id, cfg, prm: SEW_AI_PARAMS, g: Object.assign({}, g, { recipe: undefined }) };
    try{
      const { plan } = await call(workers[0], Object.assign({ type: 'plan' }, base));
      return plan.req ? await runMC(base, plan.req) : plan.move;
    }catch(e){
      console.warn('推奨手の並列計算に失敗したため、画面側で計算します:', e.message);
      fail();
      return local(g, cfg);
    }
  }
  function info(){ return { workers: workers ? workers.length : 0 }; }
  return { choose, info };
})();

/* ===== 対局を始める ===== */
function newGameFor(recipe){
  // 乱数は使わない(開始時の針の効果は、起きた時に画面で入れてもらう)
  const noRng = { next: () => 1, nextInt: () => 0 };
  S.kotsu = kotsuFor(recipe.id);
  const g = SEW.newGame(recipe, cfgOf(), noRng);
  S.g = g; S.recipeId = recipe.id; S.recipeName = recipe.name;
  S.rec = null; S.move = null; S.pend = []; S.obs = {}; S.undo = []; S.msg = null; S.regenIn = null;
  // 開始時の針の効果(奇跡の針の集中力)は対局ごと。前の対局で入れた印を残すと、次の対局でボタンが出なかった
  S.openingDone = false; S.midare = false;
  // 前の盤で始めた計算の結果は捨てる(計算の番号を進める)
  CALC_SEQ++; setBusy(false);
  enterTurn();
}
// ターンの始めに要る入力を決める
function enterTurn(kept){
  const g = S.g;
  const exp = SEW.expectedPower(g);
  const t = g.turn + 1;
  const trait = SEW.isTraitTurn(t) ? g.cloth : null;
  const tin = { t, power: exp ? exp.power : null, shiftCrit: exp ? exp.shiftCrit : false, sure: !!exp,
                regen: null, glow: null, needRegen: false, needGlow: false };
  // 再生布: 戻ったマスは選んでもらう(エンジンの見込みと違うマスが戻ることがあると報告があった。利用者 2026-10-20)。
  // ふだんは前のターンの手を使った直後に聞いてある(S.regenIn。下の useMove)。同じターンの入れ直し(順番の位置を直した時)は、
  // 入れてある戻りを引き継ぐ。どちらでもない時(前の版で保存した局面)だけ、ここで聞く。縫った量が0のマスは戻らないので、1マスでも縫っていれば聞く
  const pre = S.regenIn; S.regenIn = null;
  const prev = S.phase === 'turn' && S.turnIn && S.turnIn.t === t ? S.turnIn : null;
  if(trait === 'regen'){
    if(pre && pre.none) tin.needRegen = false;
    else if(pre && pre.cell !== undefined && pre.remain !== null){
      tin.needRegen = true; tin.regen = { cell: pre.cell, remain: pre.remain, sewn: !!pre.sewn };
    } else if(prev){ tin.needRegen = prev.needRegen; tin.regen = prev.regen; }
    else tin.needRegen = g.cum.some(c => c > 0);
  }
  if(trait === 'light') tin.needGlow = g.base.some((b, i) => b - g.cum[i] >= SEW.P.yellow + 1);
  if(kept){ tin.power = kept.power; tin.shiftCrit = kept.shiftCrit; tin.sure = true; tin.picked = true; }
  S.turnIn = tin; S.phase = 'turn'; S.rec = null; S.move = null; S.pend = []; S.obs = {};
  maybeStartTurn();
  // ぬいパワーが分からない(「？」・シフトの後)時は、選ぶ画面を開く(マスの値の入力と同じく、自分で開く)
  if(S.phase === 'turn' && !S.turnIn.power) openPower();
}
function turnReady(){
  const t = S.turnIn;
  return t && t.power && (!t.needRegen || t.regen) && (!t.needGlow || t.glow !== null);
}
// 入力がそろったらターンを始めて、推奨手を計算する
// 1手目は「推奨手を計算」を押してから(force)。開始時の針の効果などを先に入れられるように
function maybeStartTurn(force){
  if(S.phase !== 'turn' || !turnReady()){ renderAll(); save(); return; }
  if(S.g.turn === 0 && force !== true){ renderAll(); save(); return; }
  const t = S.turnIn;
  if(t.needGlow) t.glowForced = S.g.forced;
  startEnteredTurn();
}
function startEnteredTurn(){
  const t = S.turnIn;
  SEW.startTurn(S.g, cfgOf(), { power: t.power, shiftCrit: t.shiftCrit,
    regen: t.regen, glow: t.glow === null ? -1 : t.glow });
  if(SewLog.active()) SewLog.ev('turn', { power: t.power, regen: t.regen, glow: t.glow });
  S.phase = 'move';
  calcRec();
}
let CALC_SEQ = 0;
async function calcRec(){
  // 計算の前に保存する(最後の値を入れてすぐ閉じても、入れた値とターンの進みが残るように。開き直した時は起動の処理が計算し直す)
  S.rec = null;
  const my = ++CALC_SEQ;
  setBusy(true);
  renderAll(); save();
  try{
    const m = await AI.choose(SEW.cloneGame(S.g), cfgOf());
    if(my !== CALC_SEQ) return;
    S.rec = m;
  } catch(e){
    if(my !== CALC_SEQ) return;
    console.warn('裁縫の計算に失敗しました', e);
  }
  setBusy(false); renderAll(); save();
}
function setBusy(on){
  const b = document.getElementById('calcBtn');
  b.classList.toggle('busy', on);
  if(on){
    b.disabled = true; b._run = null;
    b.innerHTML = '<span class="btn-main">計算中…</span><span class="calcbar" aria-hidden="true"><span></span></span>';
  }
}

/* ===== 手を使った ===== */
// 再生布で、この手を使った直後(次のターンの始め)に戻りが起きるか。ゲームでは手の直後に戻り、縫ったマスの値は戻った後で見えるので、
// 戻ったマスを先に選んでもらってから値を入れてもらう(利用者 2026-10-26)。どのマスにも縫った量が無いままなら戻らない
function regenNext(g, sk){
  if(g.cloth !== 'regen' || !SEW.isTraitTurn(g.turn + 2)) return false;
  return g.cum.some(c => c > 0) || sk.kind === 'sew' || sk.kind === 'midare';
}
// 推奨手(または別の手)を使った。値の入力が要る手は、入力待ちにする
function useMove(m){
  if(!m) return;
  const g = S.g;
  if(m.finish){ withOutcome(() => resetToRecipe(), predictedOutcome()); return; }
  const sk = SEW.SKILL[m.skill];
  const cost = SEW.costOf(g, sk);
  if(cost > g.focus) return;          // 集中力の足りない手は押せない(推奨手は足りる手だけ・別の手の一覧は押せない見た目)
  pushUndo();
  S.move = { skill: m.skill, anchor: m.anchor || null, rec: !!(S.rec && S.rec.skill === m.skill && JSON.stringify(S.rec.anchor || null) === JSON.stringify(m.anchor || null)) };
  SewLog.ev('move', { sk: sk.name, anchor: m.anchor || null, rec: S.move.rec, recSk: S.rec && !S.rec.finish ? SEW.SKILL[S.rec.skill].name : (S.rec ? 'しあげる' : null), cost });
  // 記録が始まったら、切り替え・最初から の前の状態には戻さない(戻すと、別の盤に今の記録が付く)
  S.undo = S.undo.filter(u => !u.full);
  if(sk.kind === 'sew'){
    S.pend = SEW.targetsOf(g, sk, m.anchor).map(([i, mul]) => ({ i, mul, kind: 'sew', aim: sk.aim === true }));
  } else if(sk.kind === 'hogushi'){
    S.pend = [{ i: g.cellAt[m.anchor.r * 8 + m.anchor.c], kind: 'hogushi' }];
  } else if(sk.kind === 'midare'){
    S.pend = []; S.midare = true;
  } else {
    S.pend = [];
  }
  S.obs = {};
  // 戻りが起きるターンは、まず戻ったマスを選んでもらう(値の入力は、選んだ後に開く。pickRegen・noRegen)
  S.regenIn = regenNext(g, sk) ? { wait: true } : null;
  if(sk.kind === 'sew' || sk.kind === 'hogushi' || sk.kind === 'midare' || S.regenIn){
    S.phase = 'input';
    renderAll(); save();
    if(!S.regenIn && S.pend.length) openCell(S.pend[0].i);
    return;
  }
  finishMove();
}
// 手を使った直後に、戻ったマスを選んだ。そのマスの値から入れてもらう(押したマスの値をすぐ入れられるように)。
// 今の手で縫ったマスなら、ゲームに見えているのは縫って戻った後の値。縫っていないマスなら、戻った後の値。
// みだれぬいは当たったマスがまだ分からないので、当たったマスとして押されたら縫って戻った後、4マス入れて無ければ戻った後の値を聞く(addRegenPend)
function pickRegen(i){
  const r = S.regenIn;
  if(!r || !r.wait) return;
  S.regenIn = { cell: i, remain: null, sewn: S.midare ? null : S.pend.some(p => p.i === i) };
  if(!S.midare){
    if(S.regenIn.sewn) S.pend = S.pend.filter(p => p.i === i).concat(S.pend.filter(p => p.i !== i));
    else S.pend.unshift({ i, kind: 'regen' });
  }
  renderAll(); save();
  if(S.pend.length) openCell(S.pend[0].i);
}
// 手を使った直後で、戻ったマスを選んでもらっている間か
function regenWait(){ return S.phase === 'input' && !!S.regenIn && !!S.regenIn.wait; }
// 再生したマスが、今の手で縫っていないマスか(縫っていなければ、戻った後の値だけを入れる)
function regenOnly(i){
  const r = S.regenIn;
  if(!r || r.cell !== i) return false;
  return S.midare ? S.obs[i] === undefined && midareLeft() <= 0 : !r.sewn;
}
// みだれぬいで当たったマスを全部入れた時、再生したマスが当たったマスに無ければ、戻った後の値を聞く
function addRegenPend(){
  const r = S.regenIn;
  if(!r || r.cell === undefined || r.remain !== null || S.obs[r.cell] !== undefined || S.pend.some(p => p.i === r.cell)) return;
  S.pend.push({ i: r.cell, kind: 'regen' });
}
// 値がそろった(または入力が要らない手)。エンジンの局面を進めて、次のターンへ
function finishMove(){
  const g = S.g, m = S.move;
  const sk = SEW.SKILL[m.skill];
  const res = SEW.applyMove(g, { skill: m.skill, anchor: m.anchor }, cfgOf(), { remains: S.obs });
  // 使えない手(集中力が足りない・当たるマスが無い)は、画面からは選べない。起きた時は何もしないで、使う前に戻す
  if(!res.ok){ undoLast(true); return; }
  S.midare = false;
  S.msg = null;
  enterTurn();
}

/* ===== マスの残りの入力 ===== */
let NUM = null;    // { kind: 'cell'|'focus'|'regen', i, buf, neg }
function candidatesFor(i){
  const g = S.g, r = rem(i), cm = (g.shitsuke[i] ? 2 : 1) * (g.glow === i ? SEW.P.glowMul : 1);
  // 入れたマスは S.pend から外れるので、開き直した時は手と起点から倍率を求め直す(1倍で候補を作らないように)
  const p = S.pend.find(x => x.i === i) || (S.phase === 'input' && S.move && S.move.anchor && SEW.SKILL[S.move.skill]?.target
    ? SEW.targetsOf(g, SEW.SKILL[S.move.skill], S.move.anchor).map(([j, mul]) => ({ i: j, mul })).find(x => x.i === i) : null);
  const groups = [];
  const add = (label, cls, vals) => { const u = [...new Set(vals)].sort((a, b) => b - a); if(u.length) groups.push({ label, cls, vals: u }); };
  if(S.phase === 'input' && S.move){
    const sk = SEW.SKILL[S.move.skill];
    // 再生したマス: 縫っていなければ戻った後の値。縫ったマスが戻った時は、縫った量と戻った量の組み合わせで値が数十通りになるので、テンキーで入れる
    if(S.regenIn && S.regenIn.cell === i){
      if(regenOnly(i)) add('再生の後', 'n', regenValues(i));
    } else if(sk.kind === 'hogushi'){
      const v = []; for(let b = 6; b <= 9; b++) v.push(Math.min(g.base[i], r + Math.min(Math.floor(b * SEW.POWER[g.power] * cm), g.cum[i])));
      add('糸ほぐしの後', 'n', v);
    } else {
      const muls = p ? [p.mul] : (sk.kind === 'midare' ? sk.muls : [1]);
      const n = [], c = [];
      for(const mul of muls) for(let b = 12; b <= 18; b++){
        const v = SEW.rollValue(b, mul, g.power, cm);
        n.push(r - v);
        if(r > 0) c.push(r - Math.min(2 * v, r));
      }
      add('会心が出なかった', 'n', n);
      add('会心が出た', 'c', c);
    }
  }
  return groups;
}
// 光布の点灯を選び直せる間は、光れるマスを盤で押すと点灯の選び直しになる。そのマスの値は、
// 値の入力画面に盤と同じ並びで出すマスから切り替えて直す(鍛冶の点灯の番と同じ)
function renderNumMove(on){
  const el = document.getElementById('numMove'), x = on ? usedMoveParts() : null;
  el.hidden = !x;
  el.innerHTML = x ? `<b>${x.name}</b>${x.where ? `<span>${x.where}</span>` : ''}` : '';
}
function renderNumCells(i){
  const el = document.getElementById('numCells'), g = S.g;
  el.hidden = i === undefined || !g || !canRepickGlow();
  if(el.hidden){ el.innerHTML = ''; el.style.gridTemplateColumns = ''; return; }
  el.style.gridTemplateColumns = `repeat(${g.cols}, minmax(0,1fr))`;
  let h = '';
  for(let r = 1; r <= g.rows; r++) for(let c = 1; c <= g.cols; c++){
    const j = g.cellAt[r * 8 + c];
    h += j === undefined ? '<span aria-hidden="true"></span>'
      : `<button type="button" class="cand${j === i ? ' cur' : ''}" aria-pressed="${j === i}" onclick="openCell(${j})">${cellName(j)}</button>`;
  }
  el.innerHTML = h;
}
function openCell(i){
  if(!S.g) return;
  NUM = { kind: 'cell', i, buf: '', neg: false };
  const groups = candidatesFor(i);
  document.getElementById('numTitle').textContent = `${cellName(i)}(目標 ${S.g.base[i]})`;
  renderNumMove(true);
  renderNumCells(i);
  const box = document.getElementById('numCand');
  if(groups.length){
    box.innerHTML = groups.map(gr => `<div class="cand-grp"><span class="cand-h ${gr.cls}">${gr.label}</span><div class="cand-row">`
      + gr.vals.map(v => `<button class="cand${gr.cls === 'c' ? ' crit' : ''}" onclick="setCell(${i},${v},${gr.cls === 'c'})">${prog(i, v)}</button>`).join('')
      + '</div></div>').join('') + '<button class="cand-more" onclick="showNumKeys()">一覧に無い値を自分で入力する</button>';
    box.style.display = ''; document.getElementById('numKeys').style.display = 'none';
  } else {
    box.innerHTML = ''; box.style.display = 'none'; document.getElementById('numKeys').style.display = '';
  }
  updNum(); openCraftSheet('numModal');
}
function openNum(kind){
  if(!S.g || (kind === 'focus' && S.phase === 'input')) return;   // 結果の入力中の集中力は直せない(renderHeader)
  NUM = { kind, buf: '', neg: false };
  document.getElementById('numTitle').textContent = kind === 'focus' ? '残り集中力' : '';
  renderNumMove(false);
  renderNumCells();
  const box = document.getElementById('numCand');
  if(kind === 'focus' && S.level >= SEW.P.recover.lv && !S.g.recoverUsed){
    box.innerHTML = `<button class="cand-more" onclick="recoverFocus()">集中力が回復した(+${SEW.P.recover.amount})</button>`;
    box.style.display = '';
  } else { box.innerHTML = ''; box.style.display = 'none'; }
  document.getElementById('numKeys').style.display = '';
  updNum(); openCraftSheet('numModal');
}
function showNumKeys(){ document.getElementById('numKeys').style.display = ''; }
function closeNum(){ closeCraftSheet('numModal'); NUM = null; }
function nkey(k){
  if(!NUM) return;
  if(k === 'del') NUM.buf = NUM.buf.slice(0, -1);
  else if(k === 'sign') NUM.neg = !NUM.neg;
  else if(NUM.buf.length < 4) NUM.buf = (NUM.buf === '0' ? '' : NUM.buf) + k;
  updNum();
}
function updNum(){
  if(!NUM) return;
  document.getElementById('numVal').textContent = (NUM.neg ? '−' : '') + (NUM.buf || '0');
  const sg = document.getElementById('nSign'); if(sg) sg.classList.toggle('on', NUM.neg);
  // 今の値(マスは進み)を下に出し、数字を入れるまでは「決定」を押せなくする(鍛冶の入力の画面と同じ「現在」)
  const cur = !S.g ? null : NUM.kind === 'focus' ? S.g.focus : NUM.i !== undefined ? prog(NUM.i, rem(NUM.i)) : null;
  document.getElementById('numRes').textContent = cur === null ? '' : `現在 ${cur}`;
  document.getElementById('nOk').disabled = !NUM.buf;
}
function ncommit(){
  if(!NUM || !NUM.buf) return;
  const v = (NUM.neg ? -1 : 1) * (parseInt(NUM.buf || '0', 10));
  if(NUM.kind === 'focus'){ if(v >= 0){ S.g.focus = v; } closeNum(); afterEdit(); return; }
  if(NUM.kind === 'cell'){ setCell(NUM.i, fromProg(NUM.i, v), null); return; }
  if(NUM.kind === 'regen'){ setRegen(NUM.i, fromProg(NUM.i, v)); return; }
}
function recoverFocus(){
  S.g.focus += SEW.P.recover.amount; S.g.recoverUsed = true;
  SewLog.ev('recover', {});
  closeNum(); afterEdit();
}
// マスの残りを入れた。入力待ちなら記録して次へ、そうでなければ盤面の手直し
function setCell(i, v, crit){
  if(!Number.isFinite(v)) return;
  const g = S.g;
  const previous = S.obs[i] ?? (S.regenIn?.cell === i ? S.regenIn.remain : null) ?? rem(i);
  glintCell('sboard', i, previous, v);
  if(S.phase === 'input'){
    const before = S.midare ? {
      move: S.move, pend: S.pend.slice(), obs: { ...S.obs }, regenIn: S.regenIn && { ...S.regenIn }
    } : null;
    const rg = S.regenIn && S.regenIn.cell === i ? S.regenIn : null;
    if(rg && regenOnly(i)){
      // 縫っていないマスが戻った: 戻った後の値(次のターンの始めに入れる。enterTurn)
      rg.remain = v; rg.sewn = false;
      SewLog.ev('regen', { cell: i + 1, before: rem(i), val: v });
    } else {
      S.obs[i] = v;
      // 縫ったマスが戻った: 縫って戻った後の値。縫った量と戻った量には分けられないので、記録に印を付ける
      if(rg){ rg.remain = v; rg.sewn = true; }
      SewLog.ev('val', Object.assign({ cell: i + 1, before: rem(i), val: v, crit: !!crit }, rg ? { regen: true } : {}));
    }
    S.pend = S.pend.filter(p => p.i !== i);
    if(S.midare && midareLeft() <= 0) addRegenPend();
    closeNum();
    if(S.pend.length){ renderAll(); save(); openCell(S.pend[0].i); return; }
    if(S.midare){
      if(!midareComplete()){ renderAll(); save(); return; }
      pushUndo(before);  // 自動で進んだ直後は、最後の1件だけ入れ直せる
    }
    finishMove(); return;
  }
  // 手直し(ゲームとずれた時): その場で残りを書き換える
  SewLog.ev('fix', { cell: i + 1, before: rem(i), val: v });
  g.cum[i] = g.base[i] - v;
  closeNum(); afterEdit();
}
// みだれぬいで当たるマスの数(マスの数が4より少なければ全マス)と、まだ入れていないマスの数
function midareNeed(){ return Math.min(SEW.SKILL.midare.muls.length, S.g.n); }
function midareLeft(){ return midareNeed() - Object.keys(S.obs).length; }
function midareComplete(){
  const r = S.regenIn;
  return S.midare && midareLeft() === 0 && !S.pend.length && !regenWait()
    && (!r || r.none || (r.cell !== undefined && r.remain !== null));
}
// 盤面・集中力を手直しした後: 計算し直す
function afterEdit(){
  if(S.phase === 'move') calcRec(); else { renderAll(); save(); }
}

/* ===== ターンの始めの入力 ===== */
function openPower(){
  if(!S.g || S.phase === 'input') return;      // 結果の入力中は直せない(欄も押せない見た目にしてある)
  const t = S.turnIn, cur = S.phase === 'turn' ? (t && t.power) : S.g.power;
  const row = document.getElementById('powRow');
  // ターンの始めは、会心×２がシフトで出たかは局面で決まるので1つにする。手直しの時は分けて選ぶ
  const opts = [['weak', ''], ['normal', ''], ['strong', ''], ['strongest', '']].concat(S.phase === 'turn'
    ? [['critx2', '']] : [['critx2', 'シフトで出た', true], ['critx2', '「？」で出た', false]]);
  row.innerHTML = opts.map(([p, sub, sc]) => `<button class="cand${p === cur && (p !== 'critx2' || (sc === undefined || sc === (t ? t.shiftCrit : S.g.shiftCrit))) ? ' now' : ''}" onclick="setPower('${p}',${sc === undefined ? 'null' : sc})">${SEW.POWER_JA[p]}${sub ? `<small>${sub}</small>` : ''}</button>`).join('');
  document.getElementById('powTitle').textContent = S.phase === 'turn' ? `${S.g.turn + 1}ターン目のぬいパワー` : 'このターンのぬいパワー';
  openCraftSheet('powModal');
}
function closePower(){ closeCraftSheet('powModal'); }
function setPower(p, shiftCrit){
  closePower();
  const sc = p === 'critx2' ? (shiftCrit === null ? !!(S.g.forced) : shiftCrit) : false;
  if(S.phase === 'turn'){ S.turnIn.power = p; S.turnIn.shiftCrit = sc; S.turnIn.sure = true; S.turnIn.picked = true; maybeStartTurn(); return; }
  if(S.phase === 'move'){
    S.g.power = p; S.g.shiftCrit = sc; S.g.randomCrit = p === 'critx2' && !sc;
    SewLog.ev('fixPower', { power: p }); calcRec();
  }
}
function canPickGlow(i){ return rem(i) >= SEW.P.yellow + 1; }
function canRepickGlow(){
  return S.phase === 'move' && S.turnIn?.needGlow && S.turnIn.t === S.g.turn + 1;
}
function setGlow(i){
  const t = S.turnIn;
  if(!t || !t.needGlow || i === t.glow || (i !== -1 && !canPickGlow(i))) return;
  if(S.phase === 'turn'){ t.glow = i; maybeStartTurn(); }
  else if(canRepickGlow()){
    t.glow = i;
    t.power = S.g.power; t.shiftCrit = S.g.shiftCrit;
    // 光布のターン開始で消費する強さの指定を戻してから、同じ番を適用し直す。
    // 集中力やマスの手直しなど、その番に入れた値はそのまま使う。
    S.g.started = false;
    if(t.glowForced !== undefined) S.g.forced = t.glowForced;
    startEnteredTurn();
  }
}
// 戻った後の残りの候補(戻る量は 12〜16。縫った量より多くは戻らない)
function regenValues(i){ return [...new Set(SEW.P.regen.map(a => rem(i) + Math.min(a, S.g.cum[i])))].sort((a, b) => b - a); }
function openRegen(i){
  NUM = { kind: 'regen', i, buf: '', neg: false };
  const g = S.g, vals = regenValues(i);
  document.getElementById('numTitle').textContent = `${cellName(i)}(目標 ${g.base[i]})`;
  renderNumMove(true);
  renderNumCells();
  const box = document.getElementById('numCand');
  box.innerHTML = `<div class="cand-grp"><span class="cand-h n">再生の後</span><div class="cand-row">`
    + vals.map(v => `<button class="cand" onclick="setRegen(${i},${v})">${prog(i, v)}</button>`).join('') + '</div></div>'
    + '<button class="cand-more" onclick="showNumKeys()">一覧に無い値を自分で入力する</button>';
  box.style.display = ''; document.getElementById('numKeys').style.display = 'none';
  updNum(); openCraftSheet('numModal');
}
function setRegen(i, v){
  const regen = S.turnIn.regen;
  const previous = regen?.cell === i ? regen.remain ?? rem(i) : rem(i);
  glintCell('sboard', i, previous, v);
  closeNum();
  S.turnIn.regen = { cell: i, remain: v };
  maybeStartTurn();
}
function noRegen(){
  // 手を使った直後に聞いている時(useMove): 戻らなかったので、そのまま値の入力へ。入れる値が無い手なら次のターンへ
  if(regenWait()){
    S.regenIn = { none: true };
    renderAll(); save();
    if(S.pend.length) openCell(S.pend[0].i);
    else if(!S.midare) finishMove();
    return;
  }
  S.turnIn.needRegen = false; maybeStartTurn();
}

/* ===== 別の手 ===== */
let OTHER = null;
function openOther(){
  if(!S.g || S.phase !== 'move' || document.getElementById('otherBtn').disabled) return;
  OTHER = null;
  const g = S.g;
  const list = SEW.SKILLS.filter(sk => sk.lv <= S.level && (sk.kind !== 'muga' || (g.hsCharged && !g.hsUsed)));
  document.getElementById('otherTitle').textContent = '使った特技';
  document.getElementById('otherBody').innerHTML = '<div class="oth-list">'
    + list.map(sk => { const c = SEW.costOf(g, sk); return `<button onclick="pickOther('${sk.id}')"${c > g.focus ? ' disabled' : ''}>${sk.name}<small>消費 ${c}</small></button>`; }).join('')
    + `<button onclick="pickOther('finish')">しあげる<small>ここで終える</small></button></div>`;
  openCraftSheet('otherModal');
}
function closeOther(){ closeCraftSheet('otherModal'); OTHER = null; }
function pickOther(id){
  if(id === 'finish'){ closeOther(); useMove({ finish: true }); return; }
  const sk = SEW.SKILL[id];
  if(['sew', 'hogushi', 'shitsuke'].includes(sk.kind) && sk.target){
    OTHER = id;
    const g = S.g;
    document.getElementById('otherTitle').textContent = sk.name;
    let h = `<div class="oth-grid" style="grid-template-columns:repeat(${g.cols},1fr)">`;
    for(let r = 1; r <= g.rows; r++) for(let c = 1; c <= g.cols; c++){
      const i = g.cellAt[r * 8 + c];
      const none = sk.kind === 'sew' && !SEW.targetsOf(g, sk, { r, c }).length;
      h += i === undefined ? '<button class="void" disabled></button>' : `<button onclick="pickOtherCell(${r},${c})"${none ? ' disabled' : ''}>${i + 1}</button>`;
    }
    document.getElementById('otherBody').innerHTML = h + '</div>';
    return;
  }
  closeOther(); useMove({ skill: id });
}
function pickOtherCell(r, c){ const id = OTHER; closeOther(); useMove({ skill: id, anchor: { r, c } }); }

/* ===== 取り消し ===== */
function pushUndo(input){
  S.undo.push({ g: SEW.cloneGame(S.g), phase: S.phase, turnIn: S.turnIn ? { ...S.turnIn } : null, rec: S.rec, input });
  if(S.undo.length > 30) S.undo.shift();
}
function undoLast(silent){
  const u = S.undo.pop();
  if(!u) return;
  if(u.hsCharge){
    // 必殺のチャージの押し間違い。チャージだけを戻す
    if(S.g){ S.g.hsCharged = false; S.rec = null; }
    if(!silent) SewLog.ev('undo', { hs: true });
    closeNum();
    CALC_SEQ++; setBusy(false);
    if(S.g && S.phase === 'move'){ calcRec(); return; }
    renderAll(); save();
    return;
  }
  if(u.full){
    // レシピの切り替え・最初から・しあげた の前の状態(記録が始まる前だけ積む。withOutcome)
    closeNum();
    applyState(u.full);
    CALC_SEQ++; setBusy(false);
    if(S.phase === 'move' && !S.rec){ calcRec(); return; }
    renderAll(); save();
    return;
  }
  S.g = u.g; S.g.recipe = recipeOf(S.recipeId);
  S.phase = u.phase; S.turnIn = u.turnIn; S.rec = u.rec; S.move = null; S.pend = []; S.obs = {}; S.midare = false; S.regenIn = null;
  if(u.input){
    S.midare = true;
    Object.assign(S, u.input);
  }
  if(!silent) SewLog.ev('undo', u.input ? { input: true } : {});
  closeNum();
  // 計算中に戻した時は、戻す前の局面で始めた計算の結果を捨てる(戻した局面に古い推奨が付かないように)
  CALC_SEQ++; setBusy(false);
  if(S.phase === 'move' && !S.rec){ calcRec(); return; }
  renderAll(); save();
  if(u.input && S.pend.length) openCell(S.pend[0].i);
}

/* ===== 結果・リセット ===== */
let OUTCOME_NEXT = null;
function predictedOutcome(){ return S.g ? SEW.judge(S.g).star : null; }
const OUTCOMES = [[3, '大成功(★3)'], [2, '★2'], [1, '★1'], [0, '★0'], [-1, '失敗']];
function askOutcome(next, pred){
  OUTCOME_NEXT = next;
  document.getElementById('outcomeTitle').textContent = pred === undefined ? '今回の結果' : '仕上がり';
  document.getElementById('outcomeRow').innerHTML = OUTCOMES.map(([s, l]) =>
      `<button class="cand${pred === s ? ' cur' : ''}" onclick="chooseOutcome('${l}')">${l}</button>`).join('')
    + (pred === undefined ? `<button class="cand" onclick="chooseOutcome('途中でやめた')">途中でやめた</button>` : '');
  openCraftSheet('outcomeModal');
}
function closeOutcome(){ OUTCOME_NEXT = null; closeCraftSheet('outcomeModal'); }
function chooseOutcome(o){
  const next = OUTCOME_NEXT; closeOutcome();
  SewLog.finish(o);
  if(next) next();
}
function resetToRecipe(){ const r = recipeOf(S.recipeId); if(r) newGameFor(r); else { S.g = null; S.phase = 'none'; renderAll(); save(); } }
// 記録が始まる前(1手目を使う前)の切り替え・最初から・しあげた は、すぐ行い「取り消す」で前の状態に戻せる(確かめの画面は出さない)。
// 記録が始まった後は、結果を選んでから行う(利用者の指示の記録のため)。選んだ結果で記録を閉じるので、取り消しでは戻さない(鍛冶と同じ)
function withOutcome(fn, pred){
  if(SewLog.active()){ askOutcome(fn, pred); return; }
  let snap = null;
  if(S.g){ snap = stateObj(); snap.undo = snap.undo.filter(u => !u.full); }   // 控えの中の控えは持たない(1つ前まで戻せる)
  fn();
  if(snap){ S.undo.push({ full: snap }); renderAll(); save(); }
}
// 盤を始めた時のままか(最初から を押しても何も変わらない時は、ボタンを押せない見た目にする)
function boardTouched(){
  return sewBoardTouched(S, SewLog.active());
}
function confirmReset(){
  if(!S.g || !boardTouched()) return;
  withOutcome(() => resetToRecipe());
}

/* ===== レシピの選択 ===== */
let PICK = { cat: null, band: null };
// 開いた時は今のレシピの段から(鍛冶と同じ)
function openPicker(){
  const r = S.g && S.g.recipe;
  PICK = r ? { cat: r.category, band: bandOf(r) } : { cat: null, band: null };
  document.getElementById('pkSearch').value = '';
  renderPicker();
  openCraftSheet('pickModal');
  document.querySelector('#pickModal .pad').scrollTop = 0;
}
function closePicker(){ closeCraftSheet('pickModal'); }
function bandOf(r){ const b = Math.floor((r.equipLevel - 1) / 10); return [b * 10 + 1, b * 10 + 10]; }
function recipeBtn(r){
  return `<button class="pk-item${r.id === S.recipeId ? ' cur' : ''}" onclick="chooseRecipe(${r.id})">`
    + `<span class="cl ${r.cloth}">${CLOTH_SHORT[r.cloth]}</span>${r.name}<span class="lv">装備Lv${r.equipLevel}・職人Lv${r.craftLevel}</span></button>`;
}
function renderPicker(){
  const q = document.getElementById('pkSearch').value.trim();
  const crumbs = document.getElementById('pkCrumbs'), body = document.getElementById('pkBody');
  if(q){
    const hit = SEW_RECIPES.filter(r => r.name.includes(q)).sort((a, b) => b.equipLevel - a.equipLevel).slice(0, 80);
    crumbs.innerHTML = `<span class="pk-crumb now">「${q.replace(/[<>&"]/g, '')}」の検索結果 ${hit.length}件</span>`;
    body.innerHTML = `<div class="pk-list">${hit.map(recipeBtn).join('')}</div>`;
    return;
  }
  const cr = [PICK.cat ? '<button class="pk-crumb" onclick="PICK={cat:null,band:null};renderPicker()">部位</button>' : '<span class="pk-crumb now">部位</span>'];
  if(PICK.cat) cr.push('<span class="pk-sep" aria-hidden="true"></span>', PICK.band
    ? `<button class="pk-crumb" onclick="PICK.band=null;renderPicker()">${CAT_JA[PICK.cat]}</button>`
    : `<span class="pk-crumb now">${CAT_JA[PICK.cat]}</span>`);
  if(PICK.band) cr.push('<span class="pk-sep" aria-hidden="true"></span>', `<span class="pk-crumb now">装備Lv${PICK.band[0]}〜${PICK.band[1]}</span>`);
  crumbs.innerHTML = cr.join('');
  const recent = S.recent.some(id => id !== S.recipeId)
    ? `<section class="pk-recent"><h3>最近</h3><div class="pk-list">${S.recent.map(id => recipeBtn(recipeOf(id))).join('')}</div></section>` : '';
  if(!PICK.cat){
    body.innerHTML = recent + '<div class="pk-grid categories">' + CAT_ORDER.map(c => {
      const n = SEW_RECIPES.filter(r => r.category === c).length;
      return `<button class="pk-btn" onclick="PICK.cat='${c}';renderPicker()">${CAT_JA[c]}<small>${n}件</small></button>`;
    }).join('') + '</div>';
    return;
  }
  const list = SEW_RECIPES.filter(r => r.category === PICK.cat);
  if(!PICK.band){
    const bands = new Map();
    for(const r of list){ const b = bandOf(r); const k = b[0]; bands.set(k, (bands.get(k) || 0) + 1); }
    body.innerHTML = recent + '<div class="pk-grid categories">' + [...bands.keys()].sort((a, b) => b - a).map(k =>
      `<button class="pk-btn" onclick="PICK.band=[${k},${k + 9}];renderPicker()">装備Lv${k}〜${k + 9}<small>${bands.get(k)}件</small></button>`).join('') + '</div>';
    return;
  }
  const rs = list.filter(r => r.equipLevel >= PICK.band[0] && r.equipLevel <= PICK.band[1]).sort((a, b) => b.equipLevel - a.equipLevel || a.id - b.id);
  body.innerHTML = recent + `<div class="pk-list">${rs.map(recipeBtn).join('')}</div>`;
}
// レシピを選んだ。今と同じレシピなら何もしない(やり直す時は「最初から」)。
// レベル・さいほう針・★をまだ選んでいなければ、縫い始める前に選んでもらう(閉じたら何も変えない)
function chooseRecipe(id){
  closePicker();
  const r = recipeOf(id);
  if(!r || (S.g && id === S.recipeId)) return;
  const go = gear => withOutcome(() => {
    if(gear) setGear(gear);
    S.recent = [id, ...S.recent.filter(k => k !== id)].slice(0, 4);
    newGameFor(r);
  });
  if(S.gearSet) go(null); else openGear('始める', go);
}

/* ===== 設定 ===== */
// レベルとさいほう針の画面(gear.js。鍛冶と同じ部品)
function openGear(okLabel, onOk){
  GearSheet.open({ title: 'レベルとさいほう針', levelLabel: 'さいほう職人のレベル', toolLabel: 'さいほう針',
    level: S.gearSet ? S.level : null, tool: S.gearSet ? S.needle : null, star: S.gearSet ? S.star : null,
    okLabel, onOk: (level, tool, star) => onOk({ level, tool, star }) });
}
function setGear(g){ S.level = g.level; S.needle = g.tool; S.star = g.star; S.gearSet = true; }
function clearUnavailableHS(g){
  if(S.level >= SEW.SKILL.muga.lv || !(g.hsCharged || g.muga || g.hsUsed)) return false;
  g.hsCharged = g.muga = g.hsUsed = false;
  return true;
}
// 設定の欄から直す。縫い始める前なら、集中力も新しい設定で作り直す。縫い始めた後は、集中力は今の値(ゲームに合わせた値)のまま
function openGearEdit(){
  if(!S.g) return;
  openGear('決定', g => {
    const before = [S.level, S.needle, S.star].join('/');
    const fresh = !SewLog.active() && S.g.turn === 0;
    setGear(g);
    if(before === [S.level, S.needle, S.star].join('/')) return;
    if(fresh){ const r = recipeOf(S.recipeId); if(r){ newGameFor(r); return; } }
    clearUnavailableHS(S.g);
    for(const u of S.undo) if(u.g){
      clearUnavailableHS(u.g);
      u.rec = null;
    }
    if(S.phase === 'move') calcRec(); else { renderAll(); save(); }
  });
}
// このレシピのコツ(レシピごとに覚える)
function onKotsuChange(v){
  if(!S.g) return;
  const kotsu = v === '1';
  if(S.kotsu !== kotsu) for(const u of S.undo) if(u.g) u.rec = null;
  S.kotsu = kotsu; S.kotsuOf[S.recipeId] = S.kotsu; S.kotsuLast = S.kotsu;
  if(S.phase === 'move') calcRec(); else { renderAll(); save(); }
}

/* ===== 描画 ===== */
function renderAll(){ renderHeader(); renderBoard(); renderRec(); renderInput(); renderSkills(); syncPrimary(); }
// さいほう針のゲームでの名前。プラチナ・超は「の」が付かない(道具鍛冶の品名「プラチナさいほう針」「超さいほう針」と同じ)
function needleName(id){ const n = SEW.NEEDLES[id] ? SEW.NEEDLES[id].name : id; return /^(プラチナ|超)$/.test(n) ? n + 'さいほう針' : n + 'のさいほう針'; }
// 見出しの種類と布を、レシピ名の前に2段の小さな字で出す(1行に並べるとレシピ名が切れる。鍛冶と同じ作り)
function setGrp(el, lines){
  el.replaceChildren(...lines.map(t => { const s = document.createElement('span'); s.textContent = t; return s; }));
}
function renderHeader(){
  const g = S.g, r = g ? g.recipe : null;
  setGrp(document.getElementById('v-grp'), r ? [CAT_JA[r.category], CLOTH_JA[r.cloth]] : ['レシピ']);
  document.getElementById('v-name').textContent = r ? r.name : '—';
  // 結果の入力中は、ゲームでは使った手の集中力が引かれている。エンジンは値がそろってから引くので、画面は引いた後の値を出し、
  // 集中力・ぬいパワーは直せなくする(入力中に直すと、そろった時に同じ手の分をもう一度引いてしまう・ぬいパワーは変わらなかった)
  const inp = !!g && S.phase === 'input';
  const used = inp && S.move && S.move.skill ? SEW.costOf(g, SEW.SKILL[S.move.skill]) : 0;
  document.getElementById('v-focus').textContent = g ? g.focus - used : '—';
  const pw = !g ? '—' : S.phase === 'turn' ? (S.turnIn && S.turnIn.power ? SEW.POWER_JA[S.turnIn.power] : '？') : SEW.POWER_JA[g.power];
  document.getElementById('v-power').textContent = pw;
  ['st-focus', 'st-power'].forEach(id => {
    const stat = document.getElementById(id);
    stat.disabled = !g || inp;
    stat.classList.toggle('off', stat.disabled);
  });
  // 設定の見出しと「レベルとさいほう針」の欄(何の★かを書く。前は「できのよさ」だけで、何の★か分からなかった)
  // 「奇跡のさいほう針★3 / さいほう職人Lv80」(何の★か・何のレベルかを書く。鍛冶の「光のハンマー★3 / 武器鍛冶Lv80」と同じ形)
  const gear = S.gearSet ? `${needleName(S.needle)}★${S.star} / さいほう職人Lv${S.level}` : '';
  document.getElementById('v-gear').textContent = gear + (g && !S.kotsu ? ' / コツなし' : '');
  renderGearButton(gear);
  // レシピを選ぶまでは、盤に関わる欄・ボタンは押せない見た目にする(押しても何も起きないため)
  document.getElementById('s-gear').disabled = !g;
  const ko = document.getElementById('s-kotsu');
  ko.disabled = !g; ko.value = S.kotsu ? '1' : '0';
  document.getElementById('resetBtn').disabled = !g || !boardTouched();
  document.getElementById('skAcc').style.display = g ? '' : 'none';
  // チャージは1回だけ押せる。無我の境地の効果が続いている間も光らせる。
  const hsBox = document.getElementById('hsBox');
  hsBox.style.display = S.level >= SEW.SKILL.muga.lv ? '' : 'none';
  document.getElementById('v-hs').textContent = g ? 'チャージ' : '—';
  const hsOn = !!g && (g.hsCharged || g.muga);
  hsBox.disabled = !canChargeHS();
  hsBox.classList.toggle('off', hsBox.disabled && !hsOn);
  hsBox.classList.toggle('on', hsOn);
  hsBox.setAttribute('aria-label', hsLabel(!!g, hsOn, !hsBox.disabled, !!g && g.hsUsed));
  // 札は今の状態だけを出す(精神統一の固定・虹布の特性のターン)。先の予告や、入力の画面で分かることは出さない
  const bd = [];
  if(g){
    const t = g.turn + 1;
    if(g.lockRem > 0 && g.lockedPower) bd.push(`<span class="badge boost">${SEW.POWER_JA[g.lockedPower]}で固定 あと${Math.max(0, g.lockRem - (S.phase === 'turn' ? 0 : 1))}ターン</span>`);
    if(g.cloth === 'rainbow' && SEW.isTraitTurn(t)) bd.push(`<span class="badge half">${SEW.rainbowMode(t) === 'half' ? '消費半分のターン' : '会心ターン(消費1.5倍)'}</span>`);
  }
  const bx = document.getElementById('badges');
  bx.innerHTML = bd.join('');
  bx.style.display = bd.length ? '' : 'none';
}
function canChargeHS(){
  const g = S.g;
  return !!g && S.phase !== 'input' && S.level >= SEW.SKILL.muga.lv && !g.hsCharged && !g.muga && !g.hsUsed;
}
function chargeHS(){
  if(!canChargeHS()) return;
  // 取り消すと、チャージだけを戻す(後で直した集中力・ぬいパワー・マスの値は残す。盤全体の控えにすると消えてしまう)
  S.undo.push({ hsCharge: true });
  if(S.undo.length > 30) S.undo.shift();
  S.g.hsCharged = true;
  SewLog.ev('hs', { state: 'charged' });
  afterEdit();
}
function renderBoard(){
  const el = document.getElementById('sboard');
  const g = S.g;
  if(!g){ paintCraftBoard(el, ''); document.getElementById('ssum').innerHTML = ''; document.getElementById('cycle').innerHTML = ''; return; }
  el.style.gridTemplateColumns = `repeat(${g.cols}, minmax(0,1fr))`;
  // 手を使った直後に戻ったマスを選ぶ間は、使った手の印(縫うマス・「ここ」・「入力」の札)を出さない(押すのは戻ったマスなので)
  const rgWait = regenWait();
  const tg = new Set(), pend = new Set(rgWait ? [] : S.pend.map(p => p.i));
  let anchor = -1;
  const m = S.phase === 'input' ? S.move : S.rec;
  // 縫ったマスの枠は、結果を入れる間も戻ったマスを選ぶ間も残す(どこを縫ったかを覚えておかなくてよいように)。
  // 「ここ」(ゲームで選ぶ起点)は手を使う前だけ
  if(m && !m.finish && m.skill){
    const sk = SEW.SKILL[m.skill];
    if(sk.target && m.anchor){
      for(const [i] of SEW.targetsOf(g, sk, m.anchor)) tg.add(i);
      if(S.phase !== 'input') anchor = anchorCell(g, sk, m.anchor);
    }
  }
  // 盤のマスを選ぶ時(ターンの始めの光ったマス・再生したマス、手を使った直後の再生したマス)は、選べるマスだけを押せるようにする
  const pick = pickable(), repickGlow = canRepickGlow();
  const midareDoneSet = S.phase === 'input' && S.midare ? new Set(Object.keys(S.obs).map(Number)) : null;
  // みだれぬいで当たったマスを全部入れたら、ほかのマスは押せないようにする(入れたマスと、当たっていないのに戻ったマスは押して直せる)
  const midareFull = midareDoneSet && midareLeft() <= 0;
  // 再生したマス(手を使った直後に選んだマス・ターンの始めに選んだマス)と、入れてある戻った後の残り
  const rgCell = S.phase === 'input' && S.regenIn && S.regenIn.cell !== undefined ? S.regenIn.cell
               : S.phase === 'turn' && S.turnIn && S.turnIn.regen ? S.turnIn.regen.cell : -1;
  const rgRem = S.phase === 'input' ? (rgCell >= 0 && regenOnly(rgCell) ? S.regenIn.remain : null)
              : S.phase === 'turn' && rgCell >= 0 ? S.turnIn.regen.remain : null;
  let h = '';
  for(let r = 1; r <= g.rows; r++) for(let c = 1; c <= g.cols; c++){
    const i = g.cellAt[r * 8 + c];
    if(i === undefined){ h += '<div class="scell void"></div>'; continue; }
    const v = S.phase === 'input' && S.obs[i] !== undefined ? S.obs[i] : i === rgCell && rgRem !== null ? rgRem : rem(i);
    const mOff = midareFull && !midareDoneSet.has(i) && !regenOnly(i);
    // 結果の入力中(みだれぬい・戻ったマスを選ぶ間を除く)は、入力を待つマスと入れたマスだけ押せる(tapCell と同じ)
    const inOff = S.phase === 'input' && !S.midare && !rgWait && !S.pend.some(p => p.i === i) && S.obs[i] === undefined && !regenOnly(i);
    const off = (pick && !pick.has(i)) || mOff || inOff;
    const cls = ['scell', Math.abs(v) <= SEW.P.yellow ? 'yellow' : v < 0 ? 'red' : '',
                 tg.has(i) ? 'tg' : '', i === anchor ? 'anchor' : '', pend.has(i) ? 'pend' : '',
                 pick ? (pick.has(i) ? 'pick' : 'dis') : (repickGlow && i !== g.glow && canPickGlow(i) ? 'pick' : ''), midareDoneSet && midareDoneSet.has(i) ? 'done' : '',
                 mOff || inOff ? 'dis' : ''].filter(Boolean).join(' ');
    const glow = S.phase === 'turn' ? S.turnIn?.glow : g.glow;
    const tags = (glow === i ? '<span class="tag glow">光</span>' : '') + (g.shitsuke[i] ? '<span class="tag shi">しつけ</span>' : '')
               + (i === rgCell ? '<span class="tag regen">再生</span>' : '');
    h += `<button class="${cls}" data-cell-index="${i}" onclick="tapCell(${i})"${off ? ' disabled' : ''}><span class="no">${i + 1}${pend.has(i) ? '<span class="in">入力</span>' : ''}</span><span class="rem">${prog(i, v)}</span><span class="goal">/${g.base[i]}</span>`
       + `${tags ? `<span class="tags">${tags}</span>` : ''}</button>`;
  }
  paintCraftBoard(el, h);
  const j = SEW.judge(g), T = ((g.oldLimit && SEW.EVAL_OLD[g.n]) || SEW.EVAL[g.n]).star3;
  const yel = g.base.filter((b, i) => Math.abs(b - g.cum[i]) <= SEW.P.yellow).length;
  // 誤差の合計は、全マスが黄色になった時だけ出す(★3 は全マス黄色の時だけなので、それまでは出しても使わない)
  document.getElementById('ssum').innerHTML = yel < g.n ? ''
    : `誤差の合計 <b class="${j.total <= T ? 'ok' : 'ng'}">${j.total}</b><span class="ssub">★3 は ${T} 以下</span>`;
  // 何ターン目かと、ぬいパワーの順番(印が今の位置。押すと直せる)
  // 結果の入力中は位置を直せない(setCycleIdx)ので、押せない見た目にする
  const cycOff = S.phase === 'input' ? ' disabled' : '';
  document.getElementById('cycle').innerHTML = `<span class="cyc-t">${g.turn + 1}ターン目</span>`
    + g.cycle.map((p, k) => `<button class="${k === g.cycleIdx ? 'now' : ''}${p === 'unknown' ? ' q' : ''}" onclick="setCycleIdx(${k})"${cycOff}>${POW_SHORT[p]}</button>`).join('');
}
// 盤の上で「ここ」と示すマス: 特技の形が布に収まるようにずらした後の起点(ゲームで選ぶマス。たすきぬいは左下・逆たすきぬいは右下・
// 滝のぼりは下・水平ぬいと大滝のぼりは真ん中)。推奨手の起点は、同じマスに当たる手のうち左上から探して最初に見つけた位置のままで、
// たすきぬいでは縫わない左上の角を示していた(2026-10-23 の報告)。ずらした後の起点が欠けた位置なら、同じマスに当たる実在の起点を探す
function anchorCell(g, sk, a){
  const ca = SEW.clampAnchor(sk.target, SEW.PATTERNS[sk.target], a, g.rows, g.cols);
  const i = g.cellAt[ca.r * 8 + ca.c];
  const key = t => t.map(x => x[0] + ':' + x[1]).sort().join(',');
  const want = key(SEW.targetsOf(g, sk, a));
  if(i !== undefined) return i;
  for(let r = 1; r <= g.rows; r++) for(let c = 1; c <= g.cols; c++){
    const j = g.cellAt[r * 8 + c]; if(j === undefined) continue;
    if(key(SEW.targetsOf(g, sk, { r, c })) === want) return j;
  }
  return -1;
}
// 順番の位置を直す。確かめの画面は出さず、押し間違えは「取り消す」で戻す
function setCycleIdx(k){
  const g = S.g; if(!g || k === g.cycleIdx || S.phase === 'input') return;
  pushUndo();
  g.cycleIdx = k;
  SewLog.ev('fixCycle', { idx: k });
  // 技を選ぶ段階で直した時は、推奨手を計算し直す(先読みは順番の位置から先のぬいパワーを使う。sew-ai.js)。
  // ターンの始めに直した時は、ターンの入力を順番から決め直す。ただし、ゲームを見て自分で選んだぬいパワーは残す
  // (順番から補った値より、見た値の方が確か)
  if(S.phase === 'turn'){
    const t = S.turnIn, kept = t && t.picked ? { power: t.power, shiftCrit: t.shiftCrit } : null;
    enterTurn(kept);
  } else calcRec();
}
// 盤から選ぶマス(ターンの始めの光ったマス・再生したマス、手を使った直後の再生したマス)。選ぶ場面でなければ null
function pickable(){
  const g = S.g, t = S.turnIn;
  if(!g) return null;
  // 手を使った直後: 縫った量が1以上のマスと、今の手で縫うマス(みだれぬいは当たるマスがまだ分からないので全マス)
  if(regenWait()){
    const hit = new Set(S.midare ? g.base.map((b, i) => i) : S.pend.filter(p => p.kind === 'sew').map(p => p.i));
    return new Set(g.base.map((b, i) => i).filter(i => g.cum[i] > 0 || hit.has(i)));
  }
  if(S.phase !== 'turn' || !t) return null;
  if(t.needGlow) return new Set(g.base.map((b, i) => i).filter(canPickGlow));
  if(t.needRegen && !t.regen) return new Set(g.base.map((b, i) => i).filter(i => g.cum[i] > 0));
  return null;
}
function tapCell(i){
  if(!S.g) return;
  if(canRepickGlow() && i !== S.g.glow && canPickGlow(i)){ setGlow(i); return; }
  if(S.phase === 'turn' && S.turnIn){
    const pick = pickable();
    if(pick){
      if(!pick.has(i)) return;                       // 選べないマス(盤では押せない見た目にしてある)
      if(S.turnIn.needGlow) setGlow(i); else openRegen(i);
      return;
    }
  }
  if(S.phase === 'input' && S.regenIn){
    if(regenWait()){ const pick = pickable(); if(pick.has(i)) pickRegen(i); return; }
    if(regenOnly(i)){ openCell(i); return; }        // 縫っていないのに戻ったマスの値(入れた後も押して直せる)
  }
  if(S.phase === 'input' && S.midare){ if(S.obs[i] === undefined && midareLeft() <= 0) return; openCell(i); return; }
  // 結果の入力中は、入力を待つマスと入れたマス(直す時)だけ。ほかのマスは盤で押せない見た目にしてある
  // (前は押して入れられたが、縫う手では当たるマス以外の値は使われず、入れた値が消えていた)
  if(S.phase === 'input'){ if(S.pend.some(p => p.i === i) || S.obs[i] !== undefined) openCell(i); return; }
  openCell(i);       // 手直し
}
function moveText(m){
  if(!m) return '';
  if(m.finish) return 'しあげる';
  const sk = SEW.SKILL[m.skill];
  if(sk.target && m.anchor && !regenWait()){       // 戻ったマスを選ぶ間は、使った手のマスを出さない
    const a = anchorCell(S.g, sk, m.anchor);
    return `${sk.name}<span class="tgt">${a >= 0 ? cellName(a) + ' を選ぶ' : ''}</span>`;
  }
  return sk.name;
}
// 結果を入れる間に残す、使った手の名前と縫ったマス(札と値の画面)
function usedMoveParts(){
  const m = S.phase === 'input' && S.move, g = S.g;
  if(!m || m.finish || !m.skill || !g) return null;
  const sk = SEW.SKILL[m.skill];
  let cells = [];
  if(sk.target && m.anchor) cells = SEW.targetsOf(g, sk, m.anchor).map(([i]) => i);
  else if(sk.kind === 'hogushi' && m.anchor) cells = [g.cellAt[m.anchor.r * 8 + m.anchor.c]];
  cells = [...new Set(cells.filter(i => i !== undefined))].sort((a, b) => a - b);
  return { name: sk.name, where: cells.map(cellName).join('・') };
}
function usedMoveHtml(){
  const x = usedMoveParts();
  if(!x) return '';
  return `<div class="rec-main rec-done"><span class="rec-was">使った</span><div class="rec-skill">${x.name}</div>`
    + (x.where ? `<div class="rec-stats"><span>${x.where}</span></div>` : '') + '</div>';
}
function renderRec(){
  const el = document.getElementById('rec');
  const g = S.g;
  if(!g){ paintCraftRec(el, ''); return; }        // レシピを選ぶことは主ボタン(「レシピを選ぶ」)で分かる
  if(S.phase === 'turn'){ paintCraftRec(el, ''); return; }        // ターンの始めの入力は、下の欄と主ボタンで分かる
  if(S.phase === 'input'){ paintCraftRec(el, usedMoveHtml(), 'used:' + JSON.stringify(S.move)); return; }
  if(!S.rec){ paintCraftRec(el, ''); return; }
  const m = S.rec, sk = m.finish ? null : SEW.SKILL[m.skill];
  const cost = sk ? SEW.costOf(g, sk) : 0;
  // 理由は、読んで分かるもの(★3の範囲・集中力切れ・この後ずっと会心率2倍 など)だけを出す。
  // 数字の入った理由(精神統一の「固定の得 1.2」「削りが残り 85」)は推奨手の中の値で、見ても使えないので出さない
  const why = m.why && !/\d/.test(m.why) ? m.why : '';
  const stats = m.finish ? '' : `<div class="rec-stats"><span>消費 <b>${cost}</b></span></div>
      <div class="rec-after"><span>実行後</span><span>集中力 <b>${g.focus - cost}</b></span></div>`;
  const p = Number.isFinite(m.pStar3) ? `<div class="rec-p">★3 の見込み ${Math.round(m.pStar3 * 100)}%</div>` : '';
  const key = m.finish ? 'finish' : JSON.stringify([m.skill, sk.target && m.anchor ? anchorCell(g, sk, m.anchor) : null]);
  paintCraftRec(el, `<div class="rec-main"><div class="rec-skill">${moveText(m)}</div>${stats}${why ? `<div class="rec-sub">${why}</div>` : ''}${p}</div>`, key);
}
function renderInput(){
  const el = document.getElementById('inputPanel');
  const g = S.g;
  if(!g){ el.innerHTML = ''; return; }
  const parts = [];
  if(S.phase === 'turn' && S.turnIn){
    const t = S.turnIn;
    if(t.needRegen && !t.regen){
      parts.push(`<div class="inp"><div class="row"><button onclick="noRegen()">戻らなかった</button></div></div>`);
    }
    if(t.needGlow && t.glow === null){
      parts.push(`<div class="inp"><div class="row"><button onclick="setGlow(-1)">光らなかった</button></div></div>`);
    }
  }
  // 点灯を選んだ後も、その番の手を使うまでは「光らなかった」に直せる(光ったマスの押し間違い)
  if(canRepickGlow() && S.turnIn.glow !== -1){
    parts.push(`<div class="inp"><div class="row"><button onclick="setGlow(-1)">光らなかった</button></div></div>`);
  }
  if(regenWait()){
    parts.push(`<div class="inp"><div class="row"><button onclick="noRegen()">戻らなかった</button></div></div>`);
  }
  if(S.phase !== 'input' && g.turn === 0 && !SewLog.active()){
    const op = SEW.NEEDLES[S.needle].opening;
    if(op && op.type === 'focus' && !S.openingDone) parts.push(`<div class="inp"><div class="row"><button onclick="openingFocus()">開始時に集中力 +${op.amount} が出た</button></div></div>`);
  }
  if(S.level >= SEW.P.recover.lv && !g.recoverUsed && g.focus <= SEW.P.recover.below && S.phase !== 'input'){
    parts.push(`<div class="inp"><div class="row"><button onclick="recoverFocus()">集中力が回復した(+${SEW.P.recover.amount})</button></div></div>`);
  }
  if(S.msg) parts.push(`<div class="inp"><div class="d">${S.msg}</div></div>`);
  el.innerHTML = parts.join('');
}
function openingFocus(){ const op = SEW.NEEDLES[S.needle].opening; S.g.focus += op.amount; S.openingDone = true; afterEdit(); }
function renderSkills(){
  const g = S.g, el = document.getElementById('skTable');
  if(!g){ el.innerHTML = ''; return; }
  const p = S.phase === 'turn' ? (S.turnIn && S.turnIn.power) || 'normal' : g.power;
  const rows = SEW.SKILLS.filter(sk => sk.lv <= S.level && sk.kind !== 'muga').map(sk => {
    const c = SEW.costOf(g, sk);
    let v = '';
    if(sk.kind === 'sew' && sk.mul) v = `${SEW.rollValue(12, sk.mul, p, 1)}〜${SEW.rollValue(18, sk.mul, p, 1)}`;
    else if(sk.kind === 'sew' && sk.center) v = `中 ${SEW.rollValue(12, sk.center, p, 1)}〜${SEW.rollValue(18, sk.center, p, 1)}・周り ${SEW.rollValue(12, sk.around, p, 1)}〜${SEW.rollValue(18, sk.around, p, 1)}`;
    else if(sk.kind === 'hogushi') v = `戻す ${Math.floor(6 * SEW.POWER[p])}〜${Math.floor(9 * SEW.POWER[p])}`;
    else if(sk.kind === 'midare') v = '4マスに 2・1・1・0.5倍';
    return `<tr><td>${sk.name}</td><td>${c}</td><td>${v}</td></tr>`;
  });
  el.innerHTML = `<tr><th>特技</th><th>消費</th><th>値(${SEW.POWER_JA[p]})</th></tr>` + rows.join('');
}
// 画面下の主ボタン: 次にすべきことを1つだけ示す
function syncPrimary(){
  const btn = document.getElementById('calcBtn');
  const ub = document.getElementById('undoBtn'), ob = document.getElementById('otherBtn');
  ub.style.display = S.undo.length ? '' : 'none';
  ob.disabled = btn.classList.contains('busy');
  ob.style.display = S.g && S.phase === 'move' ? '' : 'none';
  if(ob.disabled) return;
  let label = '', sub = '', run = null;
  if(!S.g){ label = 'レシピを選ぶ'; run = openPicker; }
  else if(S.phase === 'turn'){
    const t = S.turnIn;
    if(!t.power){ label = 'ぬいパワーを選ぶ'; run = openPower; }
    else if(t.needRegen && !t.regen){ label = '戻ったマスを選ぶ'; }
    else if(t.needGlow && t.glow === null){ label = '光ったマスを選ぶ'; }
    else { label = '推奨手を計算'; run = () => maybeStartTurn(true); }
  } else if(S.phase === 'input'){
    if(regenWait()){ label = '戻ったマスを選ぶ'; }
    else if(S.pend.length){ label = '結果を入力'; sub = `${cellName(S.pend[0].i)}` + (S.pend.length > 1 ? `・残り${S.pend.length}マス` : ''); run = () => openCell(S.pend[0].i); }
    else if(S.midare){
      // 前の版で全件を入れた後に保存した局面は、そのまま入力を終えられる。
      if(midareComplete()){ label = '入力おわり'; run = finishMove; }
      else { label = '当たったマスを入力'; sub = `${midareNeed() - midareLeft()} / ${midareNeed()}`; }
    }
  } else if(S.phase === 'move'){
    if(S.rec){ label = S.rec.finish ? 'しあげた' : '使った'; run = () => useMove(S.rec); }
    else { label = '推奨手を計算'; run = calcRec; }
  }
  btn.disabled = !run;
  btn.classList.toggle('done-step', S.phase === 'move' && !!S.rec && !S.rec.finish);
  btn.innerHTML = `<span class="btn-main">${label}</span>` + (sub ? `<span class="btn-sub">${sub}</span>` : '');
  btn._run = run;
}
function onPrimary(){ const b = document.getElementById('calcBtn'); if(b._run) b._run(); }

/* ===== 起動 ===== */
load();
save();          // 前の版の保存は、読んだ所で今の形にして書き直す(トップページがレシピの名前を出せるように)
// 盤が読めない(レシピが無くなった)のに縫いかけの記録が残っていたら、その記録は結果「不明」で閉じる(次の対局の記録に混ぜない)
if(!S.g && SewLog.active()) SewLog.finish('不明');
document.getElementById('s-kotsu').addEventListener('change', e => onKotsuChange(e.target.value));
renderAll();
if(S.g && S.phase === 'move' && !S.rec) calcRec();
GameLog.flush();
// レシピを選ぶまでは、選ぶ画面を開いて出す(鍛冶と同じ)
if(!S.g) openPicker();

// 設定欄の一番下に、届いている版を出す(鍛冶の画面と同じ)
(function(){
  const el = document.getElementById('v-ver');
  if(!el) return;
  const me = document.querySelector('script[src^="sew-ui.js"]');
  const js = me ? ((me.getAttribute('src').split('?v=')[1]) || '—') : '—';
  const css = getComputedStyle(document.documentElement).getPropertyValue('--css-ver').trim().replace(/"/g, '') || '—';
  const title = (document.title.match(/V[\d.]+/) || [''])[0];
  el.innerHTML = title
    + (js !== css ? '<br><b>見た目のファイルが古いままです。ブラウザのキャッシュを消してください</b>' : '');
})();
// スマホでは下部の操作パネルが画面に固定されている。その分だけページ下に余白を取る(鍛冶の画面と同じ)
(function(){
  const foot = document.getElementById('footPanel');
  const mq = window.matchMedia('(max-width: 759px)');
  const sync = () => { document.body.style.paddingBottom = mq.matches ? (foot.offsetHeight + 12) + 'px' : ''; };
  if(typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(foot);
  window.addEventListener('resize', sync);
  sync();
})();
