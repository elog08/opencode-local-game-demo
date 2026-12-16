// src/audio.mjs — Procedural Web Audio API SFX + pure event dispatcher.
// Zero external audio files. All SFX are edge-triggered via dispatchEvents().

const COMBO_SCALE = [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0];

export function createAudio() {
  let ac = null;
  let noiseBuf = null;
  let muted = false;

  function ensureContext() {
    if (muted) return null;
    if (!ac) {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) return null;
      ac = new Ctx();
      noiseBuf = ac.createBuffer(1, (ac.sampleRate * 0.5) | 0, ac.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }

  function tone(freq, dur, type, vol, endFreq = freq * 0.5, delay = 0) {
    const a = ensureContext();
    if (!a) return;
    const t = a.currentTime + delay;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function noise(dur, vol, cutoff, delay = 0) {
    const a = ensureContext();
    if (!a || !noiseBuf) return;
    const t = a.currentTime + delay;
    const src = a.createBufferSource();
    src.buffer = noiseBuf;
    const filter = a.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    const gain = a.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(a.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  return {
    unlock() { ensureContext(); },
    toggleMute() { muted = !muted; return muted; },
    isMuted() { return muted; },
    shoot() {
      tone(760, 0.075, 'square', 0.07, 310);
    },
    ricochet(bounces = 1) {
      const f = bounces > 1 ? 1680 : 1280;
      tone(f, 0.08, 'triangle', 0.09, f * 1.35);
    },
    hit() {
      tone(240, 0.08, 'sawtooth', 0.09, 130);
    },
    kill(combo = 1, ricochet = false) {
      const mult = COMBO_SCALE[Math.min(COMBO_SCALE.length - 1, Math.max(0, combo - 1))];
      noise(0.18, 0.14, 1100);
      tone(220 * mult, 0.16, 'triangle', 0.12, 110 * mult);
      if (ricochet) tone(880 * mult, 0.12, 'sine', 0.08, 1320 * mult, 0.03);
    },
    dash() {
      tone(260, 0.14, 'sine', 0.11, 780);
      noise(0.1, 0.06, 1800);
    },
    wave() {
      tone(440, 0.11, 'triangle', 0.09, 440, 0);
      tone(554.37, 0.11, 'triangle', 0.09, 554.37, 0.08);
      tone(659.25, 0.18, 'triangle', 0.1, 659.25, 0.16);
    },
    playerHit() {
      noise(0.24, 0.2, 650);
      tone(170, 0.22, 'sawtooth', 0.14, 70);
    },
    gameover() {
      // One-shot descending arcade synth chord (never loops!)
      tone(392, 0.22, 'sawtooth', 0.11, 370, 0);
      tone(311.13, 0.24, 'sawtooth', 0.11, 293.66, 0.18);
      tone(233.08, 0.55, 'sawtooth', 0.12, 110, 0.36);
      noise(0.45, 0.12, 420, 0.05);
    },
  };
}

export function dispatchEvents(events, audio, fx, onGameOver = null) {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.type === 'shoot') {
      audio.shoot();
    } else if (ev.type === 'ricochet') {
      audio.ricochet(ev.bounces || 1);
    } else if (ev.type === 'hit') {
      audio.hit();
      fx.flash = Math.max(fx.flash, 0.14);
    } else if (ev.type === 'kill') {
      audio.kill(ev.combo || 1, Boolean(ev.ricochet));
      fx.hitstop = Math.max(fx.hitstop, ev.enemyType === 'splitter' ? 0.045 : 0.025);
      fx.flash = Math.max(fx.flash, ev.ricochet ? 0.32 : 0.2);
    } else if (ev.type === 'dash') {
      audio.dash();
    } else if (ev.type === 'wave') {
      audio.wave();
    } else if (ev.type === 'playerHit') {
      audio.playerHit();
      fx.hitstop = Math.max(fx.hitstop, 0.05);
      fx.flash = Math.max(fx.flash, 0.45);
    } else if (ev.type === 'gameover') {
      audio.gameover();
      fx.hitstop = Math.max(fx.hitstop, 0.06);
      fx.flash = Math.max(fx.flash, 0.55);
      if (onGameOver) onGameOver(ev);
    }
  }
}
