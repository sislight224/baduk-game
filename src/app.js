/* Baduk Buddies — UI controller. */
(() => {
  'use strict';

  const { Game, BLACK, WHITE, EMPTY, PASS, scoreArea, starPoints } = Baduk;
  const { LEVELS, BANDS } = BadukLevels;
  const COLS = 'ABCDEFGHJKLMNOPQRST';
  const CELL = 40;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------ storage
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('baduk.' + k); return v ? JSON.parse(v) : d; } catch { return d; }
    },
    set(k, v) { try { localStorage.setItem('baduk.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const settings = Object.assign({ theme: 'cartoon', sound: true, coords: true }, store.get('settings', {}));
  const progress = Object.assign({ unlocked: 1, stars: {} }, store.get('progress', {}));
  const pvpPrefs = Object.assign({ size: 9, handicap: 0, komi: 6.5, black: '', white: '' }, store.get('pvp', {}));
  const saveSettings = () => store.set('settings', settings);
  const saveProgress = () => store.set('progress', progress);

  // ------------------------------------------------------------------ AI worker
  let worker = null, workerSeq = 0;
  const pending = new Map();
  function getWorker() {
    if (!worker) {
      worker = new Worker('ai-worker.js');
      worker.onmessage = (e) => {
        const m = e.data;
        const p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
      };
      worker.onerror = (e) => console.error('AI worker error', e.message);
    }
    return worker;
  }
  function callWorker(msg) {
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      pending.set(id, { resolve, reject });
      getWorker().postMessage(Object.assign({}, msg, { id }));
    });
  }
  function resetWorker() {
    if (worker) { worker.terminate(); worker = null; }
    pending.clear();
  }
  function gamePayload(g) {
    return { size: g.n, setup: g.setup, moves: g.moveList() };
  }

  // ------------------------------------------------------------------ state
  const state = {
    screen: 'home',
    mode: null,          // 'pvc' | 'pvp'
    level: null,
    game: null,
    phase: 'play',       // 'play' | 'scoring' | 'over'
    human: BLACK,
    ai: WHITE,
    names: { 1: 'Black', 2: 'White' },
    aiThinking: false,
    hintBusy: false,
    token: 0,
    hint: -1,
    dead: null,
    scoreInfo: null,
    result: null,
    newStone: -1,
    hover: -1,
    geom: { m: 46, size: 400 },
  };

  // ------------------------------------------------------------------ helpers
  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
  }

  function setStatus(html) {
    const s = $('#status');
    if (s.innerHTML === html) return;
    s.innerHTML = html;
    s.classList.remove('pop');
    void s.offsetWidth;
    s.classList.add('pop');
  }

  function modal(html, buttons = [], opts = {}) {
    const card = $('#modal-card');
    card.innerHTML = html + (buttons.length
      ? `<div class="modal-actions">${buttons.map((b, i) =>
        `<button class="btn ${b.cls || ''}" data-mbtn="${i}">${b.label}</button>`).join('')}</div>`
      : '');
    $$('[data-mbtn]', card).forEach(el => {
      el.addEventListener('click', () => {
        const b = buttons[+el.dataset.mbtn];
        Sound.click();
        if (!b.keepOpen) closeModal();
        if (b.onClick) b.onClick();
      });
    });
    const m = $('#modal');
    m.classList.remove('hidden');
    m.dataset.dismissable = opts.dismissable === false ? '0' : '1';
  }
  function closeModal() { $('#modal').classList.add('hidden'); }
  function modalOpen() { return !$('#modal').classList.contains('hidden'); }

  function confirmBox(title, text, okLabel, onOk) {
    modal(`<h2>${title}</h2><p>${text}</p>`, [
      { label: 'Cancel', cls: 'btn-ghost' },
      { label: okLabel, cls: 'btn-primary', onClick: onOk },
    ]);
  }

  function coordName(p) {
    const b = state.game.board;
    return COLS[b.xOf(p)] + (b.n - b.yOf(p));
  }

  function nameOf(c) {
    if (state.mode === 'pvc') return c === state.human ? 'You' : state.level.character.name;
    return state.names[c];
  }

  function totalStars() {
    return Object.values(progress.stars).reduce((a, b) => a + b, 0);
  }

  // ------------------------------------------------------------------ screens
  function show(id) {
    state.screen = id;
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + id));
    if (id === 'home') renderHome();
    if (id === 'levels') renderLevels(true);
    if (id === 'pvp') renderPvpSetup();
  }

  function applyTheme() {
    document.body.className = 'theme-' + settings.theme;
    $$('#theme-seg button').forEach(b => b.classList.toggle('on', b.dataset.theme === settings.theme));
    if (state.game && state.screen === 'game') renderBoard();
  }

  function applySoundUI() {
    Sound.setEnabled(settings.sound);
    $('#sound-chip').textContent = settings.sound ? '🔊 Sound' : '🔇 Sound';
    $('#sound-chip').classList.toggle('off', !settings.sound);
    $('#sound-icon').textContent = settings.sound ? '🔊' : '🔇';
    $('#coords-chip').classList.toggle('off', !settings.coords);
  }

  function renderHome() {
    const lvl = Math.min(progress.unlocked, 50);
    const done = Object.keys(progress.stars).length;
    $('#home-progress').textContent = `⭐ ${totalStars()}/150 · ${done}/50 cleared · next: level ${lvl}`;
  }

  function starStr(n) {
    let s = '';
    for (let i = 0; i < 3; i++) s += `<span class="${i < n ? 'on' : ''}">★</span>`;
    return s;
  }

  function renderLevels(scroll) {
    let html = '';
    for (const band of BANDS) {
      html += `<div class="band"><div class="band-head"><span class="band-icon">${band.icon}</span>
        <h3>${band.title}</h3><span class="band-sub">Levels ${band.from}–${band.to}</span></div><div class="level-grid">`;
      for (let L = band.from; L <= band.to; L++) {
        const lv = LEVELS[L - 1];
        const locked = L > progress.unlocked;
        const st = progress.stars[L] || 0;
        const current = L === progress.unlocked;
        html += `<button class="level-tile ${locked ? 'locked' : ''} ${current ? 'current' : ''}" data-level="${L}">
          <span class="lt-num">${L}</span>
          <span class="lt-emoji">${lv.character.emoji}</span>
          <span class="lt-name">${esc(lv.title)}</span>
          <span class="lt-stars">${starStr(st)}</span></button>`;
      }
      html += '</div></div>';
    }
    $('#levels').innerHTML = html;
    $('#star-total').textContent = `⭐ ${totalStars()} / 150`;
    if (scroll) {
      const cur = $('.level-tile.current') || $(`.level-tile[data-level="50"]`);
      if (cur) requestAnimationFrame(() => cur.scrollIntoView({ block: 'center' }));
    }
  }

  function openLevel(L) {
    const lv = LEVELS[L - 1];
    if (L > progress.unlocked) {
      const tile = $(`.level-tile[data-level="${L}"]`);
      if (tile) { tile.classList.remove('shake'); void tile.offsetWidth; tile.classList.add('shake'); }
      Sound.error();
      toast(`Beat level ${progress.unlocked} to unlock more!`);
      return;
    }
    Sound.click();
    const best = progress.stars[L] || 0;
    modal(`<div class="big-emoji">${lv.character.emoji}</div>
      <h2>${esc(lv.title)}</h2>
      <p class="quote">“${esc(lv.character.quote)}”</p>
      <div class="info-pills">
        <span class="pill">Level ${L}</span>
        <span class="pill">${lv.size}×${lv.size} board</span>
        <span class="pill">You play ⚫ Black</span>
        <span class="pill">Komi ${lv.komi}</span>
      </div>
      <div class="meter"><div style="width:${Math.round(8 + lv.difficulty * 92)}%"></div></div>
      <p>Difficulty</p>
      ${best ? `<div class="result-stars" style="font-size:30px">${starStr(best)}</div>` : ''}`,
    [
      { label: 'Back', cls: 'btn-ghost' },
      { label: 'Play ▶', cls: 'btn-primary', onClick: () => startPvC(L) },
    ]);
  }

  function renderPvpSetup() {
    $$('#pvp-size button').forEach(b => b.classList.toggle('on', +b.dataset.v === pvpPrefs.size));
    $('#pvp-handicap').value = String(pvpPrefs.handicap);
    $('#pvp-komi').value = String(pvpPrefs.komi);
    $('#pvp-black').value = pvpPrefs.black;
    $('#pvp-white').value = pvpPrefs.white;
  }

  // ------------------------------------------------------------------ game start
  function startPvC(L) {
    const lv = LEVELS[L - 1];
    state.mode = 'pvc';
    state.level = lv;
    state.human = BLACK;
    state.ai = WHITE;
    state.game = new Game(lv.size, lv.komi, 0);
    startGame();
  }

  function startPvP() {
    pvpPrefs.black = $('#pvp-black').value.trim();
    pvpPrefs.white = $('#pvp-white').value.trim();
    pvpPrefs.handicap = +$('#pvp-handicap').value;
    pvpPrefs.komi = +$('#pvp-komi').value;
    store.set('pvp', pvpPrefs);
    state.mode = 'pvp';
    state.level = null;
    state.names = { 1: pvpPrefs.black || 'Black', 2: pvpPrefs.white || 'White' };
    const komi = pvpPrefs.handicap >= 2 ? 0.5 : pvpPrefs.komi;
    state.game = new Game(pvpPrefs.size, komi, pvpPrefs.handicap);
    startGame();
  }

  function startGame() {
    resetWorker();
    state.token++;
    state.phase = 'play';
    state.aiThinking = false;
    state.hintBusy = false;
    state.hint = -1;
    state.dead = null;
    state.scoreInfo = null;
    state.result = null;
    state.newStone = -1;
    show('game');
    setupCards();
    const g = state.game;
    $('#game-title').textContent = state.mode === 'pvc'
      ? `Level ${state.level.id} · ${state.level.title}`
      : `${g.n}×${g.n} · Friendly match`;
    renderBoard();
    updateSide();
    setStatus(turnText());
    if (state.mode === 'pvc' && g.toPlay === state.ai) requestAI();
  }

  function setupCards() {
    const cb = $('#card-black'), cw = $('#card-white');
    const g = state.game;
    const setCard = (card, { avatarCls, avatarHtml, avatarBg, name, sub }) => {
      const av = $('.pc-avatar', card);
      av.className = 'pc-avatar ' + (avatarCls || '');
      av.style.background = avatarBg || '';
      av.innerHTML = avatarHtml || '';
      $('.pc-name', card).textContent = name;
      $('.pc-sub', card).textContent = sub;
    };
    if (state.mode === 'pvc') {
      const lv = state.level;
      setCard(cb, { avatarCls: 'stone-b', name: 'You', sub: 'Black · plays first' });
      setCard(cw, {
        avatarBg: lv.character.color,
        avatarHtml: `${lv.character.emoji}<span class="mini w"></span>`,
        name: lv.character.name, sub: `Level ${lv.id} · White · komi ${g.komi}`,
      });
    } else {
      setCard(cb, { avatarCls: 'stone-b', name: state.names[1], sub: g.handicap >= 2 ? `Black · ${g.handicap} handicap` : 'Black · plays first' });
      setCard(cw, { avatarCls: 'stone-w', name: state.names[2], sub: `White · komi ${g.komi}` });
    }
  }

  function turnText() {
    const g = state.game;
    const lm = g.lastMove();
    let pre = '';
    if (lm && lm.p === PASS) pre = `${esc(nameOf(lm.c))} passed. `;
    if (state.mode === 'pvc') {
      if (g.toPlay === state.human) return pre + 'Your turn ⚫';
      return `${esc(state.level.character.name)} is thinking…`;
    }
    return pre + `${esc(nameOf(g.toPlay))} to play ${g.toPlay === BLACK ? '⚫' : '⚪'}`;
  }

  function updateSide() {
    const g = state.game;
    const b = g.board;
    const cb = $('#card-black'), cw = $('#card-white');
    $('.pc-caps span', cb).textContent = b.caps[BLACK];
    $('.pc-caps span', cw).textContent = b.caps[WHITE];
    const playing = state.phase === 'play';
    cb.classList.toggle('turn', playing && g.toPlay === BLACK);
    cw.classList.toggle('turn', playing && g.toPlay === WHITE);
    const aiCard = state.ai === WHITE ? cw : cb;
    cb.classList.remove('thinking'); cw.classList.remove('thinking');
    if (state.mode === 'pvc' && state.aiThinking) aiCard.classList.add('thinking');

    $('#play-controls').classList.toggle('hidden', state.phase !== 'play');
    $('#score-panel').classList.toggle('hidden', state.phase !== 'scoring');
    $('#over-panel').classList.toggle('hidden', state.phase !== 'over');
    const humanTurn = canHumanPlay();
    $$('#play-controls .btn').forEach(btn => {
      const a = btn.dataset.action;
      if (a === 'undo') btn.disabled = !g.moves.length || state.phase !== 'play';
      else if (a === 'resign') btn.disabled = state.phase !== 'play';
      else btn.disabled = !humanTurn;
    });
    $('#move-info').textContent = `Move ${g.moves.length} · ${g.n}×${g.n} · komi ${g.komi} · area scoring`;
    $('#board').classList.toggle('clickable', humanTurn || state.phase === 'scoring');
  }

  function canHumanPlay() {
    if (!state.game || state.phase !== 'play' || state.aiThinking) return false;
    if (state.mode === 'pvc' && state.game.toPlay !== state.human) return false;
    return true;
  }

  // ------------------------------------------------------------------ board rendering
  function defs(cartoon) {
    const wood = cartoon
      ? '<stop offset="0" stop-color="#ffd690"/><stop offset="1" stop-color="#f2b55c"/>'
      : '<stop offset="0" stop-color="#ecd09c"/><stop offset="1" stop-color="#e2bf84"/>';
    let s = `<defs>
      <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">${wood}</linearGradient>
      <radialGradient id="gB" cx=".36" cy=".3" r=".75">${cartoon
        ? '<stop offset="0" stop-color="#62617c"/><stop offset=".55" stop-color="#2b2a3a"/><stop offset="1" stop-color="#14131d"/>'
        : '<stop offset="0" stop-color="#55565c"/><stop offset=".6" stop-color="#1c1d21"/><stop offset="1" stop-color="#0c0c0e"/>'}</radialGradient>
      <radialGradient id="gW" cx=".36" cy=".3" r=".8">${cartoon
        ? '<stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f4f5fb"/><stop offset="1" stop-color="#d3d8e6"/>'
        : '<stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#f1f1f1"/><stop offset="1" stop-color="#d9d9d9"/>'}</radialGradient>`;
    if (cartoon) {
      s += `
      <g id="sB"><circle cx="2" cy="3.6" r="18.6" fill="rgba(30,20,50,.3)"/>
        <circle r="18.6" fill="url(#gB)" stroke="#14131d" stroke-width="2.4"/>
        <ellipse cx="-7" cy="-9.6" rx="6.2" ry="3.3" fill="rgba(255,255,255,.38)" transform="rotate(-32 -7 -9.6)"/></g>
      <g id="sW"><circle cx="2" cy="3.6" r="18.6" fill="rgba(30,20,50,.3)"/>
        <circle r="18.6" fill="url(#gW)" stroke="#2a2540" stroke-width="2.4"/>
        <ellipse cx="-7" cy="-9.6" rx="6.2" ry="3.3" fill="#fff" transform="rotate(-32 -7 -9.6)"/>
        <ellipse cx="-10.5" cy="5.5" rx="3" ry="1.7" fill="#ffb4c8"/><ellipse cx="10.5" cy="5.5" rx="3" ry="1.7" fill="#ffb4c8"/></g>
      <g id="eB"><ellipse cx="-5.6" cy="-1" rx="3.4" ry="4.4" fill="#fff"/><ellipse cx="5.6" cy="-1" rx="3.4" ry="4.4" fill="#fff"/>
        <circle cx="-4.7" cy="0" r="2" fill="#14131d"/><circle cx="6.5" cy="0" r="2" fill="#14131d"/></g>
      <g id="eW"><ellipse cx="-5.4" cy="-1" rx="2.6" ry="3.8" fill="#2a2540"/><ellipse cx="5.4" cy="-1" rx="2.6" ry="3.8" fill="#2a2540"/>
        <circle cx="-4.6" cy="-2.4" r="1" fill="#fff"/><circle cx="6.2" cy="-2.4" r="1" fill="#fff"/></g>
      <path id="mB" d="M-4.6 6.2 Q0 11 4.6 6.2" fill="none" stroke="#ffd23f" stroke-width="2.4" stroke-linecap="round"/>
      <path id="mW" d="M-4.6 6.2 Q0 11 4.6 6.2" fill="none" stroke="#ff7a59" stroke-width="2.4" stroke-linecap="round"/>
      <g id="xB" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M-8 -4 l5 5 M-3 -4 l-5 5 M3 -4 l5 5 M8 -4 l-5 5"/></g>
      <g id="xW" stroke="#2a2540" stroke-width="2" stroke-linecap="round"><path d="M-8 -4 l5 5 M-3 -4 l-5 5 M3 -4 l5 5 M8 -4 l-5 5"/></g>`;
    } else {
      s += `
      <g id="sB"><circle cx=".8" cy="1.8" r="18.8" fill="rgba(0,0,0,.22)"/><circle r="18.8" fill="url(#gB)"/></g>
      <g id="sW"><circle cx=".8" cy="1.8" r="18.8" fill="rgba(0,0,0,.16)"/><circle r="18.8" fill="url(#gW)" stroke="#c4c4c4" stroke-width=".8"/></g>`;
    }
    return s + '</defs>';
  }

  function geometry(n) {
    const m = settings.coords ? CELL * 1.15 : CELL * 0.8;
    return { m, size: (n - 1) * CELL + 2 * m };
  }

  function stoneSvg(x, y, c, opts) {
    const cartoon = settings.theme === 'cartoon';
    const k = c === BLACK ? 'B' : 'W';
    let inner = `<use href="#s${k}"/>`;
    if (cartoon) {
      if (opts.dead || opts.poof) inner += `<use href="#x${k}"/>`;
      else {
        inner += `<g class="eyes" style="animation-delay:${-((opts.seed * 7.31) % 5.5).toFixed(2)}s"><use href="#e${k}"/></g>`;
        if (opts.last) inner += `<use href="#m${k}"/>`;
      }
    } else if (opts.last) {
      inner += `<circle class="last-ring" r="7" stroke="${c === BLACK ? '#fff' : '#1d1f24'}"/>`;
    }
    if (opts.dead && !cartoon) {
      inner += '<path class="dead-x" d="M-6 -6 L6 6 M6 -6 L-6 6"/>';
    }
    const cls = `st ${opts.isNew ? 'new' : ''} ${opts.dead ? 'dead' : ''}`;
    if (opts.poof) return `<g transform="translate(${x} ${y})"><g class="poof">${inner}</g></g>`;
    return `<g class="${cls}" transform="translate(${x} ${y})"><g class="st-body">${inner}</g></g>`;
  }

  function renderBoard() {
    const g = state.game;
    if (!g) return;
    const b = g.board, n = b.n;
    const cartoon = settings.theme === 'cartoon';
    const geo = geometry(n);
    state.geom = geo;
    const { m, size } = geo;
    const pos = (i) => m + i * CELL;
    const svg = $('#board');
    svg.setAttribute('viewBox', `-8 -8 ${size + 16} ${size + 22}`);

    let s = defs(cartoon);
    const rx = cartoon ? 26 : 10;
    s += `<rect class="bd-shadow" x="0" y="${cartoon ? 9 : 3}" width="${size}" height="${size}" rx="${rx}"/>`;
    s += `<rect class="bd-wood" x="0" y="0" width="${size}" height="${size}" rx="${rx}" fill="url(#wood)"/>`;
    s += `<clipPath id="bclip"><rect x="0" y="0" width="${size}" height="${size}" rx="${rx}"/></clipPath><g clip-path="url(#bclip)">`;
    for (let k = 0; k < 7; k++) {
      const y0 = size * (k + 0.5) / 7;
      const a = 14 + (k % 3) * 8;
      s += `<path class="bd-grain" d="M-10 ${y0} C ${size * 0.3} ${y0 - a}, ${size * 0.6} ${y0 + a * 1.2}, ${size + 10} ${y0 - a * 0.4}"/>`;
    }
    s += '</g>';

    const a0 = pos(0), z = pos(n - 1);
    for (let i = 1; i < n - 1; i++) {
      s += `<line class="bd-line" x1="${a0}" y1="${pos(i)}" x2="${z}" y2="${pos(i)}"/>`;
      s += `<line class="bd-line" x1="${pos(i)}" y1="${a0}" x2="${pos(i)}" y2="${z}"/>`;
    }
    s += `<rect class="bd-frame" x="${a0}" y="${a0}" width="${z - a0}" height="${z - a0}"/>`;
    for (const [x, y] of starPoints(n)) {
      s += `<circle class="bd-star" cx="${pos(x)}" cy="${pos(y)}" r="${cartoon ? 4.6 : 3.6}"/>`;
    }
    if (settings.coords) {
      const off = CELL * 0.72;
      for (let i = 0; i < n; i++) {
        s += `<text class="bd-coord" x="${pos(i)}" y="${a0 - off}">${COLS[i]}</text>`;
        s += `<text class="bd-coord" x="${pos(i)}" y="${z + off}">${COLS[i]}</text>`;
        s += `<text class="bd-coord" x="${a0 - off}" y="${pos(i)}">${n - i}</text>`;
        s += `<text class="bd-coord" x="${z + off}" y="${pos(i)}">${n - i}</text>`;
      }
    }

    const lm = g.lastMove();
    const lastP = lm && lm.p >= 0 ? lm.p : -1;
    const showLast = state.phase === 'play';
    for (const p of b.points) {
      const v = b.color[p];
      if (v !== BLACK && v !== WHITE) continue;
      s += stoneSvg(pos(b.xOf(p)), pos(b.yOf(p)), v, {
        isNew: p === state.newStone,
        last: showLast && p === lastP,
        dead: state.dead && state.dead[p],
        seed: p,
      });
    }

    const info = state.scoreInfo;
    if (info && (state.phase === 'scoring' || state.phase === 'over')) {
      for (const p of b.points) {
        const o = info.owner[p];
        const stoneAlive = (b.color[p] === BLACK || b.color[p] === WHITE) && !(state.dead && state.dead[p]);
        if (!o || stoneAlive) continue;
        const sz = cartoon ? 13 : 11;
        s += `<rect class="${o === BLACK ? 'terr-b' : 'terr-w'}" x="${pos(b.xOf(p)) - sz / 2}" y="${pos(b.yOf(p)) - sz / 2}" width="${sz}" height="${sz}" rx="${cartoon ? 3 : 1.5}"/>`;
      }
    }

    if (state.hint >= 0 && state.phase === 'play') {
      s += `<circle class="hint-mark" cx="${pos(b.xOf(state.hint))}" cy="${pos(b.yOf(state.hint))}" r="17"/>`;
    }
    s += '<g id="ghost-layer"></g><g id="fx-layer"></g>';
    svg.innerHTML = s;
    state.hover = -1;
  }

  function spawnCaptureFx(before, board) {
    const layer = $('#fx-layer');
    if (!layer) return;
    const { m } = state.geom;
    const pos = (i) => m + i * CELL;
    const cartoon = settings.theme === 'cartoon';
    let s = '';
    for (const p of board.points) {
      const was = before[p];
      if ((was === BLACK || was === WHITE) && board.color[p] === EMPTY) {
        const x = pos(board.xOf(p)), y = pos(board.yOf(p));
        s += stoneSvg(x, y, was, { poof: true, seed: p });
        if (cartoon) {
          const cols = ['#ffd23f', '#ff7a59', '#5cc8ff', '#6bd66b', '#ff6b81', '#b79cff'];
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + Math.random();
            const d = 24 + Math.random() * 14;
            s += `<circle class="spark" cx="${x}" cy="${y}" r="3.4" fill="${cols[i]}" stroke="#2a2540" stroke-width="1.2"
              style="--dx:${(Math.cos(ang) * d).toFixed(1)}px;--dy:${(Math.sin(ang) * d).toFixed(1)}px"/>`;
          }
        }
      }
    }
    if (!s) return;
    layer.insertAdjacentHTML('beforeend', s);
    setTimeout(() => { if (layer.isConnected) layer.innerHTML = ''; }, 650);
  }

  function eventToPoint(ev) {
    const g = state.game;
    if (!g) return -1;
    const svg = $('#board');
    const ctm = svg.getScreenCTM();
    if (!ctm) return -1;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const loc = pt.matrixTransform(ctm.inverse());
    const { m } = state.geom;
    const n = g.n;
    const i = Math.round((loc.x - m) / CELL), j = Math.round((loc.y - m) / CELL);
    if (i < 0 || j < 0 || i >= n || j >= n) return -1;
    if (Math.hypot(loc.x - (m + i * CELL), loc.y - (m + j * CELL)) > CELL * 0.62) return -1;
    return g.board.idx(i, j);
  }

  function updateGhost(p) {
    const layer = $('#ghost-layer');
    if (!layer) return;
    const g = state.game;
    if (p < 0 || !canHumanPlay() || !g.board.isLegal(p, g.toPlay)) { layer.innerHTML = ''; return; }
    const { m } = state.geom;
    const k = g.toPlay === BLACK ? 'B' : 'W';
    layer.innerHTML = `<g class="ghost" transform="translate(${m + g.board.xOf(p) * CELL} ${m + g.board.yOf(p) * CELL})"><use href="#s${k}"/></g>`;
  }

  // ------------------------------------------------------------------ moves
  function doMove(p) {
    const g = state.game;
    const before = g.board.color.slice();
    const r = g.play(p);
    if (!r) return false;
    state.hint = -1;
    if (p === PASS) {
      state.newStone = -1;
      Sound.pass();
      toast(`${nameOf(r.c)} passed`);
    } else {
      state.newStone = p;
      Sound.stone();
      if (r.cap) setTimeout(() => Sound.capture(r.cap), 70);
    }
    renderBoard();
    if (r.cap) spawnCaptureFx(before, g.board);
    afterMove();
    return true;
  }

  function afterMove() {
    const g = state.game;
    if (g.board.passes >= 2) { startScoring(); return; }
    if (state.mode === 'pvc' && g.toPlay === state.ai) requestAI();
    else { updateSide(); setStatus(turnText()); }
  }

  function humanMove(p) {
    const g = state.game;
    const reason = g.board.illegalReason(p, g.toPlay);
    if (reason) {
      Sound.error();
      toast(reason === 'ko' ? 'Ko! Play somewhere else first.' : reason === 'suicide' ? 'That move would have no liberties.' : 'That spot is taken.');
      return;
    }
    doMove(p);
  }

  function requestAI() {
    const g = state.game, lv = state.level, token = state.token;
    state.aiThinking = true;
    updateSide();
    setStatus(turnText());
    const t0 = performance.now();
    callWorker(Object.assign(gamePayload(g), {
      type: 'move',
      opts: {
        komi: g.komi, playouts: lv.playouts, maxMs: lv.maxMs, noise: lv.noise, expandAt: lv.expandAt,
        seed: (Math.random() * 2147483647) | 0, moveNumber: g.moves.length,
      },
    })).then(res => {
      if (token !== state.token) return;
      const wait = Math.max(0, 420 + Math.random() * 380 - (performance.now() - t0));
      setTimeout(() => {
        if (token !== state.token) return;
        state.aiThinking = false;
        if (res.action === 'resign') {
          endGame({ winner: state.human, reason: 'resign' });
          return;
        }
        doMove(res.move);
      }, wait);
    }).catch(err => {
      console.error(err);
      if (token !== state.token) return;
      state.aiThinking = false;
      doMove(PASS);
    });
  }

  function cancelAI() {
    state.token++;
    state.aiThinking = false;
    state.hintBusy = false;
    resetWorker();
  }

  function pass() {
    if (!canHumanPlay()) return;
    doMove(PASS);
  }

  function undo() {
    const g = state.game;
    if (!g || state.phase !== 'play') return;
    if (!g.moves.length) { toast('Nothing to undo'); return; }
    if (state.mode === 'pvp') {
      g.undo();
    } else {
      if (state.aiThinking || state.hintBusy) cancelAI();
      let removed = false;
      while (g.moves.length) {
        const lm = g.lastMove();
        g.undo();
        if (lm.c === state.human) { removed = true; break; }
      }
      if (!removed && g.toPlay === state.ai) { requestAI(); return; }
    }
    state.newStone = -1;
    state.hint = -1;
    Sound.click();
    renderBoard();
    updateSide();
    setStatus(turnText());
  }

  function hint() {
    if (!canHumanPlay() || state.hintBusy) return;
    const g = state.game, token = state.token, moveNo = g.moves.length;
    state.hintBusy = true;
    setStatus('Looking for a good move… 💡');
    callWorker(Object.assign(gamePayload(g), {
      type: 'hint',
      opts: {
        komi: g.komi, hint: true, maxMs: 2500,
        playouts: g.n === 9 ? 8000 : g.n === 13 ? 7000 : 6000,
        expandAt: g.n === 9 ? 2 : g.n === 13 ? 4 : 8,
        seed: (Math.random() * 2147483647) | 0,
      },
    })).then(res => {
      if (token !== state.token) return;
      state.hintBusy = false;
      if (state.game !== g || g.moves.length !== moveNo || state.phase !== 'play') return;
      Sound.hint();
      if (res.move === PASS) { setStatus('💡 Passing looks fine here.'); return; }
      state.hint = res.move;
      renderBoard();
      setStatus(`💡 Try <b>&nbsp;${coordName(res.move)}&nbsp;</b>`);
    }).catch(() => { state.hintBusy = false; });
  }

  function resign() {
    if (state.phase !== 'play') return;
    const g = state.game;
    const who = state.mode === 'pvc' ? state.human : g.toPlay;
    confirmBox('Resign?', state.mode === 'pvc' ? 'Give this game to your opponent?' : `${esc(nameOf(who))} resigns the game?`, 'Resign', () => {
      cancelAI();
      endGame({ winner: 3 - who, reason: 'resign' });
    });
  }

  // ------------------------------------------------------------------ scoring
  function startScoring() {
    const g = state.game, token = state.token;
    state.phase = 'scoring';
    state.dead = new Uint8Array(g.board.len);
    state.scoreInfo = null;
    state.hint = -1;
    renderBoard();
    updateSide();
    $('#score-rows').innerHTML = '';
    $('#score-help').textContent = 'Finding dead stones…';
    setStatus('Both passed — counting 🧮');
    callWorker(Object.assign(gamePayload(g), {
      type: 'estimate',
      opts: { playouts: g.n === 9 ? 1200 : g.n === 13 ? 800 : 500, seed: 4242 },
    })).then(res => {
      if (token !== state.token || state.phase !== 'scoring') return;
      markDead(res.ownership);
      recount();
    }).catch(() => recount());
  }

  function markDead(own) {
    const b = state.game.board;
    const seen = new Uint8Array(b.len);
    for (const p of b.points) {
      const v = b.color[p];
      if ((v !== BLACK && v !== WHITE) || seen[p]) continue;
      const stones = b.chainStones(p);
      let sum = 0;
      for (const s of stones) { seen[s] = 1; sum += own[s]; }
      const avg = sum / stones.length;
      if (v === BLACK ? avg < -0.3 : avg > 0.3) for (const s of stones) state.dead[s] = 1;
    }
  }

  function recount() {
    const g = state.game;
    state.scoreInfo = scoreArea(g.board, state.dead, g.komi);
    renderBoard();
    renderScorePanel();
    $('#score-help').textContent = 'Click a group to mark it dead or alive. Finish when the count looks right.';
    setStatus('Check the count ✔');
  }

  function renderScorePanel() {
    const i = state.scoreInfo;
    if (!i) return;
    const row = (c, total, stones, terr, komi) => `
      <div class="score-row"><span class="dot ${c === BLACK ? 'b' : 'w'}"></span>
        <span><div>${esc(nameOf(c))}</div><div class="detail">${stones} stones + ${terr} area${komi ? ` + ${komi} komi` : ''}</div></span>
        <span class="total">${total}</span></div>`;
    $('#score-rows').innerHTML =
      row(BLACK, i.black, i.blackStones, i.blackTerritory, 0) +
      row(WHITE, i.white, i.whiteStones, i.whiteTerritory, i.komi) +
      `<div class="score-verdict">${esc(nameOf(i.winner))} ${state.mode === 'pvc' && i.winner === state.human ? 'lead' : 'leads'} by ${i.margin}</div>`;
  }

  function toggleDead(p) {
    const b = state.game.board;
    if (!state.scoreInfo || (b.color[p] !== BLACK && b.color[p] !== WHITE)) return;
    const stones = b.chainStones(p);
    const v = state.dead[p] ? 0 : 1;
    for (const s of stones) state.dead[s] = v;
    Sound.click();
    recount();
  }

  function finishScoring() {
    const i = state.scoreInfo;
    if (!i) return;
    endGame({ winner: i.winner, reason: 'score', margin: i.margin, info: i });
  }

  function resumePlay() {
    const g = state.game;
    state.phase = 'play';
    state.dead = null;
    state.scoreInfo = null;
    g.board.passes = 0;
    renderBoard();
    if (state.mode === 'pvc' && g.toPlay === state.ai) requestAI();
    else { updateSide(); setStatus(turnText()); }
  }

  // ------------------------------------------------------------------ game over
  function starsFor(r, n) {
    if (r.reason === 'resign') return 3;
    const t2 = n === 9 ? 8 : n === 13 ? 15 : 25;
    const t3 = n === 9 ? 20 : n === 13 ? 35 : 60;
    return r.margin >= t3 ? 3 : r.margin >= t2 ? 2 : 1;
  }

  function endGame(r) {
    state.phase = 'over';
    state.result = r;
    state.aiThinking = false;
    if (state.mode === 'pvc' && r.winner === state.human) {
      const L = state.level.id;
      r.stars = starsFor(r, state.game.n);
      r.newBest = r.stars > (progress.stars[L] || 0);
      progress.stars[L] = Math.max(progress.stars[L] || 0, r.stars);
      progress.unlocked = Math.min(50, Math.max(progress.unlocked, L + 1));
      if (L === 50) progress.finished = true;
      saveProgress();
    }
    renderBoard();
    updateSide();
    const winnerName = nameOf(r.winner);
    $('#over-title').textContent = r.reason === 'resign'
      ? `${winnerName} ${winnerName === 'You' ? 'win' : 'wins'} by resignation`
      : `${winnerName} ${winnerName === 'You' ? 'win' : 'wins'} by ${r.margin}`;
    setStatus('Game over 🏁');
    setTimeout(showResult, r.reason === 'score' ? 150 : 350);
  }

  function resultDetail(r) {
    if (r.reason === 'resign') return `${esc(nameOf(3 - r.winner))} resigned.`;
    const i = r.info;
    return `⚫ ${i.black} &nbsp;–&nbsp; ⚪ ${i.white} &nbsp;(by ${r.margin})`;
  }

  function showResult() {
    const r = state.result;
    if (!r) return;
    if (state.mode === 'pvc') {
      const lv = state.level;
      const win = r.winner === state.human;
      if (win) {
        Sound.win();
        confetti();
        const last = lv.id === 50;
        modal(`<div class="big-emoji">${last ? '👑' : '🏆'}</div>
          <h2>${last ? 'Grandmaster!' : 'You win!'}</h2>
          <p>${resultDetail(r)}</p>
          <div class="result-stars" id="result-stars">${'<span>★</span>'.repeat(3)}</div>
          <p class="quote">${lv.character.emoji} “${last ? 'You have beaten every buddy. Incredible!' : 'Well played! I will practice more…'}”</p>`,
        [
          { label: '🗺️ Levels', cls: 'btn-ghost', onClick: () => show('levels') },
          { label: '👀 Board', cls: 'btn-ghost' },
          { label: '↻ Replay', cls: 'btn-yellow', onClick: () => startPvC(lv.id) },
          ...(lv.id < 50 ? [{ label: 'Next ▶', cls: 'btn-primary', onClick: () => startPvC(lv.id + 1) }] : []),
        ]);
        $$('#result-stars span').forEach((el, i) => {
          if (i < r.stars) setTimeout(() => { el.classList.add('on'); Sound.star(i); }, 450 + i * 300);
        });
      } else {
        Sound.lose();
        modal(`<div class="big-emoji">${lv.character.emoji}</div>
          <h2>${esc(lv.character.name)} wins</h2>
          <p>${resultDetail(r)}</p>
          <p>So close! Every loss makes you stronger. 💪</p>`,
        [
          { label: '🗺️ Levels', cls: 'btn-ghost', onClick: () => show('levels') },
          { label: '👀 Board', cls: 'btn-ghost' },
          { label: '↻ Try again', cls: 'btn-primary', onClick: () => startPvC(lv.id) },
        ]);
      }
    } else {
      Sound.win();
      confetti();
      modal(`<div class="big-emoji">${r.winner === BLACK ? '⚫' : '⚪'}</div>
        <h2>${esc(nameOf(r.winner))} wins!</h2>
        <p>${resultDetail(r)}</p>`,
      [
        { label: 'Menu', cls: 'btn-ghost', onClick: () => show('home') },
        { label: '👀 Board', cls: 'btn-ghost' },
        { label: '↻ Rematch', cls: 'btn-primary', onClick: () => startPvP() },
      ]);
    }
  }

  function leaveGame() {
    const g = state.game;
    const go = () => {
      cancelAI();
      state.game = null;
      show(state.mode === 'pvc' ? 'levels' : 'home');
    };
    if (g && state.phase !== 'over' && g.moves.length > 0) {
      confirmBox('Leave game?', 'This game will not be saved.', 'Leave', go);
    } else go();
  }

  function howTo() {
    modal(`<h2>How to play Go</h2><div class="rules">
      <p>Two players take turns placing stones on the <b>intersections</b>. Black moves first. Stones never move — but they can be captured.</p>
      <h3>🫧 Liberties & capture</h3>
      <p>The empty points next to a stone (up, down, left, right) are its <b>liberties</b>. Stones of one colour that touch form a group and share liberties. Fill a group's last liberty and it is captured.</p>
      <h3>🚫 Two rules</h3>
      <ul><li><b>No suicide:</b> you can't play where your stones would have no liberties (unless it captures).</li>
      <li><b>Ko:</b> you can't immediately recapture a single stone that just captured one of yours — play elsewhere first.</li></ul>
      <h3>🏁 Ending & scoring</h3>
      <p>When both players pass in a row, the game ends. Dead stones are removed, then each side counts <b>stones on the board + empty area they surround</b>. White gets <b>komi</b> for moving second. Most points wins!</p>
      <h3>⌨️ Shortcuts</h3>
      <p><kbd>P</kbd> pass &nbsp; <kbd>U</kbd> undo &nbsp; <kbd>H</kbd> hint &nbsp; <kbd>T</kbd> theme &nbsp; <kbd>M</kbd> sound &nbsp; <kbd>F11</kbd> fullscreen</p>
      </div>`, [{ label: 'Got it!', cls: 'btn-primary' }]);
  }

  // ------------------------------------------------------------------ confetti
  function confetti() {
    const cv = $('#confetti');
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.width = innerWidth * dpr, H = cv.height = innerHeight * dpr;
    const colors = settings.theme === 'cartoon'
      ? ['#ffd23f', '#ff7a59', '#5cc8ff', '#6bd66b', '#ff6b81', '#b79cff']
      : ['#1d1f24', '#9ca3af', '#2563eb', '#e5e7eb', '#f59e0b'];
    const parts = Array.from({ length: 170 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.25, y: H * 0.38,
      vx: (Math.random() - 0.5) * 22 * dpr, vy: (-Math.random() * 17 - 5) * dpr,
      s: (6 + Math.random() * 8) * dpr, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35,
      c: colors[(Math.random() * colors.length) | 0], round: Math.random() < 0.35,
    }));
    let t = 0;
    (function frame() {
      ctx.clearRect(0, 0, W, H);
      for (const p of parts) {
        p.vy += 0.42 * dpr; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.6);
        ctx.restore();
      }
      if (++t < 200) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
    })();
  }

  // ------------------------------------------------------------------ events
  const actions = {
    'open-levels': () => { Sound.click(); show('levels'); },
    'open-pvp': () => { Sound.click(); show('pvp'); },
    'home': () => { Sound.click(); show('home'); },
    'start-pvp': () => { Sound.click(); startPvP(); },
    'leave-game': () => { Sound.click(); leaveGame(); },
    'toggle-sound': () => { settings.sound = !settings.sound; saveSettings(); applySoundUI(); Sound.click(); },
    'toggle-coords': () => { settings.coords = !settings.coords; saveSettings(); applySoundUI(); Sound.click(); },
    'toggle-theme': () => { settings.theme = settings.theme === 'cartoon' ? 'clean' : 'cartoon'; saveSettings(); applyTheme(); Sound.click(); },
    'how-to': () => { Sound.click(); howTo(); },
    'pass': pass,
    'undo': undo,
    'hint': hint,
    'resign': resign,
    'finish-score': finishScoring,
    'resume': () => { Sound.click(); resumePlay(); },
    'show-result': showResult,
  };

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (a && actions[a.dataset.action]) { actions[a.dataset.action](); return; }
    const lt = e.target.closest('[data-level]');
    if (lt) { openLevel(+lt.dataset.level); return; }
    const th = e.target.closest('[data-theme]');
    if (th) { settings.theme = th.dataset.theme; saveSettings(); applyTheme(); Sound.click(); return; }
    const sz = e.target.closest('#pvp-size [data-v]');
    if (sz) { pvpPrefs.size = +sz.dataset.v; renderPvpSetup(); Sound.click(); }
  });

  $('#modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal' && $('#modal').dataset.dismissable === '1') closeModal();
  });

  const boardEl = $('#board');
  boardEl.addEventListener('click', (e) => {
    if (!state.game || modalOpen()) return;
    const p = eventToPoint(e);
    if (p < 0) return;
    if (state.phase === 'scoring') { toggleDead(p); return; }
    if (!canHumanPlay()) return;
    humanMove(p);
  });
  boardEl.addEventListener('mousemove', (e) => {
    if (!state.game || state.phase !== 'play') return;
    const p = eventToPoint(e);
    if (p === state.hover) return;
    state.hover = p;
    updateGhost(p);
  });
  boardEl.addEventListener('mouseleave', () => { state.hover = -1; updateGhost(-1); });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (modalOpen()) {
      if (e.key === 'Escape' && $('#modal').dataset.dismissable === '1') closeModal();
      if (e.key === 'Enter') { const b = $('#modal-card .btn-primary'); if (b) b.click(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 't') actions['toggle-theme']();
    else if (k === 'm') actions['toggle-sound']();
    if (state.screen === 'game' && state.game) {
      if (k === 'p') pass();
      else if (k === 'u' || (e.ctrlKey && k === 'z')) undo();
      else if (k === 'h') hint();
      else if (e.key === 'Escape') leaveGame();
    } else if (e.key === 'Escape' && state.screen !== 'home') show('home');
  });

  // ------------------------------------------------------------------ boot
  applyTheme();
  applySoundUI();
  show('home');
})();
