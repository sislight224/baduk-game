/* Runs the AI off the UI thread. */
importScripts('engine.js', 'ai.js');

self.onmessage = (e) => {
  const m = e.data;
  try {
    const board = Baduk.Board.fromHistory(m.size, m.setup, m.moves);
    if (m.type === 'move' || m.type === 'hint') {
      const r = BadukAI.decide(board, m.opts);
      self.postMessage({ id: m.id, ok: true, result: r });
    } else if (m.type === 'estimate') {
      const own = BadukAI.estimateOwnership(board, m.opts.playouts, m.opts.seed);
      self.postMessage({ id: m.id, ok: true, result: { ownership: Array.from(own) } });
    }
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String(err && err.stack || err) });
  }
};
