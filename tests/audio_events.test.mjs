import test from 'node:test';
import assert from 'node:assert/strict';
import { W, H, createSim, start, restart, tick, consumeEvents, spawnEnemy } from '../src/sim.mjs';
import { dispatchEvents } from '../src/audio.mjs';

function createMockAudio() {
  const calls = [];
  const rec = (name) => (...args) => calls.push({ name, args });
  return {
    calls,
    shoot: rec('shoot'),
    ricochet: rec('ricochet'),
    hit: rec('hit'),
    kill: rec('kill'),
    dash: rec('dash'),
    wave: rec('wave'),
    playerHit: rec('playerHit'),
    gameover: rec('gameover'),
  };
}

test('Layer 3 audio dispatcher fires gameover strictly once across 120 post-death frames', () => {
  const sim = createSim(777);
  const audio = createMockAudio();
  const fx = { flash: 0, hitstop: 0 };

  start(sim);
  // Drain initial wave event
  dispatchEvents(consumeEvents(sim), audio, fx);
  assert.equal(audio.calls.filter((c) => c.name === 'wave').length, 1);

  sim.player.hp = 1;
  sim.player.invuln = 0;
  sim.enemies.clear();
  spawnEnemy(sim, 'chaser', sim.player.x, sim.player.y, { telegraph: 0 });

  let gameOverCallbacks = 0;
  for (let frame = 0; frame < 121; frame++) {
    tick(sim, {});
    dispatchEvents(consumeEvents(sim), audio, fx, () => { gameOverCallbacks++; });
  }

  assert.equal(sim.state, 'gameover');
  assert.equal(audio.calls.filter((c) => c.name === 'gameover').length, 1);
  assert.equal(gameOverCallbacks, 1);

  // Restarting clears state cleanly and allows subsequent events to fire
  restart(sim, 888);
  dispatchEvents(consumeEvents(sim), audio, fx);
  assert.equal(audio.calls.filter((c) => c.name === 'wave').length, 2);
});

test('Layer 3 dispatcher triggers shoot, dash, ricochet, kill SFX + hitstop/flash juice', () => {
  const sim = createSim(123);
  const audio = createMockAudio();
  const fx = { flash: 0, hitstop: 0 };

  start(sim);
  consumeEvents(sim);
  sim.enemies.clear();
  sim.player.x = W - 48;
  sim.player.y = H / 2;

  // Fire right toward wall + dash
  tick(sim, { aimX: 1, aimY: 0, fire: true, dash: true });
  dispatchEvents(consumeEvents(sim), audio, fx);

  for (let i = 0; i < 8; i++) {
    tick(sim, {});
    dispatchEvents(consumeEvents(sim), audio, fx);
  }

  // Place a 1-HP enemy directly in front of player and destroy it
  sim.player.x = W / 2;
  sim.player.y = H / 2;
  sim.player.fireCd = 0;
  const e = spawnEnemy(sim, 'chaser', sim.player.x + 55, sim.player.y, { mini: true, telegraph: 0 });
  e.hp = 1;
  tick(sim, { aimX: 1, aimY: 0, fire: true });
  dispatchEvents(consumeEvents(sim), audio, fx);
  for (let i = 0; i < 12; i++) {
    tick(sim, {});
    dispatchEvents(consumeEvents(sim), audio, fx);
  }

  const names = new Set(audio.calls.map((c) => c.name));
  assert.equal(names.has('shoot'), true);
  assert.equal(names.has('dash'), true);
  assert.equal(names.has('ricochet'), true);
  assert.equal(names.has('kill'), true);
  assert.ok(fx.hitstop > 0, 'expected kill hitstop juice');
  assert.ok(fx.flash > 0, 'expected kill flash juice');
});
