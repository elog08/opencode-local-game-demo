# Layer 2 Prompt — Playable 60fps Canvas Renderer & Controls

Run with:
```zsh
opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/02-layer2-playable.md "Implement Layer 2 and verify syntax + tests pass."
```

## Spec

Build the playable browser frontend on top of `src/sim.mjs` (do not break any Layer 1 tests):

1. **`index.html`:**
   - Centered responsive dark arcade shell (`<canvas id="game">`) with crisp retro-vector typography and a minimal controls hint footer.
   - Load `./src/main.mjs` as `type="module"`.
2. **`src/render.mjs`:**
   - HiDPI (`devicePixelRatio`) Canvas 2D renderer scaling the `960x600` world cleanly with letterbox centering and `toWorld(clientX, clientY)` coordinate mapping.
   - Vector neon visuals: parallax starfield, arena border glow, player ship with thruster flame and dash cooldown arc, distinct enemy silhouettes (`chaser` triangle, `orbiter` ringed core, `splitter` hexagon), spawning telegraph rings, glowing ricochet bullet trails, particles, and HUD (score, high score, wave, combo badge, HP shields, FPS, active entity count).
   - Crisp `title`, `paused`, and `gameover` overlays with clear key hints.
3. **`src/main.mjs`:**
   - Fixed-timestep `requestAnimationFrame` accumulator loop (with `dt <= 0.25s` tab-switch guard and `maxSteps = 5` spiral-of-death guard).
   - Keyboard (`WASD` / Arrows move, `Space` dash / start, `P` pause, `R` restart) + mouse aim & hold-to-fire.
   - Persist high score in `localStorage` safely (wrapped in `try/catch`).
   - Run `npm run check && npm test` to confirm everything stays green.
