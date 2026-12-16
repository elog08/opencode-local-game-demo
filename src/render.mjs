// src/render.mjs — HiDPI Canvas 2D vector renderer for Orbital Ricochet.
import { W, H, DASH_COOLDOWN, SPAWN_TELEGRAPH, activeEntityCount } from './sim.mjs';

const TAU = Math.PI * 2;
const PALETTE = ['#ffb84d', '#58e1ff', '#ff5d8f'];
const ENEMY_COLOR = {
  chaser: '#ff6470',
  orbiter: '#4de1ff',
  splitter: '#c47dff',
};

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let dpr = 1;
  let scale = 1;
  let ox = 0;
  let oy = 0;

  const stars = Array.from({ length: 84 }, (_, i) => ({
    x: ((i * 197.3) % W),
    y: ((i * 113.7) % H),
    r: 0.6 + (i % 3) * 0.45,
    alpha: 0.25 + (i % 4) * 0.14,
  }));

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(1, canvas.clientWidth);
    const ch = Math.max(1, canvas.clientHeight);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    scale = Math.min(cw / W, ch / H);
    ox = (cw - W * scale) / 2;
    oy = (ch - H * scale) / 2;
  }
  resize();

  function toWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    };
  }

  function tracePoly(sides, radius, rot) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * TAU;
      const px = Math.cos(a) * radius;
      const py = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawArena() {
    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, W, H);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(72, 110, 170, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 64; x < W; x += 64) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 64; y < H; y += 64) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();

    // Starfield
    for (const s of stars) {
      ctx.fillStyle = `rgba(180, 215, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, TAU);
      ctx.fill();
    }

    // Ricochet arena border
    ctx.strokeStyle = 'rgba(88, 225, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);
  }

  function drawEnemy(e) {
    const col = ENEMY_COLOR[e.type] || '#ff6470';
    ctx.save();
    ctx.translate(e.x, e.y);

    if (e.spawnTimer > 0) {
      const progress = 1 - e.spawnTimer / SPAWN_TELEGRAPH;
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.25 + progress * 0.65;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, e.r * (1.8 - progress * 0.8), 0, TAU);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const stroke = e.flash > 0 ? '#ffffff' : col;
    ctx.strokeStyle = stroke;
    ctx.fillStyle = e.flash > 0 ? 'rgba(255,255,255,0.28)' : 'rgba(10,16,30,0.65)';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = stroke;
    ctx.shadowBlur = 12;

    if (e.type === 'chaser') {
      tracePoly(3, e.r, e.ang);
      ctx.fill();
      ctx.stroke();
    } else if (e.type === 'orbiter') {
      ctx.beginPath();
      ctx.arc(0, 0, e.r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(Math.cos(e.ang * 2.5) * e.r, Math.sin(e.ang * 2.5) * e.r, 3, 0, TAU);
      ctx.fill();
    } else {
      tracePoly(6, e.r, e.ang);
      ctx.fill();
      ctx.stroke();
    }

    if (e.hp < e.maxHp && e.maxHp > 1) {
      ctx.shadowBlur = 0;
      const bw = e.r * 1.8;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(-bw / 2, e.r + 6, bw, 3);
      ctx.fillStyle = col;
      ctx.fillRect(-bw / 2, e.r + 6, bw * Math.max(0, e.hp / e.maxHp), 3);
    }
    ctx.restore();
  }

  function drawPlayer(p) {
    if (p.invuln > 0 && ((p.invuln * 18) | 0) % 2 === 0) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.aim);
    ctx.shadowColor = '#7dff9b';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#7dff9b';
    ctx.fillStyle = 'rgba(125, 255, 155, 0.14)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(-10, -9);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-10, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (Math.hypot(p.vx, p.vy) > 45) {
      ctx.strokeStyle = '#ffb84d';
      ctx.shadowColor = '#ffb84d';
      ctx.beginPath();
      ctx.moveTo(-7, 0);
      ctx.lineTo(-15 - Math.min(12, Math.hypot(p.vx, p.vy) * 0.03), 0);
      ctx.stroke();
    }
    ctx.restore();

    if (p.dashCd > 0) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = 'rgba(125, 255, 155, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 20, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - p.dashCd / DASH_COOLDOWN));
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawHud(sim, fx) {
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.textBaseline = 'top';
    ctx.font = '700 17px ui-monospace, monospace';
    ctx.fillStyle = '#e8f4ff';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${sim.score.toLocaleString()}`, 18, 14);

    ctx.font = '600 13px ui-monospace, monospace';
    ctx.fillStyle = '#89a3cc';
    ctx.fillText(`BEST ${Math.max(sim.score, fx.high).toLocaleString()}   WAVE ${sim.wave}`, 18, 37);

    // Shield HP pips
    for (let i = 0; i < sim.player.maxHp; i++) {
      ctx.fillStyle = i < sim.player.hp ? '#7dff9b' : 'rgba(125,255,155,0.16)';
      ctx.fillRect(18 + i * 22, 58, 16, 6);
    }

    if (sim.combo > 1) {
      ctx.textAlign = 'center';
      ctx.font = '700 18px ui-monospace, monospace';
      ctx.fillStyle = '#ffb84d';
      ctx.fillText(`${sim.combo}x COMBO`, W / 2, 14);
    }

    ctx.textAlign = 'right';
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.fillStyle = '#7e97bf';
    ctx.fillText(`${Math.round(fx.fps)} FPS · ${activeEntityCount(sim)} ENT`, W - 18, 16);
    if (fx.muted !== undefined) {
      ctx.fillStyle = fx.muted ? '#ff6470' : '#7dff9b';
      ctx.fillText(fx.muted ? 'SFX MUTED (M)' : 'SFX ON (M)', W - 18, 34);
    }
    ctx.restore();
  }

  function drawOverlay(title, subtitle, detail = '') {
    ctx.save();
    ctx.fillStyle = 'rgba(5, 8, 16, 0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#58e1ff';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#eaf6ff';
    ctx.font = '700 42px ui-monospace, monospace';
    ctx.fillText(title, W / 2, H / 2 - 36);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#9bb6de';
    ctx.font = '600 16px ui-monospace, monospace';
    ctx.fillText(subtitle, W / 2, H / 2 + 12);
    if (detail) {
      ctx.fillStyle = '#ffb84d';
      ctx.font = '600 14px ui-monospace, monospace';
      ctx.fillText(detail, W / 2, H / 2 + 44);
    }
    ctx.restore();
  }

  function draw(sim, fx = { fps: 60, high: 0, flash: 0 }) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    const shakeX = sim.shake > 0 ? (Math.random() - 0.5) * sim.shake * 1.4 : 0;
    const shakeY = sim.shake > 0 ? (Math.random() - 0.5) * sim.shake * 1.4 : 0;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + shakeX), dpr * (oy + shakeY));

    drawArena();

    // Particles
    for (let i = 0; i < sim.particles.alive; i++) {
      const pt = sim.particles.items[i];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = PALETTE[pt.color] || '#ffffff';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Player bullets (amber glow once ricocheted!)
    for (let i = 0; i < sim.bullets.alive; i++) {
      const b = sim.bullets.items[i];
      const col = b.bounces > 0 ? '#ffb84d' : '#7dffef';
      ctx.save();
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = b.bounces > 0 ? 14 : 9;
      ctx.lineWidth = b.bounces > 0 ? 3.2 : 2.4;
      ctx.beginPath();
      ctx.moveTo(b.px, b.py);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // Enemy bolts
    for (let i = 0; i < sim.enemyBolts.alive; i++) {
      const eb = sim.enemyBolts.items[i];
      ctx.save();
      ctx.fillStyle = '#ff6b9d';
      ctx.shadowColor = '#ff6b9d';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.r, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Enemies
    for (let i = 0; i < sim.enemies.alive; i++) {
      drawEnemy(sim.enemies.items[i]);
    }

    if (sim.state !== 'gameover') drawPlayer(sim.player);

    // Floating score popups
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 13px ui-monospace, monospace';
    for (let i = 0; i < sim.popups.alive; i++) {
      const pop = sim.popups.items[i];
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = PALETTE[pop.color] || '#ffffff';
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();

    if (fx.flash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.28, fx.flash * 0.5)})`;
      ctx.fillRect(0, 0, W, H);
    }

    drawHud(sim, fx);

    if (sim.state === 'title') {
      drawOverlay('ORBITAL RICOCHET', 'Click or Press SPACE to Play', 'Bank shots off the arena walls for 1.5x damage & bonus score');
    } else if (sim.state === 'paused') {
      drawOverlay('PAUSED', 'Press P to Resume · R to Restart');
    } else if (sim.state === 'gameover') {
      drawOverlay(
        'GAME OVER',
        `Score ${sim.score.toLocaleString()} · Wave ${sim.wave} · ${sim.ricochetKills} Ricochet Kills`,
        'Press R or Click to Play Again'
      );
    }
  }

  return { resize, toWorld, draw };
}
