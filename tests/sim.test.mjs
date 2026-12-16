import test from 'node:test';
import assert from 'node:assert/strict';
import {
  W, H, MAX_BULLETS, MAX_PARTICLES,
  createSim, start, pause, resume, restart, tick,
  consumeEvents, segmentCircleHit, spawnEnemy, spawnParticles,
  activeEntityCount, snapshot,
} from '../src/sim.mjs';

test('seeded determinism: two identical runs produce bit-identical snapshots', () => {
  const run = (seed) => {
    const s = createSim(seed);
    start(s);
    for (let i = 0; i < 300; i++) {
      tick(s, {
        tx: Math.cos(i * 0.05),
        ty: Math.sin(i * 0.05),
        aimX: Math.cos(i * 0.13),
        aimY: Math.sin(i * 0.13),
        fire: i % 8 === 0,
        dash: i === 60 || i === 180,
      });
    }
    return snapshot(s);
  };
  assert.equal(run(1337), run(1337));
  assert.notEqual(run(1337), run(4242));
});

test('state machine transitions cleanly across title -> playing -> paused -> playing -> gameover -> restart', () => {
  const s = createSim(7);
  assert.equal(s.state, 'title');
  start(s);
  assert.equal(s.state, 'playing');
  pause(s);
  assert.equal(s.state, 'paused');
  const frozenTick = s.tickCount;
  tick(s, { tx: 1, fire: true });
  assert.equal(s.tickCount, frozenTick);
  resume(s);
  assert.equal(s.state, 'playing');
  tick(s, { tx: 1 });
  assert.equal(s.tickCount, frozenTick + 1);

  // Force death
  s.player.hp = 1;
  s.player.invuln = 0;
  s.enemies.clear();
  spawnEnemy(s, 'chaser', s.player.x, s.player.y, { telegraph: 0 });
  tick(s, {});
  assert.equal(s.state, 'gameover');

  restart(s, 99);
  assert.equal(s.state, 'playing');
  assert.equal(s.player.hp, 3);
  assert.equal(s.score, 0);
});

test('swept segmentCircleHit catches high-speed bullet tunneling through small target', () => {
  // Bullet travels 300px in a single tick straight across a r=8 target at x=150
  assert.equal(segmentCircleHit(0, 100, 300, 100, 150, 103, 8), true);
  assert.equal(segmentCircleHit(0, 100, 300, 100, 150, 125, 8), false);
});

test('spatial hash broad-phase returns zero false negatives compared to brute force', () => {
  const s = createSim(55);
  start(s);
  s.enemies.clear();
  for (let i = 0; i < 60; i++) {
    spawnEnemy(s, 'chaser', 40 + (i * 47) % (W - 80), 40 + (i * 83) % (H - 80), { telegraph: 0 });
  }
  s.grid.clear();
  for (let i = 0; i < s.enemies.alive; i++) {
    const e = s.enemies.items[i];
    s.grid.insert(i, e.x, e.y, e.r);
  }

  for (let q = 0; q < 40; q++) {
    const x0 = s.rng.range(0, W);
    const y0 = s.rng.range(0, H);
    const x1 = Math.max(0, Math.min(W, x0 + s.rng.range(-120, 120)));
    const y1 = Math.max(0, Math.min(H, y0 + s.rng.range(-120, 120)));
    const found = new Set(s.grid.querySegment(x0, y0, x1, y1, 4));

    for (let i = 0; i < s.enemies.alive; i++) {
      const e = s.enemies.items[i];
      if (segmentCircleHit(x0, y0, x1, y1, e.x, e.y, e.r + 4)) {
        assert.equal(found.has(i), true, `spatial hash missed enemy ${i}`);
      }
    }
  }
});

test('object pools enforce capacity cap and recycle slots cleanly', () => {
  const s = createSim(11);
  start(s);
  spawnParticles(s, W / 2, H / 2, MAX_PARTICLES + 100, 0);
  assert.equal(s.particles.alive, MAX_PARTICLES);
  for (let i = 0; i < 60; i++) tick(s, {});
  assert.ok(s.particles.alive < MAX_PARTICLES);

  for (let i = 0; i < MAX_BULLETS + 20; i++) s.bullets.spawn();
  assert.equal(s.bullets.alive, MAX_BULLETS);
});

test('wall ricochet bounces player bullets and increases damage to 1.5x', () => {
  const s = createSim(21);
  start(s);
  s.enemies.clear();
  s.player.x = W - 48;
  s.player.y = H / 2;
  tick(s, { aimX: 1, aimY: 0, fire: true });
  assert.equal(s.bullets.alive, 1);

  let ricocheted = consumeEvents(s).some((ev) => ev.type === 'ricochet');
  for (let i = 0; i < 10 && !ricocheted; i++) {
    tick(s, {});
    for (const ev of consumeEvents(s)) {
      if (ev.type === 'ricochet') ricocheted = true;
    }
  }
  assert.equal(ricocheted, true);
  assert.equal(s.bullets.items[0].bounces, 1);
  assert.equal(s.bullets.items[0].dmg, 1.5);
  assert.ok(s.bullets.items[0].vx < 0);
});

test('wave progression spawns next wave after clearing all enemies and combo climbs then decays', () => {
  const s = createSim(33);
  start(s);
  assert.equal(s.wave, 1);
  s.enemies.clear();
  // Place a 1-HP chaser directly in front of player and shoot it
  const e = spawnEnemy(s, 'chaser', s.player.x + 60, s.player.y, { mini: true, telegraph: 0 });
  e.hp = 1;
  tick(s, { aimX: 1, aimY: 0, fire: true });
  for (let i = 0; i < 15; i++) tick(s, {});
  assert.equal(s.kills, 1);
  assert.equal(s.combo, 1);
  assert.ok(s.score > 0);

  // Wait for wave break -> wave 2
  for (let i = 0; i < 80; i++) tick(s, {});
  assert.equal(s.wave, 2);
  assert.ok(s.enemies.alive > 0);

  // Wait for combo decay
  for (let i = 0; i < 200; i++) tick(s, {});
  assert.equal(s.combo, 0);
});

test('regression: gameover event fires strictly once and never loops on post-death ticks', () => {
  const s = createSim(88);
  start(s);
  consumeEvents(s);
  s.player.hp = 1;
  s.player.invuln = 0;
  s.enemies.clear();
  spawnEnemy(s, 'chaser', s.player.x, s.player.y, { telegraph: 0 });

  let gameOverCount = 0;
  tick(s, {});
  assert.equal(s.state, 'gameover');
  for (const ev of consumeEvents(s)) {
    if (ev.type === 'gameover') gameOverCount++;
  }
  assert.equal(gameOverCount, 1);

  // Simulate 120 more frames on the Game Over screen (2 full seconds @ 60fps)
  for (let i = 0; i < 120; i++) {
    tick(s, {});
    const evs = consumeEvents(s);
    assert.equal(evs.length, 0, `unexpected event on gameover frame ${i}: ${JSON.stringify(evs)}`);
  }
  assert.equal(gameOverCount, 1);
});

test('perf gate: 5,000 fixed-step ticks with 250+ active entities finish under 250ms', () => {
  const s = createSim(9001);
  start(s);
  s.player.invuln = 999; // keep sim alive across 5,000 ticks
  for (let i = 0; i < 40; i++) {
    spawnEnemy(s, i % 3 === 0 ? 'orbiter' : 'chaser', 60 + (i * 21) % (W - 120), 60 + (i * 37) % (H - 120), {
      telegraph: 0,
    });
  }
  spawnParticles(s, W / 2, H / 2, 230, 1, 30, 120, 999);
  assert.ok(activeEntityCount(s) >= 250, `expected >=250 entities, got ${activeEntityCount(s)}`);

  let peak = activeEntityCount(s);
  const t0 = performance.now();
  for (let i = 0; i < 5000; i++) {
    s.player.invuln = 999;
    tick(s, {
      tx: Math.cos(i * 0.03),
      ty: Math.sin(i * 0.04),
      aimX: Math.cos(i * 0.11),
      aimY: Math.sin(i * 0.11),
      fire: i % 8 === 0,
    });
    if (s.particles.alive < 210) spawnParticles(s, W / 2, H / 2, 30, 1, 30, 120, 999);
    const cnt = activeEntityCount(s);
    if (cnt > peak) peak = cnt;
  }
  const elapsedMs = performance.now() - t0;
  console.log(`  perf: 5,000 ticks @ peak ${peak} active entities in ${elapsedMs.toFixed(1)}ms`);
  assert.ok(elapsedMs < 250, `perf gate exceeded: ${elapsedMs.toFixed(1)}ms >= 250ms`);
});
