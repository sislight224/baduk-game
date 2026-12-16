/* Baduk Buddies — tiny synthesized sound effects (no audio files needed). */
(function (root) {
  'use strict';
  let ctx = null;
  let enabled = true;

  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, slide = 0 } = {}) {
    const c = ac();
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, { vol = 0.3, at = 0, freq = 2500, q = 1.2 } = {}) {
    const c = ac();
    const t = c.currentTime + at;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
  }

  const S = {
    setEnabled(v) { enabled = !!v; },
    stone() {
      if (!enabled) return;
      noise(0.05, { vol: 0.55, freq: 2200, q: 0.9 });
      tone(190, 0.09, { vol: 0.25, slide: 0.6 });
    },
    capture(n) {
      if (!enabled) return;
      const k = Math.min(n, 6);
      for (let i = 0; i < k; i++) tone(520 + i * 90, 0.08, { type: 'triangle', vol: 0.16, at: 0.06 + i * 0.05, slide: 1.6 });
    },
    click() { if (enabled) tone(660, 0.06, { type: 'triangle', vol: 0.12, slide: 1.3 }); },
    pass() {
      if (!enabled) return;
      tone(440, 0.12, { vol: 0.12 });
      tone(330, 0.16, { vol: 0.12, at: 0.1 });
    },
    error() { if (enabled) tone(180, 0.16, { type: 'square', vol: 0.06, slide: 0.8 }); },
    hint() {
      if (!enabled) return;
      tone(880, 0.1, { type: 'triangle', vol: 0.1 });
      tone(1320, 0.14, { type: 'triangle', vol: 0.08, at: 0.08 });
    },
    win() {
      if (!enabled) return;
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.18, at: i * 0.11 }));
      tone(1568, 0.4, { type: 'sine', vol: 0.1, at: 0.48 });
    },
    lose() {
      if (!enabled) return;
      [392, 330, 262].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.15, at: i * 0.16, slide: 0.97 }));
    },
    star(i) { if (enabled) tone(880 + i * 220, 0.18, { type: 'triangle', vol: 0.14 }); },
  };
  root.Sound = S;
})(window);
