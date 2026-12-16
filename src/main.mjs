// src/main.mjs — Layer 3 fixed-timestep loop, controls, juice & edge-triggered Web Audio.
import { DT, W, H, createSim, start, pause, resume, restart, tick, consumeEvents } from './sim.mjs';
import { createRenderer } from './render.mjs';
import { createAudio, dispatchEvents } from './audio.mjs';

const canvas = document.getElementById('game');
const renderer = createRenderer(canvas);
const audio = createAudio();
const randomSeed = () => (Math.random() * 0x7fffffff) | 0;

let sim = createSim(randomSeed());
let high = 0;
try { high = Number(localStorage.getItem('orbital-ricochet-high') || 0); } catch { /* ignore */ }

const keys = new Set();
let dashQueued = false;
let mouseDown = false;
let mouseX = W / 2;
let mouseY = H * 0.25;
let acc = 0;

const fx = { fps: 60, high, flash: 0, hitstop: 0, muted: false };

function saveHighScore(score) {
  if (score > high) {
    high = score;
    fx.high = high;
    try { localStorage.setItem('orbital-ricochet-high', String(high)); } catch { /* ignore */ }
  }
}

function startFresh() {
  audio.unlock();
  restart(sim, randomSeed());
  acc = 0;
  fx.hitstop = 0;
  fx.flash = 0;
}

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  keys.add(k);
  if (e.repeat) return;
  audio.unlock();

  if (k === 'm') {
    fx.muted = audio.toggleMute();
  } else if (k === 'p') {
    if (sim.state === 'playing') pause(sim);
    else if (sim.state === 'paused') resume(sim);
  } else if (k === 'r') {
    startFresh();
  } else if (k === 'enter') {
    if (sim.state === 'title') start(sim);
    else if (sim.state === 'gameover') startFresh();
  } else if (k === ' ') {
    if (sim.state === 'title') start(sim);
    else if (sim.state === 'gameover') startFresh();
    else if (sim.state === 'playing') dashQueued = true;
  }
});

addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); mouseDown = false; pause(sim); });
addEventListener('resize', () => renderer.resize());

canvas.addEventListener('mousemove', (e) => {
  const w = renderer.toWorld(e.clientX, e.clientY);
  mouseX = w.x;
  mouseY = w.y;
});
canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  mouseDown = true;
  audio.unlock();
  if (sim.state === 'title') start(sim);
  else if (sim.state === 'gameover') startFresh();
});
addEventListener('mouseup', () => { mouseDown = false; });

const input = {};
function sampleInput() {
  input.tx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  input.ty = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  input.aimX = mouseX - sim.player.x;
  input.aimY = mouseY - sim.player.y;
  input.fire = mouseDown;
  input.dash = dashQueued;
  dashQueued = false;
}

let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
  last = now;
  fx.fps += (1 / Math.max(dt, 1e-4) - fx.fps) * 0.08;

  if (fx.hitstop > 0) {
    fx.hitstop = Math.max(0, fx.hitstop - dt);
  } else {
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      sampleInput();
      tick(sim, input);
      const events = consumeEvents(sim);
      if (events.length > 0) {
        dispatchEvents(events, audio, fx, () => saveHighScore(sim.score));
      }
      acc -= DT;
      steps++;
    }
    if (steps === 5) acc = 0;
  }

  fx.flash = Math.max(0, fx.flash - dt * 3.4);
  fx.high = Math.max(high, sim.score);
  renderer.draw(sim, fx);
}

requestAnimationFrame(frame);
