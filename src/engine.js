/*
 * Baduk Buddies — Go rules engine.
 * Fast board with chain tracking (pseudo-liberties), used both by the UI and the AI worker.
 * Works in a browser window, a Web Worker and Node (for tests).
 */
(function (root) {
  'use strict';

  const EMPTY = 0, BLACK = 1, WHITE = 2, EDGE = 3;
  const PASS = -1, NONE = -2;

  class Board {
    constructor(n) {
      this.n = n;
      const w = n + 2;
      this.w = w;
      this.len = w * w;
      this.color = new Uint8Array(this.len);
      this.head = new Int32Array(this.len);   // chain id (head stone) of each stone
      this.nextS = new Int32Array(this.len);  // circular linked list of stones in a chain
      this.libs = new Int32Array(this.len);   // pseudo-liberties, indexed by chain head
      this.count = new Int32Array(this.len);  // stones in chain, indexed by chain head
      this.emptyArr = new Int32Array(n * n);
      this.emptyPos = new Int32Array(this.len);
      this.emptyCount = 0;
      this.points = new Int32Array(n * n);
      this.dirs = [1, -1, w, -w];
      this.diags = [w + 1, w - 1, -w + 1, -w - 1];
      this._initScratch();
      this.ko = -1;
      this.toPlay = BLACK;
      this.passes = 0;
      this.last = NONE;
      this.caps = [0, 0, 0];
      let k = 0;
      for (let i = 0; i < this.len; i++) {
        const x = i % w, y = (i / w) | 0;
        if (x === 0 || y === 0 || x === w - 1 || y === w - 1) {
          this.color[i] = EDGE;
        } else {
          this.color[i] = EMPTY;
          this.points[k++] = i;
          this.addEmpty(i);
        }
      }
    }

    _initScratch() {
      this.mark = new Int32Array(this.len);
      this.mark2 = new Int32Array(this.len);
      this.lmark = new Int32Array(this.len);
      this.stamp = 0;
      this.lstamp = 0;
    }

    static fromHistory(n, setup, moves) {
      const b = new Board(n);
      if (setup && setup.length) {
        for (const p of setup) { b.toPlay = BLACK; b.play(p); }
        b.toPlay = WHITE;
        b.last = NONE;
        b.passes = 0;
      }
      if (moves) for (const p of moves) b.play(p);
      return b;
    }

    clone() {
      const b = Object.create(Board.prototype);
      b.n = this.n; b.w = this.w; b.len = this.len;
      b.color = this.color.slice();
      b.head = this.head.slice();
      b.nextS = this.nextS.slice();
      b.libs = this.libs.slice();
      b.count = this.count.slice();
      b.emptyArr = this.emptyArr.slice();
      b.emptyPos = this.emptyPos.slice();
      b.emptyCount = this.emptyCount;
      b.points = this.points;
      b.dirs = this.dirs;
      b.diags = this.diags;
      b._initScratch();
      b.ko = this.ko; b.toPlay = this.toPlay; b.passes = this.passes; b.last = this.last;
      b.caps = this.caps.slice();
      return b;
    }

    copyFrom(s) {
      this.color.set(s.color);
      this.head.set(s.head);
      this.nextS.set(s.nextS);
      this.libs.set(s.libs);
      this.count.set(s.count);
      this.emptyArr.set(s.emptyArr);
      this.emptyPos.set(s.emptyPos);
      this.emptyCount = s.emptyCount;
      this.ko = s.ko; this.toPlay = s.toPlay; this.passes = s.passes; this.last = s.last;
      this.caps[1] = s.caps[1]; this.caps[2] = s.caps[2];
    }

    idx(x, y) { return (y + 1) * this.w + x + 1; }
    xOf(p) { return (p % this.w) - 1; }
    yOf(p) { return ((p / this.w) | 0) - 1; }

    addEmpty(p) {
      this.emptyPos[p] = this.emptyCount;
      this.emptyArr[this.emptyCount++] = p;
    }

    removeEmpty(p) {
      const i = this.emptyPos[p];
      const last = this.emptyArr[--this.emptyCount];
      this.emptyArr[i] = last;
      this.emptyPos[last] = i;
    }

    /** Real liberty count of chain h, stopping early at `max`. */
    chainLibs(h, max) {
      const st = ++this.lstamp, col = this.color, d = this.dirs, m = this.lmark, nx = this.nextS;
      let n = 0, s = h;
      do {
        for (let i = 0; i < 4; i++) {
          const r = s + d[i];
          if (col[r] === EMPTY && m[r] !== st) {
            m[r] = st;
            if (++n >= max) return n;
          }
        }
        s = nx[s];
      } while (s !== h);
      return n;
    }

    /** One liberty of chain h (or -1). */
    lastLib(h) {
      const col = this.color, d = this.dirs, nx = this.nextS;
      let s = h;
      do {
        for (let i = 0; i < 4; i++) if (col[s + d[i]] === EMPTY) return s + d[i];
        s = nx[s];
      } while (s !== h);
      return -1;
    }

    /** Point that captures an opponent chain in atari next to chain h (or -1). */
    captureAround(h) {
      const col = this.color, d = this.dirs, nx = this.nextS;
      const opp = 3 - col[h];
      let s = h;
      do {
        for (let i = 0; i < 4; i++) {
          const q = s + d[i];
          if (col[q] === opp && this.chainLibs(this.head[q], 2) === 1) return this.lastLib(this.head[q]);
        }
        s = nx[s];
      } while (s !== h);
      return -1;
    }

    /** Approximate number of liberties the chain at p would have after c plays there. */
    libsAfter(p, c) {
      const st = ++this.stamp, col = this.color, d = this.dirs, m = this.mark, m2 = this.mark2, nx = this.nextS;
      const opp = 3 - c;
      let n = 0;
      this.joined = false;
      m[p] = st;
      for (let i = 0; i < 4; i++) {
        const q = p + d[i];
        const v = col[q];
        if (v === EMPTY) {
          if (m[q] !== st) { m[q] = st; n++; }
        } else if (v === c) {
          this.joined = true;
          const h = this.head[q];
          if (m2[h] !== st) {
            m2[h] = st;
            let s = h;
            do {
              for (let j = 0; j < 4; j++) {
                const r = s + d[j];
                if (col[r] === EMPTY && m[r] !== st) { m[r] = st; n++; }
              }
              s = nx[s];
            } while (s !== h);
          }
        } else if (v === opp) {
          const h = this.head[q];
          if (m2[h] !== st) {
            m2[h] = st;
            if (this.chainLibs(h, 2) === 1 && m[q] !== st) { m[q] = st; n++; }
          }
        }
      }
      return n;
    }

    isEyeish(p, c) {
      const col = this.color, d = this.dirs;
      for (let i = 0; i < 4; i++) {
        const v = col[p + d[i]];
        if (v !== c && v !== EDGE) return false;
      }
      return true;
    }

    /** True single-point eye of color c (used to stop the AI filling its own eyes). */
    isEye(p, c) {
      if (!this.isEyeish(p, c)) return false;
      const col = this.color, dg = this.diags;
      let bad = 0, edge = 0;
      for (let i = 0; i < 4; i++) {
        const v = col[p + dg[i]];
        if (v === EDGE) edge = 1;
        else if (v === 3 - c) bad++;
      }
      return edge ? bad === 0 : bad < 2;
    }

    isLegal(p, c) {
      if (p === PASS) return true;
      if (p < 0 || p >= this.len) return false;
      const col = this.color;
      if (col[p] !== EMPTY || p === this.ko) return false;
      const d = this.dirs;
      for (let i = 0; i < 4; i++) if (col[p + d[i]] === EMPTY) return true;
      for (let i = 0; i < 4; i++) {
        const q = p + d[i];
        const v = col[q];
        if (v === EDGE) continue;
        const h = this.head[q];
        let adj = 0;
        for (let j = 0; j < 4; j++) {
          const r = p + d[j];
          const vr = col[r];
          if ((vr === BLACK || vr === WHITE) && this.head[r] === h) adj++;
        }
        if (v === c) { if (this.libs[h] > adj) return true; }
        else if (this.libs[h] === adj) return true; // captures
      }
      return false;
    }

    illegalReason(p, c) {
      if (this.color[p] !== EMPTY) return 'occupied';
      if (p === this.ko) return 'ko';
      if (!this.isLegal(p, c)) return 'suicide';
      return null;
    }

    merge(a, b) {
      if (this.count[a] < this.count[b]) { const t = a; a = b; b = t; }
      const nx = this.nextS, hd = this.head;
      let s = b;
      do { hd[s] = a; s = nx[s]; } while (s !== b);
      const t = nx[a]; nx[a] = nx[b]; nx[b] = t;
      this.libs[a] += this.libs[b];
      this.count[a] += this.count[b];
      return a;
    }

    removeChain(h) {
      const col = this.color, d = this.dirs, nx = this.nextS;
      let s = h, n = 0;
      do { col[s] = EMPTY; this.addEmpty(s); n++; s = nx[s]; } while (s !== h);
      s = h;
      do {
        for (let i = 0; i < 4; i++) {
          const r = s + d[i];
          const v = col[r];
          if (v === BLACK || v === WHITE) this.libs[this.head[r]]++;
        }
        s = nx[s];
      } while (s !== h);
      return n;
    }

    /** Plays p for the side to move. Assumes the move is legal. Returns stones captured. */
    play(p) {
      const c = this.toPlay;
      if (p === PASS) {
        this.passes++;
        this.ko = -1;
        this.toPlay = 3 - c;
        this.last = PASS;
        return 0;
      }
      const col = this.color, d = this.dirs, opp = 3 - c;
      this.passes = 0;
      col[p] = c;
      this.removeEmpty(p);
      this.head[p] = p; this.nextS[p] = p; this.count[p] = 1;
      let libs = 0;
      for (let i = 0; i < 4; i++) {
        const v = col[p + d[i]];
        if (v === EMPTY) libs++;
        else if (v !== EDGE) this.libs[this.head[p + d[i]]]--;
      }
      this.libs[p] = libs;
      let h = p;
      for (let i = 0; i < 4; i++) {
        const q = p + d[i];
        if (col[q] === c) {
          const hq = this.head[q];
          if (hq !== h) h = this.merge(h, hq);
        }
      }
      let cap = 0, capAt = -1;
      for (let i = 0; i < 4; i++) {
        const q = p + d[i];
        if (col[q] === opp) {
          const hq = this.head[q];
          if (this.libs[hq] === 0) { capAt = q; cap += this.removeChain(hq); }
        }
      }
      this.caps[c] += cap;
      h = this.head[p];
      this.ko = (cap === 1 && this.count[h] === 1 && this.libs[h] === 1) ? capAt : -1;
      this.toPlay = opp;
      this.last = p;
      return cap;
    }

    // ---------- playouts (used by the AI) ----------

    randomMove(rng) {
      const c = this.toPlay, arr = this.emptyArr, pos = this.emptyPos;
      let k = this.emptyCount;
      while (k > 0) {
        const i = (rng() * k) | 0;
        const p = arr[i];
        if (p !== this.ko && !this.isEye(p, c) && this.isLegal(p, c)) {
          // avoid most self-ataris of existing groups
          if (!(this.libsAfter(p, c) === 1 && this.joined && rng() < 0.9)) return p;
        }
        k--;
        const q = arr[k];
        arr[k] = p; arr[i] = q; pos[p] = k; pos[q] = i;
      }
      return PASS;
    }

    heuristicMove(rng) {
      if (rng() > 0.85) return -3;
      const last = this.last, c = this.toPlay, opp = 3 - c, col = this.color, d = this.dirs;
      if (col[last] === opp) {
        const hl = this.head[last];
        if (this.chainLibs(hl, 2) === 1) {
          const lp = this.lastLib(hl);
          if (lp >= 0 && this.isLegal(lp, c)) return lp;
        }
      }
      for (let i = 0; i < 4; i++) {
        const q = last + d[i];
        if (col[q] !== c) continue;
        const h = this.head[q];
        if (this.chainLibs(h, 2) !== 1) continue;
        const cp = this.captureAround(h);
        if (cp >= 0 && this.isLegal(cp, c)) return cp;
        const lp = this.lastLib(h);
        if (lp >= 0 && this.isLegal(lp, c) && this.libsAfter(lp, c) >= 2) return lp;
      }
      return -3;
    }

    playout(rng, maxMoves, amaf) {
      for (let m = 0; m < maxMoves; m++) {
        const c = this.toPlay;
        let p = -3;
        if (this.last >= 0) p = this.heuristicMove(rng);
        if (p === -3) p = this.randomMove(rng);
        if (amaf !== null && p >= 0 && amaf[p] === 0) amaf[p] = c;
        this.play(p);
        if (this.passes >= 2) break;
      }
      return this.areaScoreFast();
    }

    /** Black area minus white area, counting only fully enclosed empty points. */
    areaScoreFast() {
      const col = this.color, pts = this.points, d = this.dirs;
      let s = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const v = col[p];
        if (v === BLACK) s++;
        else if (v === WHITE) s--;
        else {
          let b = 0, w = 0;
          for (let j = 0; j < 4; j++) {
            const u = col[p + d[j]];
            if (u === BLACK) b = 1; else if (u === WHITE) w = 1;
          }
          if (b && !w) s++; else if (w && !b) s--;
        }
      }
      return s;
    }

    /** Stones of the chain containing p. */
    chainStones(p) {
      const out = [];
      if (this.color[p] !== BLACK && this.color[p] !== WHITE) return out;
      const h = this.head[p];
      let s = h;
      do { out.push(s); s = this.nextS[s]; } while (s !== h);
      return out;
    }
  }

  /** Area (Chinese) scoring after removing dead stones. */
  function scoreArea(board, dead, komi) {
    const col = board.color.slice();
    if (dead) for (const p of board.points) if (dead[p]) col[p] = EMPTY;
    const owner = new Uint8Array(board.len);
    const seen = new Uint8Array(board.len);
    let bs = 0, ws = 0, bt = 0, wt = 0;
    for (const p of board.points) {
      if (col[p] === BLACK) { bs++; owner[p] = BLACK; continue; }
      if (col[p] === WHITE) { ws++; owner[p] = WHITE; continue; }
      if (seen[p]) continue;
      const stack = [p], region = [];
      seen[p] = 1;
      let tb = false, tw = false;
      while (stack.length) {
        const q = stack.pop();
        region.push(q);
        for (const d of board.dirs) {
          const r = q + d;
          const v = col[r];
          if (v === EMPTY) { if (!seen[r]) { seen[r] = 1; stack.push(r); } }
          else if (v === BLACK) tb = true;
          else if (v === WHITE) tw = true;
        }
      }
      const o = tb && !tw ? BLACK : tw && !tb ? WHITE : 0;
      for (const q of region) owner[q] = o;
      if (o === BLACK) bt += region.length;
      else if (o === WHITE) wt += region.length;
    }
    const black = bs + bt, white = ws + wt + komi;
    return {
      black, white, komi,
      blackStones: bs, whiteStones: ws, blackTerritory: bt, whiteTerritory: wt,
      owner, margin: Math.abs(black - white), winner: black > white ? BLACK : WHITE,
    };
  }

  function starPoints(n) {
    if (n === 9) return [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4]];
    if (n === 13) return [[3, 3], [9, 3], [3, 9], [9, 9], [6, 6]];
    if (n === 19) {
      const a = [3, 9, 15], out = [];
      for (const x of a) for (const y of a) out.push([x, y]);
      return out;
    }
    return [];
  }

  function handicapPoints(n, k) {
    if (k < 2) return [];
    const lo = n < 13 ? 2 : 3, hi = n - 1 - lo, mid = (n - 1) >> 1;
    const pts = [[hi, lo], [lo, hi], [hi, hi], [lo, lo]].slice(0, Math.min(k, 4));
    if (k === 5) pts.push([mid, mid]);
    if (k >= 6) {
      pts.push([lo, mid], [hi, mid]);
      if (k === 7) pts.push([mid, mid]);
      if (k >= 8) {
        pts.push([mid, lo], [mid, hi]);
        if (k === 9) pts.push([mid, mid]);
      }
    }
    return pts;
  }

  /** A game record with undo support. */
  class Game {
    constructor(n, komi, handicap) {
      this.n = n;
      this.komi = komi;
      this.handicap = handicap || 0;
      const tmp = new Board(n);
      this.setup = handicapPoints(n, this.handicap).map(([x, y]) => tmp.idx(x, y));
      this.board = Board.fromHistory(n, this.setup, []);
      this.history = [];
      this.moves = [];
    }

    get toPlay() { return this.board.toPlay; }

    play(p) {
      const c = this.board.toPlay;
      if (p !== PASS && !this.board.isLegal(p, c)) return null;
      this.history.push(this.board.clone());
      const cap = this.board.play(p);
      this.moves.push({ p, c, cap });
      return { p, c, cap };
    }

    undo() {
      if (!this.history.length) return false;
      this.board = this.history.pop();
      this.moves.pop();
      return true;
    }

    lastMove() { return this.moves.length ? this.moves[this.moves.length - 1] : null; }
    moveList() { return this.moves.map(m => m.p); }
  }

  const api = { EMPTY, BLACK, WHITE, EDGE, PASS, NONE, Board, Game, scoreArea, starPoints, handicapPoints };
  root.Baduk = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
