// src/sim.mjs — Pure deterministic simulation engine for Orbital Ricochet.
// Zero DOM / Canvas / Audio imports. Fixed 1/60s timestep, seeded PRNG,
// swept segment-circle collision, O(1)-clear spatial hash, pre-allocated pools,
// and an edge-triggered event queue that never loops on static states.

export const DT = 1 / 60;
export const W = 960;
export const H = 600;

export const MAX_BULLETS = 128;
export const MAX_ENEMY_BOLTS = 96;
export const MAX_ENEMIES = 128;
export const MAX_PARTICLES = 384;
export const MAX_POPUPS = 48;

export const PLAYER_RADIUS = 13;
export const PLAYER_MAX_HP = 3;
export const DASH_COOLDOWN = 1.1;
export const DASH_DURATION = 0.14;
export const FIRE_COOLDOWN = 0.125;
export const BULLET_SPEED = 740;
export const MAX_BOUNCES = 2;
export const SPAWN_TELEGRAPH = 0.65;
export const COMBO_TIMEOUT = 3.2;

const TAU = Math.PI * 2;
const CELL_SIZE = 64;
const GRID_COLS = Math.ceil(W / CELL_SIZE);
const GRID_ROWS = Math.ceil(H / CELL_SIZE);

export function createRng(seed = 1) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    getState: () => s,
  };
}

export function segmentCircleHit(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 1e-9 ? ((cx - x0) * dx + (cy - y0) * dy) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = x0 + dx * t;
  const py = y0 + dy * t;
  const ex = cx - px;
  const ey = cy - py;
  return ex * ex + ey * ey <= r * r;
}

export class Pool {
  constructor(capacity, factory) {
    this.cap = capacity;
    this.items = Array.from({ length: capacity }, factory);
    this.alive = 0;
  }

  spawn() {
    if (this.alive >= this.cap) return null;
    return this.items[this.alive++];
  }

  removeAt(index) {
    const last = --this.alive;
    if (index !== last) {
      const tmp = this.items[index];
      this.items[index] = this.items[last];
      this.items[last] = tmp;
    }
  }

  clear() {
    this.alive = 0;
  }
}

export class SpatialGrid {
  constructor(cols = GRID_COLS, rows = GRID_ROWS, cellSize = CELL_SIZE) {
    this.cols = cols;
    this.rows = rows;
    this.cellSize = cellSize;
    const total = cols * rows;
    this.cells = Array.from({ length: total }, () => []);
    this.stamps = new Uint32Array(total);
    this.epoch = 1;
    this.seen = new Uint32Array(MAX_ENEMIES + 4);
    this.queryEpoch = 1;
    this.result = [];
  }

  clear() {
    this.epoch++;
    if (this.epoch === 0xffffffff) {
      this.stamps.fill(0);
      this.epoch = 1;
    }
  }

  insert(index, x, y, r) {
    const inv = 1 / this.cellSize;
    const c0 = Math.max(0, Math.floor((x - r) * inv));
    const c1 = Math.min(this.cols - 1, Math.floor((x + r) * inv));
    const r0 = Math.max(0, Math.floor((y - r) * inv));
    const r1 = Math.min(this.rows - 1, Math.floor((y + r) * inv));
    for (let gy = r0; gy <= r1; gy++) {
      const rowOff = gy * this.cols;
      for (let gx = c0; gx <= c1; gx++) {
        const ci = rowOff + gx;
        if (this.stamps[ci] !== this.epoch) {
          this.stamps[ci] = this.epoch;
          this.cells[ci].length = 0;
        }
        this.cells[ci].push(index);
      }
    }
  }

  querySegment(x0, y0, x1, y1, r) {
    const inv = 1 / this.cellSize;
    const minX = Math.min(x0, x1) - r;
    const maxX = Math.max(x0, x1) + r;
    const minY = Math.min(y0, y1) - r;
    const maxY = Math.max(y0, y1) + r;
    const c0 = Math.max(0, Math.floor(minX * inv));
    const c1 = Math.min(this.cols - 1, Math.floor(maxX * inv));
    const r0 = Math.max(0, Math.floor(minY * inv));
    const r1 = Math.min(this.rows - 1, Math.floor(maxY * inv));

    const out = this.result;
    out.length = 0;
    this.queryEpoch++;
    if (this.queryEpoch === 0xffffffff) {
      this.seen.fill(0);
      this.queryEpoch = 1;
    }
    const qe = this.queryEpoch;
    for (let gy = r0; gy <= r1; gy++) {
      const rowOff = gy * this.cols;
      for (let gx = c0; gx <= c1; gx++) {
        const ci = rowOff + gx;
        if (this.stamps[ci] !== this.epoch) continue;
        const bucket = this.cells[ci];
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (this.seen[idx] !== qe) {
            this.seen[idx] = qe;
            out.push(idx);
          }
        }
      }
    }
    return out;
  }
}

const makeBullet = () => ({
  x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, r: 4, life: 0, bounces: 0, dmg: 1,
});
const makeBolt = () => ({
  x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, r: 4.5, life: 0,
});
const makeEnemy = () => ({
  type: 'chaser', x: 0, y: 0, vx: 0, vy: 0, r: 14, hp: 1, maxHp: 1,
  ang: 0, orbitDir: 1, fireCd: 1.5, flash: 0, spawnTimer: 0, mini: false,
});
const makeParticle = () => ({
  x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.4, size: 2.5, color: 0, drag: 0.93,
});
const makePopup = () => ({
  x: 0, y: 0, vy: -38, text: '', color: 0, life: 0, maxLife: 0.85,
});

export function createSim(seed = 1) {
  const sim = {
    seed: seed >>> 0,
    rng: createRng(seed),
    state: 'title', // 'title' | 'playing' | 'paused' | 'gameover'
    tickCount: 0,
    score: 0,
    wave: 0,
    waveBreak: 0,
    combo: 0,
    comboTimer: 0,
    kills: 0,
    ricochetKills: 0,
    shake: 0,
    player: {
      x: W / 2, y: H / 2, vx: 0, vy: 0, aim: -Math.PI / 2,
      r: PLAYER_RADIUS, hp: PLAYER_MAX_HP, maxHp: PLAYER_MAX_HP,
      fireCd: 0, dashCd: 0, dashTime: 0, invuln: 0,
    },
    bullets: new Pool(MAX_BULLETS, makeBullet),
    enemyBolts: new Pool(MAX_ENEMY_BOLTS, makeBolt),
    enemies: new Pool(MAX_ENEMIES, makeEnemy),
    particles: new Pool(MAX_PARTICLES, makeParticle),
    popups: new Pool(MAX_POPUPS, makePopup),
    grid: new SpatialGrid(),
    events: [],
  };
  return sim;
}

export function emitEvent(sim, type, data = null) {
  sim.events.push(data ? { type, ...data } : { type });
}

export function consumeEvents(sim) {
  if (sim.events.length === 0) return [];
  const out = sim.events.slice();
  sim.events.length = 0;
  return out;
}

export function spawnParticles(sim, x, y, count, color, speedMin = 60, speedMax = 240, life = 0.4) {
  for (let i = 0; i < count; i++) {
    const p = sim.particles.spawn();
    if (!p) break;
    const a = sim.rng.range(0, TAU);
    const spd = sim.rng.range(speedMin, speedMax);
    p.x = x;
    p.y = y;
    p.vx = Math.cos(a) * spd;
    p.vy = Math.sin(a) * spd;
    p.life = sim.rng.range(life * 0.6, life);
    p.maxLife = p.life;
    p.size = sim.rng.range(1.8, 3.8);
    p.color = color;
    p.drag = 0.92;
  }
}

export function spawnPopup(sim, x, y, text, color = 0) {
  const pop = sim.popups.spawn();
  if (!pop) return;
  pop.x = x;
  pop.y = y;
  pop.vy = -42;
  pop.text = text;
  pop.color = color;
  pop.life = 0.85;
  pop.maxLife = 0.85;
}

export function spawnEnemy(sim, type, x, y, { mini = false, telegraph = SPAWN_TELEGRAPH } = {}) {
  const e = sim.enemies.spawn();
  if (!e) return null;
  e.type = type;
  e.x = Math.max(24, Math.min(W - 24, x));
  e.y = Math.max(24, Math.min(H - 24, y));
  e.vx = 0;
  e.vy = 0;
  e.ang = sim.rng.range(0, TAU);
  e.orbitDir = sim.rng.next() < 0.5 ? -1 : 1;
  e.fireCd = sim.rng.range(1.1, 2.2);
  e.flash = 0;
  e.spawnTimer = telegraph;
  e.mini = mini;
  if (type === 'chaser') {
    e.r = mini ? 10 : 14;
    e.hp = mini ? 1 : 2;
  } else if (type === 'orbiter') {
    e.r = 15;
    e.hp = 3;
  } else {
    e.r = 19;
    e.hp = 4;
  }
  e.maxHp = e.hp;
  return e;
}

function spawnWave(sim) {
  sim.wave++;
  const total = Math.min(4 + sim.wave * 2, 26);
  const p = sim.player;
  for (let i = 0; i < total; i++) {
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = sim.rng.range(48, W - 48);
      y = sim.rng.range(48, H - 48);
      const dx = x - p.x;
      const dy = y - p.y;
      if (dx * dx + dy * dy > 190 * 190) break;
    }
    const roll = sim.rng.next();
    let type = 'chaser';
    if (sim.wave >= 2 && roll > 0.62 && roll <= 0.86) type = 'orbiter';
    else if (sim.wave >= 3 && roll > 0.86) type = 'splitter';
    else if (sim.wave === 2 && roll > 0.78) type = 'splitter';
    spawnEnemy(sim, type, x, y);
  }
  spawnPopup(sim, W / 2, H * 0.28, `WAVE ${sim.wave}`, 1);
  emitEvent(sim, 'wave', { wave: sim.wave });
}

export function start(sim) {
  sim.state = 'playing';
  sim.tickCount = 0;
  sim.score = 0;
  sim.wave = 0;
  sim.waveBreak = 0;
  sim.combo = 0;
  sim.comboTimer = 0;
  sim.kills = 0;
  sim.ricochetKills = 0;
  sim.shake = 0;
  sim.bullets.clear();
  sim.enemyBolts.clear();
  sim.enemies.clear();
  sim.particles.clear();
  sim.popups.clear();
  sim.events.length = 0;

  const p = sim.player;
  p.x = W / 2;
  p.y = H / 2;
  p.vx = 0;
  p.vy = 0;
  p.aim = -Math.PI / 2;
  p.hp = PLAYER_MAX_HP;
  p.fireCd = 0;
  p.dashCd = 0;
  p.dashTime = 0;
  p.invuln = 1.0;

  spawnWave(sim);
}

export function restart(sim, seed = sim.seed) {
  sim.seed = seed >>> 0;
  sim.rng = createRng(sim.seed);
  start(sim);
}

export function pause(sim) {
  if (sim.state === 'playing') sim.state = 'paused';
}

export function resume(sim) {
  if (sim.state === 'paused') sim.state = 'playing';
}

export function togglePause(sim) {
  if (sim.state === 'playing') sim.state = 'paused';
  else if (sim.state === 'paused') sim.state = 'playing';
}

function hurtPlayer(sim, fromX, fromY) {
  const p = sim.player;
  if (p.invuln > 0 || p.dashTime > 0 || sim.state !== 'playing') return;
  p.hp--;
  p.invuln = 1.25;
  sim.combo = 0;
  sim.comboTimer = 0;
  sim.shake = Math.min(18, sim.shake + 12);
  const dx = p.x - fromX;
  const dy = p.y - fromY;
  const d = Math.hypot(dx, dy) || 1;
  p.vx += (dx / d) * 260;
  p.vy += (dy / d) * 260;
  spawnParticles(sim, p.x, p.y, 18, 2, 90, 300, 0.5);

  if (p.hp <= 0) {
    sim.state = 'gameover';
    spawnParticles(sim, p.x, p.y, 40, 2, 80, 380, 0.85);
    emitEvent(sim, 'gameover', { score: sim.score, wave: sim.wave });
  } else {
    emitEvent(sim, 'playerHit', { hp: p.hp });
  }
}

export function tick(sim, input = {}) {
  // Always clear stale events first so paused/gameover ticks NEVER re-fire old events.
  sim.events.length = 0;
  if (sim.state !== 'playing') return;

  sim.tickCount++;
  const p = sim.player;

  // Cooldowns & timers
  if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - DT);
  if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - DT);
  if (p.dashTime > 0) p.dashTime = Math.max(0, p.dashTime - DT);
  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - DT);
  if (sim.shake > 0) sim.shake = Math.max(0, sim.shake - DT * 28);
  if (sim.comboTimer > 0) {
    sim.comboTimer -= DT;
    if (sim.comboTimer <= 0) {
      sim.comboTimer = 0;
      sim.combo = 0;
    }
  }

  // Player aim & movement
  const tx = Number(input.tx) || 0;
  const ty = Number(input.ty) || 0;
  const tLen = Math.hypot(tx, ty);
  const nx = tLen > 0 ? tx / tLen : 0;
  const ny = tLen > 0 ? ty / tLen : 0;

  if (input.aimX !== undefined && input.aimY !== undefined) {
    const al = Math.hypot(input.aimX, input.aimY);
    if (al > 1e-4) p.aim = Math.atan2(input.aimY, input.aimX);
  }

  if (input.dash && p.dashCd <= 0) {
    const dx = tLen > 0 ? nx : Math.cos(p.aim);
    const dy = tLen > 0 ? ny : Math.sin(p.aim);
    p.vx = dx * 690;
    p.vy = dy * 690;
    p.dashTime = DASH_DURATION;
    p.dashCd = DASH_COOLDOWN;
    p.invuln = Math.max(p.invuln, DASH_DURATION + 0.08);
    spawnParticles(sim, p.x, p.y, 12, 1, 70, 210, 0.3);
    emitEvent(sim, 'dash');
  }

  if (p.dashTime <= 0) {
    p.vx += nx * 1350 * DT;
    p.vy += ny * 1350 * DT;
    const damp = Math.pow(0.06, DT);
    p.vx *= damp;
    p.vy *= damp;
    const spd = Math.hypot(p.vx, p.vy);
    if (spd > 340) {
      p.vx = (p.vx / spd) * 340;
      p.vy = (p.vy / spd) * 340;
    }
  }

  p.x += p.vx * DT;
  p.y += p.vy * DT;
  if (p.x < p.r) { p.x = p.r; p.vx = Math.abs(p.vx) * 0.3; }
  else if (p.x > W - p.r) { p.x = W - p.r; p.vx = -Math.abs(p.vx) * 0.3; }
  if (p.y < p.r) { p.y = p.r; p.vy = Math.abs(p.vy) * 0.3; }
  else if (p.y > H - p.r) { p.y = H - p.r; p.vy = -Math.abs(p.vy) * 0.3; }

  // Firing
  if (input.fire && p.fireCd <= 0) {
    const b = sim.bullets.spawn();
    if (b) {
      const ca = Math.cos(p.aim);
      const sa = Math.sin(p.aim);
      b.x = p.x + ca * (p.r + 5);
      b.y = p.y + sa * (p.r + 5);
      b.px = b.x;
      b.py = b.y;
      b.vx = ca * BULLET_SPEED + p.vx * 0.15;
      b.vy = sa * BULLET_SPEED + p.vy * 0.15;
      b.r = 4;
      b.life = 1.65;
      b.bounces = 0;
      b.dmg = 1;
      p.fireCd = FIRE_COOLDOWN;
      emitEvent(sim, 'shoot');
    }
  }

  // Update enemies & build spatial hash
  const grid = sim.grid;
  grid.clear();
  for (let i = 0; i < sim.enemies.alive; i++) {
    const e = sim.enemies.items[i];
    if (e.flash > 0) e.flash = Math.max(0, e.flash - DT);
    if (e.spawnTimer > 0) {
      e.spawnTimer = Math.max(0, e.spawnTimer - DT);
      continue;
    }
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    if (e.type === 'chaser') {
      const spd = e.mini ? 175 : 122 + sim.wave * 4;
      e.vx += (ux * spd - e.vx) * 5 * DT;
      e.vy += (uy * spd - e.vy) * 5 * DT;
      e.ang = Math.atan2(e.vy, e.vx);
    } else if (e.type === 'orbiter') {
      const ideal = 210;
      const radial = (dist - ideal) * 0.85;
      const tang = 128 * e.orbitDir;
      e.vx = ux * radial - uy * tang;
      e.vy = uy * radial + ux * tang;
      e.ang += DT * 2.4 * e.orbitDir;
      e.fireCd -= DT;
      if (e.fireCd <= 0) {
        e.fireCd = Math.max(1.2, 2.3 - sim.wave * 0.08);
        const eb = sim.enemyBolts.spawn();
        if (eb) {
          eb.x = e.x;
          eb.y = e.y;
          eb.px = e.x;
          eb.py = e.y;
          eb.vx = ux * 265;
          eb.vy = uy * 265;
          eb.r = 4.5;
          eb.life = 3.2;
        }
      }
    } else {
      const spd = 76 + sim.wave * 3;
      e.vx += (ux * spd - e.vx) * 2.5 * DT;
      e.vy += (uy * spd - e.vy) * 2.5 * DT;
      e.ang += DT * 1.3;
    }

    e.x += e.vx * DT;
    e.y += e.vy * DT;
    if (e.x < e.r) { e.x = e.r; e.vx = Math.abs(e.vx); }
    else if (e.x > W - e.r) { e.x = W - e.r; e.vx = -Math.abs(e.vx); }
    if (e.y < e.r) { e.y = e.r; e.vy = Math.abs(e.vy); }
    else if (e.y > H - e.r) { e.y = H - e.r; e.vy = -Math.abs(e.vy); }

    grid.insert(i, e.x, e.y, e.r);
  }

  // Update player bullets (wall ricochet + swept spatial collision)
  for (let i = sim.bullets.alive - 1; i >= 0; i--) {
    const b = sim.bullets.items[i];
    b.px = b.x;
    b.py = b.y;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.life -= DT;

    let bounced = false;
    if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); bounced = true; }
    else if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); bounced = true; }
    if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy); bounced = true; }
    else if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy); bounced = true; }

    if (bounced) {
      b.bounces++;
      if (b.bounces > MAX_BOUNCES) {
        sim.bullets.removeAt(i);
        continue;
      }
      b.dmg = 1.5;
      spawnParticles(sim, b.x, b.y, 7, 0, 70, 210, 0.25);
      emitEvent(sim, 'ricochet', { x: b.x, y: b.y, bounces: b.bounces });
    }

    if (b.life <= 0) {
      sim.bullets.removeAt(i);
      continue;
    }

    const candidates = grid.querySegment(b.px, b.py, b.x, b.y, b.r);
    let hitEnemyIdx = -1;
    for (let c = 0; c < candidates.length; c++) {
      const ei = candidates[c];
      if (ei >= sim.enemies.alive) continue;
      const e = sim.enemies.items[ei];
      if (e.spawnTimer > 0) continue;
      if (segmentCircleHit(b.px, b.py, b.x, b.y, e.x, e.y, e.r + b.r)) {
        hitEnemyIdx = ei;
        break;
      }
    }

    if (hitEnemyIdx !== -1) {
      const e = sim.enemies.items[hitEnemyIdx];
      const wasRicochet = b.bounces > 0;
      e.hp -= b.dmg;
      e.flash = 0.09;
      sim.bullets.removeAt(i);
      spawnParticles(sim, b.x, b.y, wasRicochet ? 10 : 5, wasRicochet ? 0 : 1, 60, 220, 0.26);

      if (e.hp <= 0) {
        const ex = e.x;
        const ey = e.y;
        const etype = e.type;
        const emini = e.mini;
        sim.enemies.removeAt(hitEnemyIdx);

        // Rebuild grid only when an enemy is removed so indices stay valid for remaining bullets
        grid.clear();
        for (let k = 0; k < sim.enemies.alive; k++) {
          const en = sim.enemies.items[k];
          if (en.spawnTimer <= 0) grid.insert(k, en.x, en.y, en.r);
        }

        sim.kills++;
        sim.combo = Math.min(8, sim.combo + 1);
        sim.comboTimer = COMBO_TIMEOUT;
        const basePts = etype === 'splitter' ? 150 : etype === 'orbiter' ? 120 : emini ? 60 : 80;
        const ricMult = wasRicochet ? 1.5 : 1;
        const pts = Math.round(basePts * sim.combo * ricMult);
        sim.score += pts;
        if (wasRicochet) sim.ricochetKills++;
        sim.shake = Math.min(16, sim.shake + (etype === 'splitter' ? 7 : 4));

        spawnParticles(sim, ex, ey, etype === 'splitter' ? 22 : 14, wasRicochet ? 0 : 2, 80, 290, 0.45);
        spawnPopup(
          sim,
          ex,
          ey - 8,
          wasRicochet ? `+${pts} RICOCHET!` : sim.combo > 1 ? `+${pts} x${sim.combo}` : `+${pts}`,
          wasRicochet ? 0 : 1
        );
        emitEvent(sim, 'kill', { x: ex, y: ey, combo: sim.combo, ricochet: wasRicochet, enemyType: etype });

        if (etype === 'splitter') {
          for (let s = 0; s < 2; s++) {
            const ang = sim.rng.range(0, TAU);
            const child = spawnEnemy(sim, 'chaser', ex + Math.cos(ang) * 18, ey + Math.sin(ang) * 18, {
              mini: true,
              telegraph: 0.15,
            });
            if (child) {
              child.vx = Math.cos(ang) * 140;
              child.vy = Math.sin(ang) * 140;
            }
          }
        }
      } else {
        emitEvent(sim, 'hit', { x: b.x, y: b.y, ricochet: wasRicochet });
      }
    }
  }

  // Enemy bolts vs player
  for (let i = sim.enemyBolts.alive - 1; i >= 0; i--) {
    const eb = sim.enemyBolts.items[i];
    eb.px = eb.x;
    eb.py = eb.y;
    eb.x += eb.vx * DT;
    eb.y += eb.vy * DT;
    eb.life -= DT;
    if (eb.life <= 0 || eb.x < -10 || eb.x > W + 10 || eb.y < -10 || eb.y > H + 10) {
      sim.enemyBolts.removeAt(i);
      continue;
    }
    if (segmentCircleHit(eb.px, eb.py, eb.x, eb.y, p.x, p.y, p.r + eb.r)) {
      sim.enemyBolts.removeAt(i);
      hurtPlayer(sim, eb.x, eb.y);
      if (sim.state !== 'playing') break;
    }
  }

  // Active enemies vs player
  if (sim.state === 'playing') {
    for (let i = 0; i < sim.enemies.alive; i++) {
      const e = sim.enemies.items[i];
      if (e.spawnTimer > 0) continue;
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const rr = p.r + e.r;
      if (dx * dx + dy * dy <= rr * rr) {
        hurtPlayer(sim, e.x, e.y);
        if (sim.state !== 'playing') break;
      }
    }
  }

  // Update particles & popups
  for (let i = sim.particles.alive - 1; i >= 0; i--) {
    const pt = sim.particles.items[i];
    pt.life -= DT;
    if (pt.life <= 0) {
      sim.particles.removeAt(i);
      continue;
    }
    pt.x += pt.vx * DT;
    pt.y += pt.vy * DT;
    pt.vx *= pt.drag;
    pt.vy *= pt.drag;
  }

  for (let i = sim.popups.alive - 1; i >= 0; i--) {
    const pop = sim.popups.items[i];
    pop.life -= DT;
    if (pop.life <= 0) {
      sim.popups.removeAt(i);
      continue;
    }
    pop.y += pop.vy * DT;
    pop.vy *= 0.96;
  }

  // Wave progression
  if (sim.state === 'playing' && sim.enemies.alive === 0) {
    if (sim.waveBreak <= 0) sim.waveBreak = 1.0;
    else {
      sim.waveBreak -= DT;
      if (sim.waveBreak <= 0) spawnWave(sim);
    }
  }
}

export function activeEntityCount(sim) {
  return sim.enemies.alive + sim.bullets.alive + sim.enemyBolts.alive + sim.particles.alive;
}

export function snapshot(sim) {
  return JSON.stringify({
    state: sim.state,
    tickCount: sim.tickCount,
    score: sim.score,
    wave: sim.wave,
    combo: sim.combo,
    kills: sim.kills,
    player: {
      x: Math.round(sim.player.x * 100) / 100,
      y: Math.round(sim.player.y * 100) / 100,
      hp: sim.player.hp,
      dashCd: Math.round(sim.player.dashCd * 100) / 100,
    },
    counts: [sim.enemies.alive, sim.bullets.alive, sim.enemyBolts.alive, sim.particles.alive],
    rng: sim.rng.getState(),
  });
}
