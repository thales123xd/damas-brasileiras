/* Damas Brasil — efeitos sonoros sintetizados (sem arquivos externos). */
(function (root) {
  'use strict';

  let ctx = null;
  let enabled = true;

  function ensureCtx() {
    if (!enabled) return null;
    try {
      if (!ctx) {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function tone(ac, opt) {
    const t0 = ac.currentTime + (opt.delay || 0);
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = opt.type || 'sine';
    osc.frequency.setValueAtTime(opt.freq, t0);
    if (opt.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opt.to), t0 + opt.dur);
    const vol = opt.vol == null ? 0.12 : opt.vol;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.012, opt.dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opt.dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + opt.dur + 0.03);
  }

  function noise(ac, opt) {
    const dur = opt.dur || 0.05;
    const t0 = ac.currentTime + (opt.delay || 0);
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opt.cutoff || 1400;
    const gain = ac.createGain();
    gain.gain.value = opt.vol == null ? 0.1 : opt.vol;
    src.connect(filter); filter.connect(gain); gain.connect(ac.destination);
    src.start(t0);
  }

  const SOUNDS = {
    select: function (ac) {
      tone(ac, { freq: 620, to: 560, dur: 0.045, type: 'sine', vol: 0.055 });
    },
    move: function (ac) {
      tone(ac, { freq: 230, to: 135, dur: 0.085, type: 'triangle', vol: 0.18 });
      noise(ac, { dur: 0.035, vol: 0.07, cutoff: 1800 });
    },
    capture: function (ac) {
      tone(ac, { freq: 200, to: 105, dur: 0.09, type: 'triangle', vol: 0.2 });
      noise(ac, { dur: 0.045, vol: 0.1, cutoff: 1600 });
      tone(ac, { freq: 160, to: 80, dur: 0.11, type: 'triangle', vol: 0.18, delay: 0.1 });
      noise(ac, { dur: 0.04, vol: 0.08, cutoff: 1200, delay: 0.1 });
    },
    promote: function (ac) {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(ac, { freq: f, dur: 0.22, type: 'sine', vol: 0.11, delay: i * 0.07 });
      });
    },
    undo: function (ac) {
      tone(ac, { freq: 420, to: 240, dur: 0.1, type: 'sine', vol: 0.08 });
    },
    win: function (ac) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
        tone(ac, { freq: f, dur: 0.34, type: 'triangle', vol: 0.13, delay: i * 0.105 });
      });
      tone(ac, { freq: 261.63, dur: 0.7, type: 'sine', vol: 0.08, delay: 0.1 });
    },
    lose: function (ac) {
      [392, 349.23, 293.66, 246.94].forEach(function (f, i) {
        tone(ac, { freq: f, dur: 0.3, type: 'triangle', vol: 0.1, delay: i * 0.13 });
      });
    },
    draw: function (ac) {
      tone(ac, { freq: 440, dur: 0.22, type: 'sine', vol: 0.1 });
      tone(ac, { freq: 440, dur: 0.28, type: 'sine', vol: 0.1, delay: 0.2 });
    },
    illegal: function (ac) {
      tone(ac, { freq: 150, to: 110, dur: 0.14, type: 'square', vol: 0.055 });
    },
    notify: function (ac) {
      tone(ac, { freq: 880, dur: 0.1, type: 'sine', vol: 0.09 });
      tone(ac, { freq: 1174.66, dur: 0.16, type: 'sine', vol: 0.09, delay: 0.09 });
    },
    tick: function (ac) {
      tone(ac, { freq: 900, dur: 0.035, type: 'sine', vol: 0.05 });
    }
  };

  const Sound = {
    init: function () {
      if (enabled) ensureCtx();
    },
    setEnabled: function (value) {
      enabled = !!value;
      if (enabled) ensureCtx();
    },
    isEnabled: function () { return enabled; },
    play: function (name) {
      if (!enabled) return;
      const ac = ensureCtx();
      if (!ac) return;
      const fn = SOUNDS[name];
      if (!fn) return;
      try { fn(ac); } catch (e) { /* áudio nunca deve interromper o jogo */ }
    }
  };

  root.DamasSound = Sound;
})(typeof globalThis !== 'undefined' ? globalThis : this);
