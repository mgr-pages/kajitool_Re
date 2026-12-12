/*! 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
 *  このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
 *  AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
 *  Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
 *  or input to AI systems without the copyright holder's permission. See LICENSE.
 */
// 初めての人・打っている途中の人・前の版から来た人の流れを、ブラウザで通して確かめる(鍛冶と裁縫の両方)。
// 画面の決まり(docs/画面の決まり.md)の「流れ」を、変更のたびに機械で確かめるための試験。
//   使い方: npx http-server -p 8123 -c-1 -s . を別に動かしてから  node tools/first-run.js [URL の頭]
//   (Playwright が要る。この入れ物では NODE_PATH=$(npm root -g) を付ける)
// 確かめること(どれか1つでも違えば止まる。ブラウザの確かめ・警告の画面が1度でも出たら止まる):
//   ・品を選ぶまで盤が無い(選ぶ画面が開いている・欄は押せない見た目・最初から は押せない)
//   ・品を選ぶと、初めての職人なら「レベルと道具」の画面。3つそろうまで主ボタンは押せない。閉じたら何も変わらない
//   ・選び終えると盤が出て、2回目からは出ない。別の職人の品を初めて選ぶとレベルだけ空で出る(鍛冶)
//   ・記録が始まる前の 最初から・切り替え は取り消しで戻る。記録が始まった後は結果を選ぶ(取り消しは出ない)
//   ・仕上げた(鍛冶): 全マス到達で主ボタンが「仕上げた」。結果の選択に「途中でやめた」は無い
//   ・前の版の保存: 初回の画面を出さずに盤を戻す。レベルは保存していた品の職人だけに入る。廃止した品は手動設定で開く
//   ・トップページに「打ちかけ: 品名」「縫いかけ: 品名」
'use strict';
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8123/';

let fails = 0;
function ok(cond, msg){ console.log((cond ? '  ok   ' : '  NG   ') + msg); if(!cond) fails++; }

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const surveys = [];
  await ctx.route(/script\.google\.com/, async route => {
    const request = route.request();
    if(request.method() === 'POST'){
      const body = request.postDataJSON();
      if(body?.kind === 'survey'){
        surveys.push(body);
        await route.fulfill({ status: 200, body: 'ok' });
        return;
      }
    }
    await route.abort();
  });
  const p = await ctx.newPage();
  p.on('dialog', d => { ok(false, 'ブラウザの確かめ・警告の画面が出た: ' + d.message()); d.dismiss(); });
  p.on('pageerror', e => ok(false, '画面のエラー: ' + e.message));
  const go = async (path, store) => {
    await p.goto(BASE + 'index.html');
    await p.evaluate(s => { localStorage.clear(); for(const k in s || {}) localStorage.setItem(k, JSON.stringify(s[k])); }, store);
    await p.goto(BASE + path);
    await p.waitForTimeout(300);
  };
  const shown = sel => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.classList.contains('show'); }, sel);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);
  const has = (sel, cls) => p.evaluate(([s, c]) => { const e = document.querySelector(s); return !!e && e.classList.contains(c); }, [sel, cls]);
  const dis = sel => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.disabled; }, sel);
  const kajiIdle = () => p.waitForFunction(() => !CALC_BUSY);
  const recReady = () => p.waitForFunction(() => !CALC_BUSY && !!document.querySelector('#rec .rec-skill'));
  const vis = sel => p.evaluate(s => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }, sel);
  const gear = async (lv, tool, star) => {
    await p.fill('#gearLv', String(lv));
    await p.click(`#gearTool .cand[data-tool="${tool}"]`);
    await p.click(`#gearStar .cand[data-star="${star}"]`);
  };
  const pickKaji = async key => {
    if(!(await shown('#pickModal'))) await p.click('#s-preset');
    const name = await p.evaluate(k => PRESETS[k].name, key);
    await p.fill('#pkSearch', name);
    await p.click(`.pk-item[data-key="${key}"]`);
    await p.waitForTimeout(150);
  };

  console.log('トップ: アンケート');
  await go('index.html');
  ok(await p.locator('#survey-dot').isVisible(), '未回答の端末に点が出る');
  await p.click('#survey-link');
  await p.keyboard.press('Tab');
  ok(await p.locator('.hdr-home').evaluate(el => el === document.activeElement), 'Tab でトップへ戻るボタンを選べる');
  await Promise.all([p.waitForURL(url => !url.pathname.endsWith('/survey.html')), p.keyboard.press('Escape')]);
  ok(await p.locator('#survey-link').isVisible(), 'Esc でトップへ戻る');
  await p.click('#survey-link');
  ok(await dis('#survey-submit'), '空欄のままでは送れない');
  ok(await p.locator('#survey-name, [name="name"]').count() === 0, '名前の欄はない');
  const star = '[data-rating="overall"] [data-star="4"]';
  const val = '[data-rating="overall"] .sr-val', clr = '[data-rating="overall"] .sr-clear';
  ok(await txt(val) === '—' && !(await vis(clr)), '選ぶ前は値が「—」で、消すは出ない');
  await p.click(star);
  ok(await has(star, 'on') && await has('[data-rating="overall"] [data-star="1"]', 'on') && !(await has('[data-rating="overall"] [data-star="5"]', 'on'))
    && await txt(val) === '4 / 5' && !await dis('#survey-submit'), '4つ目の星を押すと4つまで塗られ、「4 / 5」になり、送れる');
  await p.click(star);
  ok(await txt(val) === '4 / 5', '同じ星をもう一度押しても消えない');
  await p.click(clr);
  ok(await txt(val) === '—' && !(await has(star, 'on')) && await dis('#survey-submit'), '「消す」で選択が消え、送れなくなる');
  await p.click(star);
  await p.fill('#survey-text', '試験の感想');
  const delivered = p.waitForResponse(res => /script\.google\.com/.test(res.url()) && res.status() === 200);
  await p.click('#survey-submit');
  await delivered;
  const device = await p.evaluate(() => localStorage.getItem('kajiAdvisorDeviceV1'));
  const survey = surveys[0];
  ok(survey?.kind === 'survey' && /^[0-9a-f]{16}$/.test(device) && survey.device === device
    && !('name' in survey) && survey.overall === 4 && survey.accuracy === null && survey.usability === null
    && survey.text === '試験の感想', '送り先に星・感想・端末番号が届き、名前は送らない');
  ok(await p.locator('#survey-link').isVisible() && !await p.locator('#survey-dot').isVisible(),
    '回答後はトップへ戻り、入口が残って点が消える');

  /* ===== 鍛冶: 初めての人 ===== */
  console.log('鍛冶: 初めての人');
  await go('kaji.html');
  const K = await p.evaluate(() => ({
    w: PRESET_ORDER.find(k => PRESETS[k].job === '武器' && PRESETS[k].trait === 'shuchu'),
    a: PRESET_ORDER.find(k => PRESETS[k].job === '防具'),
    t: PRESET_ORDER.find(k => PRESETS[k].job === '道具'),
    cap70: FOCUS_CAP[70] }));
  ok(await shown('#pickModal'), '品を選ぶ画面が開いている');
  ok((await txt('#calcBtn')) === '商材を選ぶ', '主ボタンは「商材を選ぶ」');
  ok(await has('#st-temp', 'off') && await has('#st-focus', 'off'), '温度・集中力の欄は押せない見た目');
  ok(await dis('#st-temp') && await dis('#st-focus'), '品を選ぶまで温度と集中力は操作できない');
  ok(await dis('#resetBtn'), '最初から は押せない');
  ok(!(await vis('#skAcc')), '技一覧は出ない');
  ok((await p.evaluate(() => document.querySelectorAll('#board .cell').length)) === 0, '盤は無い');
  await pickKaji(K.w);
  ok(await shown('#gearModal'), '品を選ぶと「レベルとハンマー」の画面');
  ok((await txt('#gearLvH')) === '武器鍛冶のレベル', 'レベルの欄は「武器鍛冶のレベル」');
  ok((await txt('#gearStarH')) === 'ハンマーの★', '★の欄は「ハンマーの★」(何の★かを書く)');
  ok(await dis('#gearOk'), '何も選ばないうちは「始める」を押せない');
  await p.click('#gearModal .pad-close');
  ok(!(await shown('#gearModal')) && (await p.evaluate(() => G.preset)) === null, '閉じたら品は選ばれない');
  await pickKaji(K.w);
  await p.fill('#gearLv', '70');
  await p.click('#gearTool .cand[data-tool="miracle"]');
  ok(await dis('#gearOk'), '★を選ぶまで「始める」を押せない');
  await p.click('#gearStar .cand[data-star="2"]');
  ok(!(await dis('#gearOk')), '3つそろうと「始める」を押せる');
  ok((await txt('#gearOk')) === '始める', '主ボタンは「始める」');
  await p.click('#gearOk');
  await p.waitForTimeout(200);
  ok((await p.evaluate(() => document.querySelectorAll('#board .cell').length)) >= 1, '盤が出る');
  ok((await txt('#v-gear')).startsWith('奇跡のハンマー★2 / 武器鍛冶Lv70'), '設定の見出しは「奇跡のハンマー★2 / 武器鍛冶Lv70」');
  ok(Number(await txt('#v-focus')) === K.cap70 + 50, '集中力は Lv70 の上限 + 奇跡のハンマー');
  ok(await dis('#resetBtn'), '始めたばかりは 最初から を押せない');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec && G.plan.length > 0), '商材を選ぶと自動で推奨手が出る');
  await p.reload(); await p.waitForTimeout(300);
  ok(!(await shown('#gearModal')) && !(await shown('#pickModal')), '開き直すと、初回の画面も選ぶ画面も出ない');
  ok((await p.evaluate(() => G.preset)) === K.w, '品が戻る');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec), '盤を読み込み直すと自動で推奨手が出る');

  console.log('鍛冶: 取り消し・記録・仕上げた');
  // 値を手で入れる(記録の前) → 最初から → 取り消しで戻る
  const firstMass = p.locator('#board button.cell:enabled').first();
  await firstMass.press('Enter');
  ok(await shown('#modal'), 'Enterでマスの入力を開く');
  await p.keyboard.press('Escape');
  ok(!(await shown('#modal')), 'Escでマスの入力を閉じる');
  await firstMass.click();
  await p.waitForTimeout(100);
  ok(await dis('#padOk'), '数字を入れるまで「決定」を押せない');
  await p.click('#padKeys button:has-text("5")');
  await p.click('#padOk');
  ok((await p.evaluate(() => G.masses.find(m => !m.off).current)) === 5, '値が入る');
  ok(!(await dis('#resetBtn')), '値を入れると 最初から を押せる');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec), 'マスを手直しすると自動で推奨手が出る');
  await p.click('#resetBtn'); await p.waitForTimeout(100);
  ok(!(await shown('#outcomeModal')), '記録の前は結果を聞かない');
  ok((await p.evaluate(() => G.masses.find(m => !m.off).current)) === 0, '最初から で盤が戻る');
  ok(await vis('#undoBtn'), '「取り消す」が出る');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec), '最初から の後も自動で推奨手が出る');
  await p.click('#undoBtn'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => G.masses.find(m => !m.off).current)) === 5, '取り消すと入れた値に戻る');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec), '盤全体の取り消しでも自動で推奨手が出る');
  // 別の職人の品を初めて選ぶ: レベルだけ空、ハンマーは選んである
  await pickKaji(K.a);
  ok(await shown('#gearModal'), '防具の品を初めて選ぶと「レベルとハンマー」の画面');
  ok((await txt('#gearLvH')) === '防具鍛冶のレベル', 'レベルの欄は「防具鍛冶のレベル」');
  ok((await p.inputValue('#gearLv')) === '', 'レベルは空');
  ok(await has('#gearTool .cand[data-tool="miracle"]', 'cur') && await has('#gearStar .cand[data-star="2"]', 'cur'), 'ハンマーと★は選んである');
  await p.fill('#gearLv', '60'); await p.click('#gearOk'); await p.waitForTimeout(150);
  ok((await p.evaluate(() => G.preset)) === K.a && (await p.evaluate(() => G.level)) === 60, '防具の品を Lv60 で始める');
  ok(await vis('#undoBtn'), '切り替えた後も「取り消す」が出る');
  await p.reload(); await p.waitForTimeout(300);
  ok(await vis('#undoBtn'), '再読み込みしても「取り消す」が出る');
  await p.click('#undoBtn'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => [G.preset, G.level, G.masses.find(m => !m.off).current].join('/'))) === `${K.w}/70/5`,
     '取り消すと、前の品・レベル・入れた値に戻る');
  // 同じ品を選んでも何も起きない
  await pickKaji(K.w);
  ok(!(await shown('#gearModal')) && !(await shown('#outcomeModal')) && (await p.evaluate(() => G.masses.find(m => !m.off).current)) === 5,
     '今と同じ品を選んでも何も変わらない');
  // 記録が始まった後の 最初から: 結果を選ぶ(途中でやめた もある)。取り消しは出ない
  await p.evaluate(() => { GameLog.ev('exec', { steps: [], cost: 0, lit: null }); renderAll(); });
  await p.click('#resetBtn'); await p.waitForTimeout(100);
  ok(await shown('#outcomeModal'), '記録が始まった後は結果を選ぶ画面');
  ok((await p.evaluate(() => [...document.querySelectorAll('#outcomeRow .cand')].map(b => b.textContent).join(','))) === '大成功,成功,失敗,途中でやめた',
     '結果は 大成功・成功・失敗・途中でやめた');
  await p.click('#outcomeRow .cand:has-text("途中でやめた")'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => (JSON.parse(localStorage.getItem('kajiAdvisorLogQueueV1')) || []).length)) === 1, '記録が1件貯まる');
  ok(!(await vis('#undoBtn')), '結果を選んだ後は「取り消す」は出ない(同じ対局を2回記録しない)');
  // 仕上げた
  await recReady();
  await p.evaluate(() => { invalidateRec(); G.masses.forEach(m => { if(!m.off) m.current = m.zoneLow; }); GameLog.ev('exec', { steps: [], cost: 0, lit: null }); renderAll(); });
  ok((await p.evaluate(() => document.querySelector('#calcBtn .btn-main').textContent)) === '仕上げた', '全マス到達で主ボタンが「仕上げた」');
  // 開き直しても、温度が残る全マス到達の盤は必殺・やり直しの手を調べてから仕上げを出す(手なしなら noMove)
  await p.evaluate(() => save()); await p.reload(); await kajiIdle();
  ok(await p.evaluate(() => G.temp > 0 && (noMove || !!G.rec)) && (await txt('#calcBtn .btn-main')) === '仕上げた',
     '全マス到達の盤を開き直しても、必殺・やり直しを調べてから「仕上げた」を出す');
  await p.click('#calcBtn'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => [...document.querySelectorAll('#outcomeRow .cand')].map(b => b.textContent).join(','))) === '大成功,成功,失敗',
     '仕上げた時の結果に「途中でやめた」は無い');
  await p.click('#outcomeRow .cand:has-text("大成功")'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => G.preset === null ? 'x' : G.masses.every(m => m.current === 0) ? 'new' : 'old')) === 'new', '仕上げると同じ品の次の盤');
  await kajiIdle();
  ok(await p.evaluate(() => !!G.rec), '結果を選ぶと次の盤の推奨手が自動で出る');
  // みだれ打ちの後: 「当たらなかった(今の値)」の候補
  await p.evaluate(() => { const i = G.masses.findIndex(m => !m.off); G.masses[i].current = 12; G.pending = [i]; G.randIn = [i]; G.obs = null; renderAll(); openPad('mass', i); });
  ok((await txt('#padCand .cand-h')) === '当たらなかった' && (await txt('#padCand .cand')) === '12', 'みだれ打ちの後は「当たらなかった 12」の候補');
  await p.evaluate(() => closePad());

  console.log('鍛冶: 別の手');
  // 仕上げた後に保存された、打ち始める前の盤を開く。
  await p.reload();
  await kajiIdle();
  const otherBefore = await p.evaluate(() => ({ temp:G.temp, focus:G.focus, hist:G.hist.length }));
  await p.click('#otherBtn');
  const vertical = p.locator('#otherBody .oth-list button').filter({ hasText: /^上下打ち\s*消費 8$/ });
  ok(await vertical.count() === 1 && (await vertical.locator('small').textContent()) === '消費 8',
     '上下打ちは消費と一緒に一覧の1か所に出る');
  await vertical.click();
  ok((await txt('#otherTitle')) === '上下打ち', '技を選ぶと、その技のマス選択に進む');
  ok(await p.evaluate(() => G.pending.length === 0 && !G.hist.length), 'マスを選ぶまで盤は進まない');
  const anchor = p.locator('#otherBody .oth-grid button[data-cell-index]').first();
  const target = Number(await anchor.getAttribute('data-cell-index'));
  await anchor.click();
  ok(!(await shown('#otherModal')) && await shown('#modal'), '起点を押すと、別の手を閉じて数値入力を開く');
  ok(await p.evaluate(({ target, before }) => {
    const hand = G.hist[G.hist.length - 1], hits = [target, target + 2];
    return G.hist.length === before.hist + 1 && hand.name === '上下打ち'
      && hand.tg.join(',') === hits.join(',') && G.pending.join(',') === hits.join(',')
      && G.temp === before.temp - 50 && G.focus === before.focus - 8
      && hits.every(i => document.querySelector(`#board .cell[data-cell-index="${i}"]`).classList.contains('need'));
  }, { target, before: otherBefore }), '上下打ちの2マス・温度・集中力が盤に反映される');
  ok((await txt('#calcBtn .btn-main')) === '結果を入力', '主ボタンが「結果を入力」になる');
  // 結果を入れ終わるまで、打った手と当てたマスを値の画面・札・盤に残す(覚えておかなくてよい)
  const hitTxt = await p.evaluate(t => `マス${t + 1}・マス${t + 3}`, target);
  ok((await txt('#padMove b')) === '上下打ち' && (await txt('#padMove span')) === hitTxt, '値の画面の見出しの下に、打った手と当てたマスが出る');
  await p.evaluate(() => closePad());
  ok((await txt('#rec .rec-was')) === '打った' && (await txt('#rec .rec-skill')) === '上下打ち' && (await txt('#rec .rec-stats')) === hitTxt,
     '値の画面を閉じても、札に「打った 上下打ち」と当てたマスが残る');
  await p.evaluate(t => { openPad('mass', t); }, target);
  await p.locator('#padCand .cand').first().click(); await p.waitForTimeout(150);
  await p.evaluate(() => closePad());
  ok(await p.evaluate(t => document.querySelector(`#board .cell[data-cell-index="${t}"] .tag`).textContent === '打った'
      && document.querySelector(`#board .cell[data-cell-index="${t + 2}"] .tag`).textContent === '入力', target),
     '1マス目を入れた後も、盤に「打った」の印が残り、残りのマスは「入力」');
  await p.reload(); await p.waitForTimeout(400);
  ok((await txt('#rec .rec-skill')) === '上下打ち', '開き直しても、打った手が札に残る');
  ok(await p.evaluate(() => {
    const h = G.hist, pd = G.pending, at = (steps, fn) => { G.hist = h.concat(steps.map(st => Object.assign({ tempAfter: 900, lit: null, ex: 999 }, st))); G.pending = [0]; const r = fn(lastExecParts()); G.hist = h; G.pending = pd; return r; };
    return at([{ name: 'たたく', tg: [1] }, { name: 'たたく', tg: [0] }], x => x.names === 'たたく → たたく' && x.where.join('|') === 'たたく マス2|たたく マス1')
      && at([{ name: '火力上げ', tg: [] }, { name: '火力上げ', tg: [] }, { name: 'たたく', tg: [0] }], x => x.names === '火力上げ ×2 → たたく' && x.where.join('|') === 'マス1')
      && at([{ name: 'みだれ打ち', tg: [0, 1, 2, 3] }], x => x.sure.size === 0 && x.where[0].endsWith('のどこかにランダムで4回'));
  }), 'まとめて反映した手は手ごとに当てたマスを出し、みだれ打ちのマスは「打った」にしない');

  /* ===== 鍛冶: 前の版の保存 ===== */
  console.log('鍛冶: 前の版の保存');
  const old = await p.evaluate(k => ({ temp: 850, focus: 150, level: 70, hammerId: 'miracle', star: 2, kotsu: false, trait: PRESETS[k].trait,
    preset: k, masses: PRESETS[k].zones.map(([lo, hi], i) => ({ current: (PRESETS[k].off || []).includes(i) ? 0 : 7,
      zoneLow: (PRESETS[k].off || []).includes(i) ? 0 : lo, zoneHigh: (PRESETS[k].off || []).includes(i) ? 0 : hi, off: (PRESETS[k].off || []).includes(i) })),
    pending: [], hist: [{ name: 'たたく', tg: [0], tempAfter: 850 }], hs: 0, hsUsed: false, showRange: true }), K.w);
  await go('kaji.html', { kajiAdvisorStateV1: old });
  ok(!(await shown('#gearModal')) && !(await shown('#pickModal')), '前の版の保存なら初回の画面を出さない');
  ok((await txt('#v-gear')) === '奇跡のハンマー★2 / 武器鍛冶Lv70 / コツなし', '前の版のレベル・ハンマー・★・コツが戻る');
  ok(Number(await txt('#v-temp')) === 850 && Number(await txt('#v-focus')) === 150, '温度・集中力が戻る');
  await pickKaji(K.t);
  ok(await shown('#gearModal') && (await p.inputValue('#gearLv')) === '', '別の職人(道具鍛冶)はレベルを聞く(前の版は職人ごとのレベルを持っていない)');
  await p.click('#gearModal .pad-close');
  await go('kaji.html', { kajiAdvisorStateV1: Object.assign({}, old, { preset: '廃止した商材' }) });
  ok((await p.evaluate(() => G.preset)) === 'custom' && (await p.evaluate(() => G.masses.filter(m => !m.off).every(m => m.current === 7))), '廃止した品は、盤のまま手動設定で開く');
  await p.goto(BASE + 'index.html'); await p.waitForTimeout(200);
  ok((await txt('#st-kaji')) === '打ちかけ: 手動設定', 'トップページに「打ちかけ: 手動設定」');

  console.log('鍛冶: 最近使った商材と率');
  await go('kaji.html', { kajiAdvisorStateV1: old });
  const recentKaji = await p.evaluate(() => PRESET_ORDER.filter(k => PRESETS[k].job === jobOf(G.preset) && k !== G.preset).slice(0, 5));
  const oldPreset = await p.evaluate(() => G.preset);
  await p.click('#s-preset');
  await p.click('#pkCrumbs [data-nav=""]');
  ok(await p.locator('.pk-recent').count() === 0, '今の商材だけなら最近を出さない');
  await p.click('#pickModal .pad-close');
  for(const k of recentKaji){
    await pickKaji(k);
    if(k === recentKaji[0]){
      await p.click('#s-preset');
      await p.click('#pkCrumbs [data-nav=""]');
      ok((await p.locator('.pk-recent .pk-item').evaluateAll(els => els.map(el => el.dataset.key))).join() === [k, oldPreset].join(),
        '前の版の保存から切り替えても、前の品に最近から戻れる');
    }
  }
  await p.reload();
  await p.click('#s-preset');
  ok(await p.locator('#pkBody > :first-child').evaluate(el => el.classList.contains('pk-recent'))
    && await p.locator('#pkCrumbs [data-nav="job"]').count() === 1, '鍛冶の今の商材の段でも最近が先頭');
  await p.fill('#pkSearch', await p.evaluate(() => itemName()));
  ok(await p.locator('.pk-recent').count() === 0, '鍛冶の検索結果には最近が出ない');
  await p.fill('#pkSearch', '');
  await p.click('#pkCrumbs [data-nav=""]');
  const recentItems = p.locator('.pk-recent .pk-item');
  const kajiKeys = () => recentItems.evaluateAll(els => els.map(el => el.dataset.key));
  ok((await kajiKeys()).join() === recentKaji.slice(1).reverse().join()
    && await recentItems.first().evaluate(el => el.classList.contains('cur') && el.querySelector('.pk-lv') && el.querySelector('.pk-rate')), '鍛冶の最近は保存され、今の品を含む新しい順の4品に率と職人Lvが出る');
  await recentItems.nth(2).click();
  await p.click('#s-preset');
  await p.click('#pkCrumbs [data-nav=""]');
  ok((await kajiKeys()).join() === [recentKaji[2], recentKaji[4], recentKaji[3], recentKaji[1]].join(),
     '最近から選んだ品が先頭に移り、重複しない');
  const rates = await p.evaluate(() => [PRESET_ORDER.find(k => typeof PRESETS[k].rate === 'number'),
    PRESET_ORDER.find(k => typeof PRESETS[k].rate !== 'number')].map(k => {
    const p = PRESETS[k];
    const observed = typeof p.rate === 'number';
    return { k, name:p.name, rate: observed ? `約${p.rate}%` : `${Math.floor(p.greedy / 5) * 5}%〜`, observed };
  }));
  for(const { k, name, rate, observed } of rates){
    await p.fill('#pkSearch', name);
    const row = p.locator(`.pk-item[data-key="${k}"]`);
    ok((await row.locator('.pk-rate').allTextContents()).join() === rate
      && !(await row.innerText()).match(/検証中|簡易/)
      && (await txt('#pkBody .pk-note')).includes(observed ? '約◯%=実戦の大成功率' : '◯%〜=先読みなしで測った値'),
      `鍛冶で ${rate} だけを出し、一覧に率の見方が出る`);
  }

  console.log('鍛冶: 戻り・点灯・手動設定・別の手の候補');
  await go('kaji.html', { kajiAdvisorStateV1: old });
  await kajiIdle();
  await p.evaluate(() => {
    doCalc = () => { window.modoriCalcCalls++; };
    G.preset = 'yumon'; resetAll();
    window.modoriCalcCalls = 0;
    G.temp = 900;
    G.masses[2].current = 100;
    G.plan = [
      { name:'たたく', tg:[0], cost:5, temp:900, tempAfter:850 },
      { name:'たたく', tg:[0], cost:5, temp:850, tempAfter:800 }
    ];
    renderAll();
  });
  await p.click('#detail .pexec');
  ok(await p.evaluate(() => G.pending.join(',') === '0,2' && G.modoriIn.includes(2)),
     '戻りを分けられない時は打っていないマスも入力待ちになる');
  await p.click('#padCand .cand');
  ok((await txt('#padCand .cand-h')) === '変わらなかった' && (await txt('#padCand .cand')) === '100',
     '戻りの可能性があるマスでは現在値を選べる');
  ok(await p.evaluate(() => window.modoriCalcCalls === 0 && G.pending.join(',') === '2'), '戻りの値が揃うまでは計算しない');
  await p.click('#padCand .cand');
  ok(await p.evaluate(() => window.modoriCalcCalls === 1 && !G.pending.length && !G.modoriIn.length),
     '戻りの入力が揃うと次の計算に進む');

  await go('kaji.html', { kajiAdvisorStateV1: old });
  await p.evaluate(() => {
    G.preset = 'kimonsho'; resetAll(); G.temp = 1200; G.focus = 30;
    invalidateRec(); autoCalc();
    G.masses[2].current = G.masses[2].zoneLow;
    GameLog.ev('exec', { steps: [], cost: 0, lit: null });
    window.litCalc = [];
    const strat = MCPool.strat, plan = MCPool.plan;
    MCPool.strat = (...args) => { window.litCalc.push(litMassIndex); return strat(...args); };
    // 最初の手順の公開を止め、計算中の選び直しを確実に通す。
    MCPool.plan = async (...args) => {
      await plan(...args);
      if(window.litCalc.length === 1) await new Promise(resolve => { window.releaseLitPlan = resolve; });
    };
    renderAll();
  });
  const mass = i => `#board button[data-cell-index="${i}"]`;
  await kajiIdle();
  await p.click(mass(0));
  await p.waitForFunction(() => !!window.releaseLitPlan);
  ok(await has(mass(0), 'lit') && await has(mass(1), 'litpick') && await dis('#calcBtn'),
     '点灯を選ぶと自動で計算を始め、計算中も別のマスを選べる');
  await p.click(mass(1));
  ok(await has(mass(1), 'lit') && await txt('#rec') === '' && await txt('#detail') === '',
     '計算中の選び直しで点灯が移り、古い手も手順も出ない');
  await p.evaluate(() => window.releaseLitPlan());
  await recReady();
  ok(await p.evaluate(() => {
    const steps = JSON.parse(localStorage.getItem(GLOG_CUR)).steps;
    const recs = steps.filter(s => s.t === 'rec');
    return window.litCalc.join() === '0,1' && recs.length === 1 && Number.isInteger(recs[0].calcMs)
      && recs[0].calcMs >= 0 && steps.every((s, i) => Number.isInteger(s.ms) && s.ms >= (steps[i - 1]?.ms ?? 0));
  }), '選び直した局面だけを推奨手・計算時間・操作時刻として記録する');
  await p.click(mass(0));
  await recReady();
  ok(await has(mass(0), 'lit') && await p.evaluate(() => window.litCalc.join() === '0,1,0'),
     '手が出た後も1回押すだけで選び直して再計算できる');
  await p.click(mass(2));
  ok(await shown('#modal') && await txt('#padTitle') === 'マス3', '到達済みのマスから値の入力を開ける');
  await p.keyboard.press('Escape');
  await p.click(mass(0));
  await p.click('#padMasses [data-pad-mass="1"]');
  ok(await txt('#padTitle') === 'マス2' && await has('#padMasses [data-pad-mass="1"]', 'cur'),
     '光ったマスから開いた値の入力で、光っていない未到達のマスに切り替えられる');
  await p.locator('#padKeys button').getByText('5', { exact:true }).click();
  await p.click('#padOk');
  await recReady();
  ok(await has(mass(0), 'lit') && await txt(mass(1) + ' .cur') === '5', '手直しした値を反映し、点灯は保つ');
  await p.click(mass(0));
  const zoneLow = await p.evaluate(() => String(G.masses[0].zoneLow));
  for(const digit of zoneLow) await p.locator('#padKeys button').getByText(digit, { exact:true }).click();
  await p.click('#padOk');
  ok((await txt('#calcBtn .btn-main')) === '光ったマスを選ぶ'
     && await dis('#board button[data-cell-index="0"]') && !(await dis('#board button[data-cell-index="1"]')),
     '点灯マスを到達済みに直すと、未到達のマスから光ったマスを選び直す');
  await p.click(mass(1));
  await recReady();
  await p.click('#calcBtn');
  ok(await p.evaluate(() => litMassIndex === null && G.hist[G.hist.length - 1]?.lit === 1), '手を反映すると今の番の点灯を消す');

  console.log('鍛冶: 必殺のチャージ');
  await go('kaji.html', { kajiAdvisorStateV1: { ...old, focus: 30 } });
  await p.evaluate(() => GameLog.ev('exec', { steps: [], cost: 0, lit: null }));
  ok((await p.getAttribute('#hsBox', 'aria-label')) === '必殺 チャージする', '押せる時は、読み上げでも「チャージする」と分かる');
  await p.click('#hsBox');
  ok((await p.getAttribute('#hsBox', 'aria-label')) === '必殺 チャージ済み', 'チャージした後は、読み上げでも「チャージ済み」と分かる');
  ok(await txt('#v-hs') === 'チャージ' && await p.evaluate(() => G.hs === 1 && !G.hsUsed)
    && await dis('#hsBox') && await has('#hsBox', 'on')
    && await p.locator('#hsModal,.hs-opt').count() === 0, '鍛冶のチャージは1押しで反映し、状態を選ぶ画面はない');
  await recReady();
  ok(await p.evaluate(() => {
    const hs = JSON.parse(localStorage.getItem(GLOG_CUR)).steps.find(s => s.t === 'hs');
    return hs.state === 1 && hs.used === false;
  }), '鍛冶の必殺の記録に従来の state と used が残る');
  await p.reload();
  await p.click('#undoBtn');
  ok(await p.evaluate(() => G.hs === 0 && !G.hsUsed) && !(await dis('#hsBox')), '鍛冶のチャージは再読み込み後も取り消せる');
  // 押し間違えたチャージを、値を入れた後に取り消しても、入れた値と前の「打った」の取り消しは残す
  await kajiIdle();
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^たたく/ }).click();
  await p.locator('#otherBody .oth-grid button[data-cell-index]').first().click();
  await p.waitForFunction(() => G.pending.length === 1 && document.getElementById('modal').classList.contains('show'));
  const hitMass = await p.evaluate(() => G.pending[0]);
  const beforeHit = await p.evaluate(() => G.undoSnap.masses[G.pending[0]].current);
  await p.evaluate(() => closePad());
  await p.click('#hsBox');
  await p.click('#calcBtn');
  await p.click('#padCand .cand');
  await recReady();
  const entered = await p.evaluate(i => G.masses[i].current, hitMass);
  await p.click('#undoBtn');
  ok(await p.evaluate(([i, v]) => G.hs === 0 && !G.hsUsed && G.masses[i].current === v && G.pending.length === 0, [hitMass, entered])
    && await vis('#undoBtn'), 'チャージだけを取り消し、入れた値と前の手の取り消しは残す');
  await recReady();
  await p.click('#undoBtn');
  ok(await p.evaluate(([i, v]) => G.masses[i].current === v && G.pending.length === 0, [hitMass, beforeHit]), '続けて取り消すと前の手を戻す');
  // 手A → チャージ → 手B の後: B を取り消しても、続けてチャージを取り消せる。手の取り消しは今までどおり1つ前まで(A には戻らない)
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^たたく/ }).click();
  await p.locator('#otherBody .oth-grid button[data-cell-index]').first().click();
  await p.waitForFunction(() => G.pending.length === 1 && document.getElementById('modal').classList.contains('show'));
  await p.click('#padCand .cand');
  await recReady();
  await p.click('#hsBox');
  await recReady();
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^たたく/ }).click();
  await p.locator('#otherBody .oth-grid button[data-cell-index]').first().click();
  await p.waitForFunction(() => G.pending.length === 1);
  await p.evaluate(() => closePad());
  await p.click('#undoBtn');
  ok(await p.evaluate(() => G.hs === 1 && G.pending.length === 0) && await vis('#undoBtn'), '手を取り消した後もチャージの取り消しが残る');
  await p.click('#undoBtn');
  ok(await p.evaluate(() => G.hs === 0 && !G.hsUsed && !G.undoSnap) && !(await dis('#hsBox')) && !(await vis('#undoBtn')),
     '続けてチャージも取り消せる(その前の手 A までは戻らない)');
  // 記録の前に商材を切り替え → チャージ → 手を反映(記録が始まる) → 取り消しを重ねても、切り替える前の商材には戻らない
  await go('kaji.html', { kajiAdvisorStateV1: { ...old, focus: 30 } });
  const switched = await p.evaluate(() => {
    const k = PRESET_ORDER.find(x => x !== G.preset && PRESETS[x].job === PRESETS[G.preset].job);
    pickItem(k); return k;
  });
  ok(await p.evaluate(() => !!G.undoSnap && !!G.undoSnap.full), '記録の前の切り替えは取り消せる');
  await p.click('#hsBox');
  await recReady();
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^たたく/ }).click();
  await p.locator('#otherBody .oth-grid button[data-cell-index]').first().click();
  await p.waitForFunction(() => G.pending.length === 1);
  await p.evaluate(() => closePad());
  await p.click('#undoBtn');
  await p.click('#undoBtn');
  ok(await p.evaluate(k => G.preset === k && G.hs === 0 && !G.undoSnap, switched) && !(await vis('#undoBtn')),
     '手を反映した後は、取り消しを重ねても切り替える前の商材に戻らない');
  await p.click('#hsBox');
  await recReady();
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^ヘパイトスの炎/ }).click();
  await recReady();
  ok(await p.evaluate(() => G.hs === 2 && G.hsUsed) && await dis('#hsBox'), '必殺を使った後もチャージは押せない');
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^たたく/ }).click();
  await p.locator('#otherBody .oth-grid button[data-cell-index]').first().click();
  ok(await p.evaluate(() => G.hs === 0 && G.hsUsed) && await dis('#hsBox'), '必殺の効果が終わってもチャージは押せない');
  ok((await p.getAttribute('#hsBox', 'aria-label')) === '必殺 使用済み', '使った後は、読み上げでも「使用済み」と分かる');
  await go('kaji.html', { kajiAdvisorStateV1: { ...old, level: 1 } });
  ok(!(await vis('#hsBox')), '鍛冶は必殺を覚える前のレベルではボタンを出さない');

  await go('kaji.html', { kajiAdvisorStateV1: Object.assign({}, old, { preset:'custom' }) });
  await p.click('#setAcc summary');
  for(const bound of ['lo', 'hi']){
    const field = p.locator(`#z-${bound}-0`);
    const initial = await field.inputValue();
    await field.fill(String(Number(initial) + 0.5));
    ok(await field.getAttribute('aria-invalid') === 'true' && await dis('#zoneApply'), 'ゾーンの小数は確定できない');
    await field.fill(initial);
  }
  ok(!(await dis('#zoneApply')), '上下限を整数に戻すと手動設定を確定できる');

  await go('kaji.html', { kajiAdvisorStateV1: old });
  await p.evaluate(() => {
    G.preset = 'orb'; resetAll();
    G.temp = 250; G.focus = 6;
    G.masses[0].current = G.masses[0].zoneLow;
    invalidateRec(); renderAll(); autoCalc();
  });
  await kajiIdle();
  await p.click('#otherBtn');
  const skills = p.locator('#otherBody .oth-list button');
  ok(await skills.filter({ hasText:/^みだれ打ち/ }).isDisabled(), '探索で省くみだれ打ちも表示し、集中力不足なら押せない');
  ok(await skills.filter({ hasText:/^冷やし込み/ }).count() === 0, '今の温度で使えない技は出ない');
  await skills.filter({ hasText:/^たたく/ }).click();
  ok(!(await dis('#otherBody .oth-grid button[data-cell-index="0"]')), '到達済みのマスも手動では対象にできる');

  console.log('鍛冶: 手なしと候補の訂正');
  await go('kaji.html', { kajiAdvisorStateV1: { ...old, focus: 0 } });
  await kajiIdle();
  ok(await txt('#calcBtn') === '仕上げた' && await p.evaluate(() => noMove && !boardFinished()),
    '温度も未到達のマスもあり、手が無ければ仕上げられる');
  await p.click('#calcBtn');
  ok(await shown('#outcomeModal'), '手なしでも結果を選べる');
  await p.click('#outcomeModal [data-sheet-close]');
  await p.click('#st-focus');
  for(const digit of '40') await p.locator('#padKeys button').getByText(digit, { exact:true }).click();
  await p.click('#padOk');
  await kajiIdle();
  ok(await p.evaluate(() => !noMove && !!G.rec), '集中力を直すと手なしが解除され、自動で推奨手が出る');
  await p.click('#st-temp');
  await p.locator('#tempWheel button').filter({ hasText: /^900$/ }).click();
  await kajiIdle();
  ok(await p.evaluate(() => G.temp === 900 && !!G.rec), '温度を直すと自動で推奨手が出る');
  await p.click('#otherBtn');
  await p.locator('#otherBody .oth-list button').filter({ hasText: /^仕上げた/ }).click();
  ok(await shown('#outcomeModal'), '別の手の「仕上げた」からも結果を選べる');
  await p.click('#outcomeModal [data-sheet-close]');

  const obsSetup = await p.evaluate(() => {
    const d = stateObj();
    const i = d.masses.findIndex(m => !m.off);
    const m = d.masses[i];
    d.pending = [i]; d.obs = d.masses.map(() => null);
    d.obs[i] = { before: 0, rolls: [m.zoneHigh], cr: .1, name: 'たたく', temp: 900 };
    return { d, i, lo: m.zoneLow };
  });
  const setObservation = async v => {
    await p.click(mass(obsSetup.i));
    await p.locator('#padCand .cand.crit').getByText(String(v), { exact:true }).click();
    await kajiIdle();
  };
  const posts = () => p.evaluate(() => JSON.stringify(G.posts));
  const obsStore = { kajiAdvisorStateV1: obsSetup.d };
  await go('kaji.html', obsStore);
  await setObservation(obsSetup.lo + 1);
  const wanted = await posts();
  await go('kaji.html', obsStore);
  await setObservation(obsSetup.lo);
  ok(await posts() !== wanted, '誤った会心の候補で見込みが変わる');
  await p.reload();
  await setObservation(obsSetup.lo + 1);
  ok(await posts() === wanted, '保存後に同じマスで候補を選び直すと、正しい候補だけを入れた見込みと一致する');
  await p.evaluate(() => {
    applySteps([{ name:'たたく', tg:[G.masses.findIndex(m => !m.off)], cost:5, temp:G.temp, tempAfter:G.temp - 50 }]);
    closePad();
  });
  await p.reload();
  await p.click('#undoBtn');
  await kajiIdle();
  ok(await posts() === wanted && await p.evaluate(() => !!G.rec), '手の取り消しで見込みも戻り、自動で推奨手が出る');
  await p.click(mass(obsSetup.i));
  await p.click('#padCand .cand-more');
  await p.locator('#padKeys button').getByText('5', { exact:true }).click();
  await p.click('#padOk');
  await kajiIdle();
  ok(await p.evaluate(i => G.posts[i].every(v => v === G.posts[i][0]), obsSetup.i),
    '取り消しで候補の控えも戻り、テンキーで直すと観測前の見込みに戻る');

  /* ===== 裁縫: 初めての人 ===== */
  console.log('裁縫: 初めての人');
  await go('sew.html');
  ok(await shown('#pickModal'), 'レシピを選ぶ画面が開いている');
  ok((await p.evaluate(() => document.querySelector('#calcBtn .btn-main').textContent)) === 'レシピを選ぶ', '主ボタンは「レシピを選ぶ」');
  ok(await dis('#resetBtn'), '最初から は押せない');
  const R = await p.evaluate(() => SEW_RECIPES.find(r => r.cloth === 'normal').name);
  await p.fill('#pkSearch', R);
  await p.click('.pk-item >> nth=0'); await p.waitForTimeout(150);
  ok(await shown('#gearModal'), 'レシピを選ぶと「レベルとさいほう針」の画面');
  ok((await txt('#gearLvH')) === 'さいほう職人のレベル' && (await txt('#gearStarH')) === 'さいほう針の★', '欄は「さいほう職人のレベル」「さいほう針の★」');
  await gear(70, 'miracle', 2);
  await p.click('#gearOk'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => !!S.g)), '盤が出る');
  ok((await txt('#v-gear')) === '奇跡のさいほう針★2 / さいほう職人Lv70', '設定の見出しは「奇跡のさいほう針★2 / さいほう職人Lv70」');
  const rid = await p.evaluate(() => S.recipeId);
  await p.click('#s-recipe'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => PICK.cat !== null && PICK.band !== null)), '選ぶ画面は今のレシピの段から開く');
  await p.click(`.pk-item.cur`); await p.waitForTimeout(100);
  ok(!(await shown('#gearModal')) && (await p.evaluate(() => S.recipeId)) === rid, '今と同じレシピを選んでも何も変わらない');
  await p.reload(); await p.waitForTimeout(300);
  ok(!(await shown('#gearModal')) && !(await shown('#pickModal')), '開き直すと、初回の画面も選ぶ画面も出ない');

  console.log('裁縫: 最近使ったレシピ');
  const rootSew = '#pkCrumbs button.pk-crumb:first-child';
  await p.click('#s-recipe');
  await p.click(rootSew);
  ok(await p.locator('.pk-recent').count() === 0, '今のレシピだけなら最近を出さない');
  const recentSew = await p.evaluate(() => SEW_RECIPES.filter(r => r.id !== S.recipeId).slice(0, 4).map(({ id, name }) => ({ id, name })));
  for(const { id, name } of recentSew){
    if(!(await shown('#pickModal'))) await p.click('#s-recipe');
    await p.fill('#pkSearch', name);
    await p.click(`.pk-item[onclick="chooseRecipe(${id})"]`);
  }
  await p.reload();
  await p.click('#s-recipe');
  ok(await p.locator('#pkBody > :first-child').evaluate(el => el.classList.contains('pk-recent'))
    && await p.locator('#pkCrumbs .now').getByText(/装備Lv/).count() === 1, '裁縫の今のレシピの段でも最近が先頭');
  await p.fill('#pkSearch', recentSew[0].name);
  ok(await p.locator('.pk-recent').count() === 0, '裁縫の検索結果には最近が出ない');
  await p.fill('#pkSearch', '');
  await p.click(rootSew);
  const sewItems = p.locator('.pk-recent .pk-item');
  const sewIds = () => sewItems.evaluateAll(els => els.map(el => Number(el.getAttribute('onclick').match(/\d+/)[0])));
  ok((await sewIds()).join() === recentSew.map(r => r.id).reverse().join() && await has('.pk-recent .pk-item', 'cur'),
     '裁縫の最近は再読み込みしても新しい順の4品が残り、今の品に枠が付く');
  await sewItems.last().click();
  await p.click('#s-recipe');
  await p.click(rootSew);
  ok((await sewIds()).join() === [0, 3, 2, 1].map(i => recentSew[i].id).join(), '裁縫も最近から選ぶと先頭に移り、重複しない');
  const sewOld = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem(SKEY)); delete d.recent; localStorage.setItem(SKEY, JSON.stringify(d)); return d.recipeId; });
  await p.reload();
  const sewNext = recentSew[1];
  await p.click('#s-recipe');
  await p.fill('#pkSearch', sewNext.name);
  await p.click(`.pk-item[onclick="chooseRecipe(${sewNext.id})"]`);
  await p.click('#s-recipe');
  await p.click(rootSew);
  ok((await sewIds()).join() === [sewNext.id, sewOld].join(), '裁縫も前の版の保存から切り替えると、前のレシピに最近から戻れる');

  /* ===== 裁縫: 前の版の保存 ===== */
  console.log('裁縫: 前の版の保存');
  await go('sew.html', { sewAdvisorStateV1: { recipeId: rid, level: 75, needle: 'silver', star: 1, kotsu: false, g: null, phase: 'none', undo: [] } });
  ok(!(await shown('#gearModal')), '前の版の保存なら初回の画面を出さない');
  const R2 = await p.evaluate(id => SEW_RECIPES.find(r => r.id !== id).name, rid);
  await p.fill('#pkSearch', R2);
  await p.click('.pk-item >> nth=0'); await p.waitForTimeout(150);
  ok(!(await shown('#gearModal')) && (await txt('#v-gear')) === '銀のさいほう針★1 / さいほう職人Lv75 / コツなし', '前の版のレベル・針・★・コツで始まる');

  console.log('トップ: 集中力だけ・必殺だけの変更');
  await p.click('#hsBox');
  ok(await txt('#v-hs') === 'チャージ' && await p.evaluate(() => S.g.hsCharged && !S.g.muga && !S.g.hsUsed)
    && await dis('#hsBox') && await has('#hsBox', 'on') && await p.locator('#hsModal,.hs-opt').count() === 0,
    '裁縫のチャージは1押しで反映し、状態を選ぶ画面はない');
  await p.reload();
  await p.click('#undoBtn');
  ok(await p.evaluate(() => !S.g.hsCharged && !S.g.muga && !S.g.hsUsed) && !(await dis('#hsBox')), '裁縫のチャージも再読み込み後に取り消せる');
  // チャージの後に直した値は、チャージを取り消しても残す
  await p.click('#hsBox');
  const fixedFocus = await p.evaluate(() => { S.g.focus -= 7; afterEdit(); return S.g.focus; });
  await p.click('#undoBtn');
  ok(await p.evaluate(f => !S.g.hsCharged && S.g.focus === f, fixedFocus) && !(await dis('#hsBox')), '裁縫はチャージだけを取り消し、後で直した値は残す');
  await p.click('#hsBox');
  ok(!(await dis('#resetBtn')) && await p.evaluate(() => JSON.parse(localStorage.getItem(SKEY)).touched === true),
     '裁縫は必殺だけを入れても再開状態を保存する');
  await p.goto(BASE + 'index.html');
  ok((await txt('#st-sew')) === `縫いかけ: ${R2}`, 'トップに必殺だけを入れた裁縫の品が出る');
  await p.goto(BASE + 'sew.html');
  await p.click('#calcBtn');
  await p.waitForFunction(() => S.phase === 'move' && !!S.rec);
  await p.click('#otherBtn');
  await p.locator('#otherBody button').filter({ hasText: /^無我の境地/ }).click();
  ok(await p.evaluate(() => S.g.muga && S.g.hsUsed && !S.g.hsCharged) && await dis('#hsBox'),
     '無我の境地を使った後もチャージは押せない');
  await p.click('#undoBtn');
  ok(await p.evaluate(() => {
    const steps = JSON.parse(localStorage.getItem(SEW_LOG_CUR)).steps;
    return steps[0].t === 'move' && steps[steps.length - 1].t === 'undo'
      && steps.every((s, i) => Number.isInteger(s.ms) && s.ms >= (steps[i - 1]?.ms ?? 0));
  }), '裁縫の実行と取り消しにも打ち始めからの時刻が入る');

  console.log('裁縫: 計算の失敗・光布・みだれぬい');
  await p.evaluate(() => {
    const choose = AI.choose;
    AI.choose = async () => { AI.choose = choose; throw new Error('試験用の失敗'); };
    calcRec();
  });
  await p.waitForFunction(() => !document.getElementById('calcBtn').disabled);
  ok(await txt('#calcBtn') === '推奨手を計算' && !await has('#calcBtn', 'busy') && !await txt('#rec'),
    '裁縫の計算に失敗すると、推奨が消えて主ボタンからやり直せる');
  await p.click('#calcBtn');
  await p.waitForFunction(() => !!S.rec);
  ok(await txt('#calcBtn') !== '推奨手を計算', '失敗の後も押し直すと推奨手が出る');

  const sow = i => `#sboard button[data-cell-index="${i}"]`;
  await p.evaluate(() => {
    newGameFor(SEW_RECIPES.find(r => r.cloth === 'light' && r.cells.length >= 2));
    S.g.turn = SEW.P.traitFirst - 1;
    S.g.forced = 'critx2'; S.g.lockRem = 0;
    enterTurn();
    window.glowCalls = [];
    const choose = AI.choose;
    AI.choose = (g, cfg) => {
      window.glowCalls.push(g.glow);
      if(window.glowCalls.length === 1) return new Promise((_, reject) => { window.rejectOldGlow = reject; });
      if(window.glowCalls.length === 2) return new Promise(resolve => { window.finishGlow = () => resolve(choose(g, cfg)); });
      return choose(g, cfg);
    };
  });
  await p.click(sow(0));
  await p.click(sow(1));
  await p.evaluate(() => window.rejectOldGlow(new Error('試験用の古い失敗')));
  ok(await has('#calcBtn', 'busy') && await p.evaluate(() => glowCalls.join() === '0,1'
    && S.g.glow === 1 && S.g.turn === SEW.P.traitFirst - 1 && S.g.power === 'critx2' && S.g.shiftCrit && !S.g.forced),
    '光布は計算中も選び直せ、古い失敗を無視し、ターン開始の効果は一度分');
  await p.evaluate(() => window.finishGlow());
  await p.waitForFunction(() => !!S.rec);
  await p.reload();
  await p.click(sow(0));
  await p.waitForFunction(() => !!S.rec);
  ok(await p.evaluate(() => S.g.glow === 0 && S.g.turn === SEW.P.traitFirst - 1 && S.g.shiftCrit),
    '光布は保存した推奨手が出た後も1回で選び直せる');
  // 光ったマスを押すと値の画面。盤と同じ並びのマスから、光れるマスの値も点灯を変えずに直せる
  await p.click(sow(0));
  ok(await vis('#numCells') && await p.evaluate(() => document.querySelectorAll('#numCells button').length === S.g.base.length),
     '光布の番は、値の画面に盤と同じ並びでマスが出る');
  await p.locator('#numCells button').nth(1).click();
  ok((await txt('#numTitle')).startsWith('マス2') && await p.evaluate(() => S.g.glow === 0 && NUM && NUM.i === 1),
     '値の画面でマスを切り替えると、点灯は変えずにそのマスの値を直せる');
  await p.evaluate(() => closeNum());
  // 光ったマスの押し間違いは、手を使うまで「光らなかった」にも直せる
  const noGlow = p.locator('#inputPanel button').filter({ hasText: /^光らなかった$/ });
  ok(await noGlow.count() === 1, '点灯を選んだ後も、手を使うまでは「光らなかった」が出る');
  await noGlow.click();
  await p.waitForFunction(() => !!S.rec);
  ok(await p.evaluate(() => S.g.glow === -1 && S.turnIn.glow === -1), '「光らなかった」に直すと、点灯なしで計算し直す');

  // 縫う手を使った後は、札に「使った」と手・縫ったマスを残し、「ここ」は出さない。入れたマスを開き直しても手の倍率で候補を出す
  await p.evaluate(() => {
    S.level = 80;
    newGameFor(SEW_RECIPES.find(r => r.cloth === 'normal' && r.cells.length >= 6));
    S.turnIn.power = 'normal'; S.turnIn.shiftCrit = false;
    maybeStartTurn(true);
  });
  await p.waitForFunction(() => S.phase === 'move' && !!S.rec);
  const multiSk = await p.evaluate(() => Object.keys(SEW.SKILL).find(k => SEW.SKILL[k].kind === 'sew' && SEW.SKILL[k].target
    && SEW.targetsOf(S.g, SEW.SKILL[k], { r: 1, c: 1 }).length >= 2 && SEW.targetsOf(S.g, SEW.SKILL[k], { r: 1, c: 1 }).some(([, m]) => m !== 1)));
  ok(!!multiSk, '倍率が1でないマスを含む、2マス以上を縫う手がある');
  await p.evaluate(k => { useMove({ skill: k, anchor: { r: 1, c: 1 } }); }, multiSk);
  await p.waitForFunction(() => S.phase === 'input');
  const used = await p.evaluate(k => ({ name: SEW.SKILL[k].name, where: [...new Set(SEW.targetsOf(S.g, SEW.SKILL[k], { r: 1, c: 1 }).map(([i]) => i))].sort((a, b) => a - b).map(i => 'マス' + (i + 1)).join('・') }), multiSk);
  ok((await txt('#numMove b')) === used.name && (await txt('#numMove span')) === used.where, '裁縫の値の画面にも、使った手と縫ったマスが出る');
  await p.evaluate(() => closeNum());
  ok((await txt('#rec .rec-was')) === '使った' && (await txt('#rec .rec-skill')) === used.name && (await txt('#rec .rec-stats')) === used.where
     && await p.evaluate(() => !document.querySelector('#sboard .scell.anchor')), '値の画面を閉じても札に「使った」と縫ったマスが残り、「ここ」は出ない');
  const firstCell = await p.evaluate(() => S.pend.find(x => x.mul !== 1)?.i ?? S.pend[0].i);
  const candsOf = i => p.evaluate(i => candidatesFor(i).map(g => g.vals.join(',')).join('|'), i);
  const candBefore = await candsOf(firstCell);
  await p.evaluate(i => { openCell(i); }, firstCell);
  await p.locator('#numCand .cand').first().click();
  if(await p.evaluate(() => S.phase === 'input')){
    ok(await candsOf(firstCell) === candBefore, '入れたマスを開き直しても、手の倍率で同じ候補が出る');
  }
  await p.evaluate(() => { closeNum(); });

  const startMidare = async regen => {
    await p.evaluate(regen => {
      S.level = 80;
      newGameFor(SEW_RECIPES.find(r => r.cloth === (regen ? 'regen' : 'normal') && r.cells.length >= 5));
      if(regen){ S.g.turn = SEW.P.traitFirst - 2; S.g.cum[4] = 25; }
      S.turnIn.power = 'normal'; S.turnIn.shiftCrit = false;
      maybeStartTurn(true);
    }, regen);
    await p.waitForFunction(() => S.phase === 'move' && !!S.rec);
    await p.click('#otherBtn');
    await p.locator('#otherBody button').filter({ hasText: /^みだれぬい/ }).click();
    if(regen) await p.click(sow(4));
  };
  const sewCandidate = () => p.locator('#numCand .cand').first().click();
  await startMidare(false);
  const midareTurn = await p.evaluate(() => S.g.turn);
  for(let i = 0; i < 4; i++){ await p.click(sow(i)); await sewCandidate(); }
  ok(await p.evaluate(t => S.g.turn === t + 1 && S.phase !== 'input', midareTurn),
    'みだれぬいは当たったマスがそろうと自動で次のターンへ進む');
  if(await shown('#powModal')) await p.keyboard.press('Escape');
  await p.click('#undoBtn');
  ok(await p.evaluate(t => S.g.turn === t && S.phase === 'input' && midareLeft() === 1, midareTurn),
    '取り消すと、みだれぬいの最後の値を入れる前に戻る');
  await p.click(sow(3)); await sewCandidate();
  ok(await p.evaluate(t => S.g.turn === t + 1, midareTurn), '入れ直した後も自動で次のターンに進む');

  await startMidare(true);
  for(let i = 0; i < 4; i++){ await p.click(sow(i)); await sewCandidate(); }
  ok(await p.evaluate(() => S.phase === 'input' && midareLeft() === 0 && S.pend[0]?.kind === 'regen')
    && await shown('#numModal'), '当たっていないマスが再生した時は、まだ進まず再生の値を聞く');
  await sewCandidate();
  ok(await p.evaluate(() => S.g.turn === SEW.P.traitFirst - 1 && S.phase !== 'input'),
    '再生の値がそろうと自動で次のターンに進む');
  if(await shown('#powModal')) await p.keyboard.press('Escape');
  await p.click('#undoBtn');
  ok(await p.evaluate(() => S.phase === 'input' && midareLeft() === 0 && S.pend[0]?.kind === 'regen')
    && await shown('#numModal'), '再生が最後の1件なら、その値だけ入れる前に戻る');

  await go('kaji.html', { kajiAdvisorStateV1: {
    ...old, temp:1000, focus:K.cap70 + 50, hist:[], masses:old.masses.map(m => ({ ...m, current:0 }))
  } });
  await p.click('#st-focus');
  const remaining = String(K.cap70 + 49);
  for(const digit of remaining) await p.locator('#padKeys button').getByText(digit, { exact:true }).click();
  await p.click('#padOk');
  const kajiName = await txt('#v-name');
  ok(!(await dis('#resetBtn')) && await p.evaluate(() => JSON.parse(localStorage.getItem(SKEY)).touched === true),
     '鍛冶は集中力だけを変更しても再開状態を保存する');
  await p.goto(BASE + 'index.html');
  ok((await txt('#st-kaji')) === `打ちかけ: ${kajiName}`, 'トップに集中力だけを変更した鍛冶の品が出る');

  await b.close();
  console.log(fails ? `\n${fails} 件 NG` : '\nすべて ok');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
