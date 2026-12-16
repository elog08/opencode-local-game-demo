# Layer 1 Prompt — Pure Deterministic Game Engine (`src/sim.mjs` + `tests/sim.test.mjs`)

Run with:
```zsh
opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/01-layer1-engine.md "Implement Layer 1 and make npm test pass."
```

## Spec

Create `src/sim.mjs` (zero DOM/Canvas imports) and `tests/sim.test.mjs` using `node:test` and `node:assert/strict`:

1. **World & Determinism:**
   - Fixed timestep `DT = 1 / 60`, arena `W = 960`, `H = 600`.
   - Seeded PRNG (Mulberry32) so two runs with the same seed and inputs are bit-identical.
2. **Core Gameplay ("Orbital Ricochet"):**
   - Player ship: smooth inertia thrust, aim angle, fire cooldown, `3` shield HP with post-hit invulnerability frames, and a short dash with invulnerability & cooldown.
   - **Wall-ricocheting bullets:** player shots bounce off arena walls up to `2` times; ricocheted shots deal `1.5x` damage and award a ricochet score bonus!
   - **3 enemy archetypes:** `chaser` (pursues player), `orbiter` (orbits at range and fires aimed bolts), `splitter` (splits into 2 fast mini-chasers when destroyed).
   - **Spawn telegraphing:** new enemies telegraph for `0.65s` before becoming active so they never unfairly spawn on top of the player.
   - **Wave spawner & combo multiplier:** clearing a wave advances `wave` and triggers a brief breather; rapid kills climb `combo` up to `8x` with a decay timer.
   - **State machine:** `title | playing | paused | gameover`.
3. **Efficiency:**
   - **Swept segment-circle collision** (`segmentCircleHit`) so high-speed bullets never tunnel.
   - **Spatial hash grid** broad-phase with zero per-tick object allocations.
   - **Pre-allocated object pools** for bullets, enemy bolts, enemies, particles, and floating score popups.
4. **Edge-Triggered Event Queue:**
   - Export `consumeEvents(sim)` which returns pending events and clears the queue.
   - `tick(sim, input)` MUST clear any stale events before stepping and MUST NOT re-emit `gameover` on subsequent ticks after death.
5. **Verification (`tests/sim.test.mjs`):**
   - Test determinism, seed divergence, state machine transitions, swept collision anti-tunneling, spatial hash vs brute force, pool cap reuse, wall ricochet bounce + bonus damage, wave progression & combo decay, **single-fire `gameover` regression test (120 post-death ticks emit 0 events)**, and a **5,000-tick @ 250+ entity perf test finishing in `< 250ms`**.
   - Run `npm run check && npm test` until 100% green.
