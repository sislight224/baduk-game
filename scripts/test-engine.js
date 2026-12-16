/* Rule tests + AI benchmark: `npm test` */
const path = require('path');
const B = require(path.join(__dirname, '..', 'src', 'engine.js'));
const AI = require(path.join(__dirname, '..', 'src', 'ai.js'));
const { Board, Game, BLACK, WHITE, EMPTY, PASS, scoreArea } = B;

let failed = 0;
function check(name, cond) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name); failed++; }
}

/** Build a board from an ASCII diagram ('X' black, 'O' white, '.' empty). */
function fromAscii(rows, toPlay) {
  const n = rows.length;
  const b = new Board(n);
  rows.forEach((r, y) => {
    [...r.replace(/ /g, '')].forEach((ch, x) => {
      if (ch === 'X' || ch === 'O') { b.toPlay = ch === 'X' ? BLACK : WHITE; b.play(b.idx(x, y)); }
    });
  });
  b.toPlay = toPlay; b.last = B.NONE; b.ko = -1;
  return b;
}

console.log('Rules');
{
  // single stone capture
  const b = fromAscii([
    '.X...',
    'XO...',
    '.X...',
    '.....',
    '.....'], BLACK);
  const cap = b.play(b.idx(2, 1));
  check('captures single stone', cap === 1 && b.color[b.idx(1, 1)] === EMPTY);
  check('capture count recorded', b.caps[BLACK] === 1);
}
{
  // suicide is illegal
  const b = fromAscii([
    '.X...',
    'X....',
    '.....',
    '.....',
    '.....'], WHITE);
  check('suicide illegal', !b.isLegal(b.idx(0, 0), WHITE));
  check('filling own eye legal', b.isLegal(b.idx(0, 0), BLACK));
}
{
  // ko
  const b = fromAscii([
    '.XO..',
    'XO.O.',
    '.XO..',
    '.....',
    '.....'], BLACK);
  const ok = b.isLegal(b.idx(2, 1), BLACK);
  const cap = b.play(b.idx(2, 1)); // X captures O at (1,1)
  check('ko capture legal', ok && cap === 1);
  check('immediate ko recapture illegal', !b.isLegal(b.idx(1, 1), WHITE) && b.illegalReason(b.idx(1, 1), WHITE) === 'ko');
  b.play(b.idx(4, 4)); // white elsewhere
  b.play(b.idx(4, 3)); // black elsewhere
  check('ko recapture legal after a tenuki', b.isLegal(b.idx(1, 1), WHITE));
}
{
  // capturing a big group via merge
  const b = fromAscii([
    'OOX..',
    'XXX..',
    '.....',
    '.....',
    '.....'], BLACK);
  check('group in atari captured', b.chainLibs(b.head[b.idx(0, 0)], 5) === 0 || b.color[b.idx(0, 0)] === EMPTY);
}
{
  const b = fromAscii([
    '.O.X.',
    'OO.XX',
    '..X..',
    'XXX..',
    '.....'], WHITE);
  // white plays (2,0): white chain has libs (2,1),(0,2),(1,2)? verify pseudo-libs vs real
  b.play(b.idx(2, 1));
  const h = b.head[b.idx(1, 1)];
  check('chain merge liberties', b.chainLibs(h, 10) === 4);
  check('stone count merged', b.count[h] === 4);
}
{
  // scoring
  const b = fromAscii([
    '..XO.',
    '..XO.',
    '..XO.',
    '..XO.',
    '..XO.'], BLACK);
  const s = scoreArea(b, null, 0.5);
  check('area score black=15', s.black === 15);
  check('area score white=10.5', s.white === 10.5);
}
{
  // undo
  const g = new Game(9, 6.5, 0);
  g.play(g.board.idx(4, 4));
  g.play(g.board.idx(3, 3));
  g.undo();
  check('undo restores turn', g.toPlay === WHITE && g.board.color[g.board.idx(3, 3)] === EMPTY);
  const g2 = new Game(19, 0.5, 4);
  check('handicap 4 stones, white to play', g2.setup.length === 4 && g2.toPlay === WHITE);
}

console.log('\nRandom-game consistency (chain invariants)');
{
  const rng = AI.makeRng(42);
  let bad = 0;
  for (let gme = 0; gme < 200; gme++) {
    const b = new Board(9);
    b.playout(rng, 300, null);
    // verify pseudo-libs: chain dead (0 libs) never left on board
    for (const p of b.points) {
      const v = b.color[p];
      if (v === BLACK || v === WHITE) {
        if (b.chainLibs(b.head[p], 1) === 0) bad++;
      }
    }
    // verify empty list
    let empties = 0;
    for (const p of b.points) if (b.color[p] === EMPTY) empties++;
    if (empties !== b.emptyCount) bad++;
  }
  check('200 random games keep valid state', bad === 0);
}

console.log('\nBenchmark');
for (const n of [9, 13, 19]) {
  const board = new Board(n);
  const rng = AI.makeRng(7);
  const b = board.clone();
  const t0 = Date.now();
  let k = 0;
  while (Date.now() - t0 < 1000) { b.copyFrom(board); b.playout(rng, n * n * 2 + 20, null); k++; }
  console.log(`  ${n}x${n}: ${k} playouts/sec (raw)`);
}
for (const n of [9, 13, 19]) {
  const g = new Game(n, 6.5, 0);
  const r = AI.decide(g.board, { komi: 6.5, playouts: n === 9 ? 10000 : 6000, maxMs: 8000, expandAt: n === 9 ? 2 : n === 13 ? 4 : 8, seed: 3 });
  console.log(`  ${n}x${n} search: ${r.playouts} playouts in ${r.ms} ms, move (${g.board.xOf(r.move)},${g.board.yOf(r.move)}) wr ${r.winrate.toFixed(2)}`);
}

console.log('\nStrength check: level-ish AI (2000) vs weak AI (60, noisy) on 9x9');
{
  let strongWins = 0;
  const games = 4;
  for (let i = 0; i < games; i++) {
    const g = new Game(9, 6.5, 0);
    const strongColor = i % 2 ? BLACK : WHITE;
    let guard = 0;
    while (g.board.passes < 2 && guard++ < 250) {
      const strong = g.toPlay === strongColor;
      const r = AI.decide(g.board, {
        komi: 6.5, playouts: strong ? 2000 : 60, maxMs: 3000, noise: strong ? 0 : 0.5,
        seed: i * 1000 + guard, moveNumber: g.moves.length, allowResign: true,
      });
      if (r.action === 'resign') { g.resigned = g.toPlay; break; }
      g.play(r.move);
    }
    let winner;
    if (g.resigned) winner = 3 - g.resigned;
    else {
      const own = AI.estimateOwnership(g.board, 400, 9);
      const dead = new Uint8Array(g.board.len);
      for (const p of g.board.points) {
        const v = g.board.color[p];
        if ((v === BLACK && own[p] < -0.3) || (v === WHITE && own[p] > 0.3)) dead[p] = 1;
      }
      winner = scoreArea(g.board, dead, 6.5).winner;
    }
    if (winner === strongColor) strongWins++;
    console.log(`  game ${i + 1}: ${g.moves.length} moves, ${g.resigned ? 'resignation' : 'counted'}, strong ${winner === strongColor ? 'won' : 'lost'}`);
  }
  check('stronger AI wins most games', strongWins >= 3);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
