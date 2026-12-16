/*
 * Baduk Buddies — computer opponent.
 * Monte-Carlo tree search with RAVE (all-moves-as-first), heuristic priors and
 * light tactical playouts. Strength is controlled by playout count and "noise".
 */
(function (root) {
  'use strict';

  const Bd = root.Baduk || (typeof require !== 'undefined' ? require('./engine.js') : null);
  const { EMPTY, BLACK, WHITE, PASS, NONE } = Bd;

  const RAVE_BIAS = 0.0025;
  const EXPLORE = 0.12;

  function makeRng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return function () {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  class Node {
    constructor(move, color, parent) {
      this.move = move;      // move that led here
      this.color = color;    // colour that played `move`
      this.parent = parent;
      this.children = null;
      this.n = 0; this.w = 0;       // visits/wins, including prior
      this.pn = 0; this.pw = 0;     // prior part
      this.visits = 0;              // real visits
      this.rn = 0; this.rw = 0;     // RAVE stats
      this.pv = 0.5;                // prior value
    }
    realRate() {
      const n = this.n - this.pn;
      return n > 0 ? (this.w - this.pw) / n : 0.5;
    }
  }

  function setPrior(ch, val, cnt) {
    ch.pv = val;
    ch.n = ch.pn = cnt;
    ch.w = ch.pw = cnt * val;
    ch.rn = cnt;
    ch.rw = cnt * val;
  }

  function applyPrior(ch, b, p, c, stage) {
    const n = b.n, w = b.w;
    const x = (p % w) - 1, y = ((p / w) | 0) - 1;
    const line = Math.min(x, y, n - 1 - x, n - 1 - y);
    const opp = 3 - c, col = b.color, d = b.dirs;
    let val = 0.5, cnt = 6;

    let near = false;
    for (let i = 0; i < 4; i++) {
      const v = col[p + d[i]];
      if (v === BLACK || v === WHITE) { near = true; break; }
    }

    if (stage < 0.2) {
      if (line === 0) { val = 0.12; cnt = 24; }
      else if (line === 1 && n > 9) { val = 0.32; cnt = 14; }
      else if (line === 2 || line === 3) {
        // corners first on the larger boards
        const other = Math.max(Math.min(x, n - 1 - x), Math.min(y, n - 1 - y));
        if (n >= 13 && stage < 0.08 && other <= 4) { val = 0.72; cnt = 24; }
        else { val = 0.6; cnt = 10; }
      } else if (n >= 13 && stage < 0.08) { val = 0.42; cnt = 12; }
    } else if (line === 0 && !near) {
      val = 0.3; cnt = 12;
    }

    let capture = 0, saveAtari = false;
    for (let i = 0; i < 4; i++) {
      const q = p + d[i];
      const v = col[q];
      if (v === opp) {
        const h = b.head[q];
        if (b.chainLibs(h, 2) === 1) capture += b.count[h];
      } else if (v === c) {
        if (b.chainLibs(b.head[q], 2) === 1) saveAtari = true;
      }
    }
    const la = b.libsAfter(p, c);
    if (capture > 0) {
      val = Math.min(0.95, 0.75 + capture * 0.04); cnt = 20 + capture * 4;
    } else if (saveAtari && la >= 3) {
      val = 0.8; cnt = 20;
    } else if (la === 1) {
      val = b.joined ? 0.05 : 0.2; cnt = 30;
    } else if (b.last >= 0) {
      const lx = (b.last % w) - 1, ly = ((b.last / w) | 0) - 1;
      const dist = Math.abs(lx - x) + Math.abs(ly - y);
      if (dist <= 2) val = Math.min(0.9, val + 0.07);
    }
    setPrior(ch, val, cnt);
  }

  function expand(node, b) {
    const c = b.toPlay;
    const n = b.n;
    const stage = (n * n - b.emptyCount) / (n * n);
    const kids = [];
    const arr = b.emptyArr;
    for (let k = 0; k < b.emptyCount; k++) {
      const p = arr[k];
      if (p === b.ko || b.isEye(p, c) || !b.isLegal(p, c)) continue;
      const ch = new Node(p, c, node);
      applyPrior(ch, b, p, c, stage);
      kids.push(ch);
    }
    const pass = new Node(PASS, c, node);
    // passing is bad early, plausible late
    const pv = kids.length === 0 ? 0.5 : stage < 0.5 ? 0.05 : 0.3;
    pass.pv = pv; pass.n = pass.pn = 10; pass.w = pass.pw = 10 * pv;
    kids.push(pass);
    node.children = kids;
  }

  function select(node) {
    const kids = node.children;
    const lnN = Math.log(node.n + 1);
    let best = kids[0], bv = -1;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      const q = ch.n > 0 ? ch.w / ch.n : 0.5;
      let v = q;
      if (ch.rn > 0) {
        const rq = ch.rw / ch.rn;
        const beta = ch.rn / (ch.rn + ch.n + ch.rn * ch.n * RAVE_BIAS);
        v = (1 - beta) * q + beta * rq;
      }
      v += EXPLORE * Math.sqrt(lnN / (ch.n + 1));
      if (v > bv) { bv = v; best = ch; }
    }
    return best;
  }

  function accumulateOwnership(b, own) {
    const col = b.color, pts = b.points, d = b.dirs;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const v = col[p];
      if (v === BLACK) own[p] += 1;
      else if (v === WHITE) own[p] -= 1;
      else {
        let hb = 0, hw = 0;
        for (let j = 0; j < 4; j++) {
          const u = col[p + d[j]];
          if (u === BLACK) hb = 1; else if (u === WHITE) hw = 1;
        }
        if (hb && !hw) own[p] += 1; else if (hw && !hb) own[p] -= 1;
      }
    }
  }

  function search(rootBoard, o) {
    const rng = makeRng(o.seed || (Date.now() & 0x7fffffff));
    const komi = o.komi;
    const n = rootBoard.n, len = rootBoard.len;
    const maxPlayouts = o.playouts || 1000;
    const maxMs = o.maxMs || 3000;
    const expandAt = o.expandAt || 2;
    const maxMoves = n * n * 2 + 20;

    const root = new Node(NONE, 3 - rootBoard.toPlay, null);
    expand(root, rootBoard);

    const b = rootBoard.clone();
    const amaf = new Uint8Array(len);
    const own = new Float64Array(len);
    const path = [];
    const t0 = Date.now();
    let it = 0;

    while (it < maxPlayouts) {
      if ((it & 31) === 0 && Date.now() - t0 > maxMs) break;
      b.copyFrom(rootBoard);
      amaf.fill(0);
      path.length = 0;
      path.push(root);
      let node = root;
      while (node.children !== null && b.passes < 2) {
        const ch = select(node);
        b.play(ch.move);
        path.push(ch);
        node = ch;
      }
      if (b.passes < 2 && node.children === null && node.visits >= expandAt) {
        expand(node, b);
        const ch = select(node);
        b.play(ch.move);
        path.push(ch);
        node = ch;
      }
      let score;
      if (b.passes >= 2) score = b.areaScoreFast() - komi;
      else score = b.playout(rng, maxMoves, amaf) - komi;
      accumulateOwnership(b, own);
      const winner = score > 0 ? BLACK : WHITE;

      for (let i = path.length - 1; i >= 0; i--) {
        const nd = path[i];
        const kids = nd.children;
        if (kids !== null) {
          for (let k = 0; k < kids.length; k++) {
            const ch = kids[k];
            const m = ch.move;
            if (m >= 0 && amaf[m] === ch.color) {
              ch.rn++;
              if (winner === ch.color) ch.rw++;
            }
          }
        }
        nd.n++; nd.visits++;
        if (winner === nd.color) nd.w++;
        if (nd.move >= 0) amaf[nd.move] = nd.color;
      }
      it++;
    }

    let best = null;
    for (const ch of root.children) {
      if (!best || ch.visits > best.visits ||
          (ch.visits === best.visits && ch.w / ch.n > best.w / best.n)) best = ch;
    }
    const ownership = new Float32Array(len);
    const div = Math.max(1, it);
    for (const p of rootBoard.points) ownership[p] = own[p] / div;

    const cands = root.children
      .filter(ch => ch.move >= 0)
      .sort((a, z) => z.visits - a.visits || z.pv - a.pv);
    const passNode = root.children.find(ch => ch.move === PASS);

    return {
      move: best.move,
      winrate: best.realRate(),
      passRate: passNode ? passNode.realRate() : 0,
      passVisits: passNode ? passNode.visits : 0,
      playouts: it,
      ms: Date.now() - t0,
      ownership,
      cands: cands.slice(0, 40).map(ch => ({ move: ch.move, visits: ch.visits, rate: ch.realRate(), pv: ch.pv })),
    };
  }

  function lowLibNeighbor(b, p) {
    const col = b.color, d = b.dirs;
    for (let i = 0; i < 4; i++) {
      const v = col[p + d[i]];
      if ((v === BLACK || v === WHITE) && b.chainLibs(b.head[p + d[i]], 3) <= 2) return true;
    }
    return false;
  }

  /** Picks the computer's action: { action: 'move'|'resign', move, winrate, lead }. */
  function decide(board, o) {
    const n = board.n, ai = board.toPlay;
    const res = search(board, o);
    const own = res.ownership;
    let sum = 0;
    for (const p of board.points) sum += own[p];
    const lead = (ai === BLACK ? 1 : -1) * (sum - o.komi);
    const filled = (n * n - board.emptyCount) / (n * n);
    const rng = makeRng((o.seed || 1) + 7919);
    let move = res.move, action = 'move';

    if (!o.hint) {
      const oppPassed = board.last === PASS;
      if (o.allowResign !== false && res.playouts >= 200 && filled > 0.3 &&
          res.winrate < 0.05 && lead < -6) {
        action = 'resign';
      } else if (oppPassed && lead > 0.5) {
        move = PASS;
      } else if (move >= 0 && filled > 0.4 && !lowLibNeighbor(board, move) &&
                 Math.abs(own[move]) > (oppPassed ? 0.8 : 0.93)) {
        move = PASS; // nothing useful left to play
      } else if ((o.moveNumber || 0) > n * n * 3) {
        move = PASS;
      }

      if (action === 'move' && move !== PASS && o.noise > 0 && rng() < o.noise) {
        const pool = res.cands.filter(c => Math.abs(own[c.move]) < 0.75 && c.pv > 0.15);
        if (pool.length) {
          const K = Math.max(2, Math.ceil(pool.length * Math.min(0.6, o.noise)));
          move = pool[(rng() * Math.min(K, pool.length)) | 0].move;
        }
      }
    }
    return {
      action, move, lead,
      winrate: res.winrate, playouts: res.playouts, ms: res.ms,
      top: res.cands.slice(0, 3).map(c => c.move),
    };
  }

  /** Ownership map (+1 black … -1 white) from random playouts; used for dead-stone marking. */
  function estimateOwnership(board, playouts, seed) {
    const rng = makeRng(seed || 12345);
    const n = board.n;
    const b = board.clone();
    const own = new Float64Array(board.len);
    const maxMoves = n * n * 2 + 20;
    for (let i = 0; i < playouts; i++) {
      b.copyFrom(board);
      b.passes = 0;
      b.ko = -1;
      b.toPlay = (i & 1) ? BLACK : WHITE;
      b.last = NONE;
      b.playout(rng, maxMoves, null);
      accumulateOwnership(b, own);
    }
    const out = new Float32Array(board.len);
    for (const p of board.points) out[p] = own[p] / playouts;
    return out;
  }

  const api = { search, decide, estimateOwnership, makeRng };
  root.BadukAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
