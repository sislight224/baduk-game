/* Baduk Buddies — 50 computer levels. */
(function (root) {
  'use strict';

  const CHARACTERS = [
    { name: 'Pebble',   emoji: '🐣', color: '#ffd23f', quote: 'Just hatched! Where do the stones go again?' },
    { name: 'Mochi',    emoji: '🐱', color: '#ffb4c8', quote: 'I like corners. They are cozy.' },
    { name: 'Kappa',    emoji: '🐸', color: '#7fdc8a', quote: 'Ribbit! I can count to two eyes.' },
    { name: 'Bao',      emoji: '🐼', color: '#c9d3e6', quote: 'Slow and steady keeps the territory.' },
    { name: 'Hoot',     emoji: '🦉', color: '#d6a86b', quote: 'Hoo reads ladders? I do.' },
    { name: 'Kitsune',  emoji: '🦊', color: '#ff9f5a', quote: 'A little trick here, a little trap there…' },
    { name: 'Tora',     emoji: '🐯', color: '#ffbd45', quote: 'Fight me in the center!' },
    { name: 'Shell',    emoji: '🐢', color: '#8fd6c4', quote: 'Thick shape never dies.' },
    { name: 'Ryu',      emoji: '🐲', color: '#6fd0a0', quote: 'Your groups look… delicious.' },
    { name: 'The Sage', emoji: '🧙', color: '#b79cff', quote: 'Ten thousand games. One more.' },
  ];

  const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

  const BANDS = [
    { size: 9,  from: 1,  to: 20, title: '9×9 Meadow',  icon: '🌼', p0: 40,   p1: 20000, noise: 0.5,  np: 1.6, maxMs: 3000, expandAt: 2 },
    { size: 13, from: 21, to: 35, title: '13×13 Forest', icon: '🌲', p0: 900,  p1: 20000, noise: 0.24, np: 1.6, maxMs: 4500, expandAt: 4 },
    { size: 19, from: 36, to: 50, title: '19×19 Summit', icon: '🏔️', p0: 1500, p1: 15000, noise: 0.14, np: 2.0, maxMs: 7000, expandAt: 8 },
  ];

  const LEVELS = [];
  for (const band of BANDS) {
    for (let L = band.from; L <= band.to; L++) {
      const t = (L - band.from) / (band.to - band.from);
      const ch = CHARACTERS[Math.floor((L - 1) / 5)];
      LEVELS.push({
        id: L,
        size: band.size,
        band: band.title,
        playouts: Math.round(band.p0 * Math.pow(band.p1 / band.p0, t)),
        noise: +(band.noise * Math.pow(1 - t, band.np)).toFixed(3),
        maxMs: band.maxMs,
        expandAt: band.expandAt,
        komi: 6.5,
        character: ch,
        title: `${ch.name} ${ROMAN[(L - 1) % 5]}`,
        difficulty: (L - 1) / 49, // 0..1, for the UI meter
      });
    }
  }

  root.BadukLevels = { LEVELS, BANDS, CHARACTERS };
})(typeof self !== 'undefined' ? self : globalThis);
