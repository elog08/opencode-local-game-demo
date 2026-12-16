# Build a 60fps Game with Local AI + OpenCode (3-Layer Guide)

A complete, copy-paste guide and working demo (**Orbital Ricochet**) showing how to get fast, reliable, genuinely fun code out of **local open-weight models (26B–35B)** with [OpenCode](https://opencode.ai) — zero cloud API keys, zero npm dependencies, zero bundlers.

> **The secret to coding with 26B–35B local models:** Don't ask them to one-shot a whole app in one giant file. Build in **3 test-gated layers** (**Layer 1: Headless Engine + Tests → Layer 2: Playable Canvas → Layer 3: Game Feel + Audio**), cap their thinking effort (`#low`), and match OpenCode's `limit.context` to your GPU's real VRAM ceiling.

---

## Quick Demo (Play It First)

ES modules require HTTP (not `file://`), so start a one-line local server and open **http://127.0.0.1:8765/**:

```zsh
npm run play
# or: python3 -m http.server 8765 --bind 127.0.0.1
```

**Controls:** `WASD` / `Arrows` Move · `Mouse` Aim & Hold to Fire (bank shots off walls for **1.5× ricochet damage & bonus score**) · `Space` Dash · `P` Pause · `R` Restart · `M` Mute SFX

Run the full automated test & performance suite (`11` tests, including 5,000 ticks @ 345 entities in ~40ms):

```zsh
npm run check && npm test
```

---

## Part 1: Set Up Your Local Model (Ollama)

Pick the model that matches your hardware (all support native OpenAI tool calling for OpenCode):

| Model | Hardware Target | Safe Context (`num_ctx`) | Measured Speed | Pull Command |
| :--- | :--- | :---: | :---: | :--- |
| **Qwen 4 35B A3B** *(best coder)* | 16 GB NVIDIA (3-bit) or 48 GB Mac (4-bit) | `262,144` (256K) | 64–89 tok/s (5070 Ti) · ~85 tok/s (M4 Pro) | `ollama pull hf.co/unsloth/Qwen4-35B-A3B-GGUF:UD-IQ3_S` |
| **Qwen 3.6 35B A3B** *(fastest)* | 16 GB NVIDIA (3-bit) or 48 GB Mac (4-bit) | `131,072` (128K) | **131–163 tok/s** (100% GPU on 5070 Ti) | `ollama pull hf.co/unsloth/Qwen3.6-35B-A3B-GGUF:UD-IQ3_S` |
| **Inkling 2 Mini 26B** | 16 GB NVIDIA (3-bit) or 32–48 GB Mac | `131,072` (128K) | 72–101 tok/s (5070 Ti) | `ollama pull hf.co/unsloth/Inkling-2-Mini-GGUF:UD-IQ3_XXS` |

### Critical Step: Bake `num_ctx` Into a Zero-Byte Alias

By default, Ollama often allocates a tiny `4096` context window (breaking coding agents) or lets a model balloon past 16 GB VRAM into slow system RAM. Create a zero-byte deduplicated alias that locks `num_ctx` to your exact VRAM ceiling:

```zsh
# Example 1: Qwen 4 35B A3B locked to 256K
cat > /tmp/Modelfile.qwen4 <<'EOF'
FROM hf.co/unsloth/Qwen4-35B-A3B-GGUF:UD-IQ3_S
PARAMETER num_ctx 262144
EOF
ollama create qwen4:35b-a3b-ud-iq3_s-256k -f /tmp/Modelfile.qwen4

# Example 2: Qwen 3.6 35B A3B locked to 128K (100% VRAM on 16 GB GPU)
cat > /tmp/Modelfile.qwen36 <<'EOF'
FROM hf.co/unsloth/Qwen3.6-35B-A3B-GGUF:UD-IQ3_S
PARAMETER num_ctx 131072
EOF
ollama create qwen3.6:35b-a3b-ud-iq3_s-128k -f /tmp/Modelfile.qwen36
```

*(Using Apple Silicon? LM Studio with MLX or Ollama v0.40+ with MLX backend works the exact same way — just point `baseURL` at `http://127.0.0.1:1234/v1` for LM Studio or `http://127.0.0.1:11434/v1` for Ollama.)*

---

## Part 2: Configure OpenCode for Local Models

Drop an `opencode.json` in your project folder (or merge the `provider` block into `~/.config/opencode/opencode.json`). This repo ships with a ready-to-use [opencode.json](opencode.json):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low",
  "compaction": {
    "auto": true,
    "prune": true
  },
  "mcp": {
    "claude_design": { "enabled": false },
    "blender": { "enabled": false }
  },
  "provider": {
    "local-ollama": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Local Ollama",
      "options": {
        "baseURL": "http://127.0.0.1:11434/v1",
        "apiKey": "ollama"
      },
      "models": {
        "qwen4:35b-a3b-ud-iq3_s-256k": {
          "name": "Qwen 4 35B A3B (256K)",
          "attachment": false,
          "reasoning": true,
          "tool_call": true,
          "limit": { "context": 262144, "output": 32768 },
          "variants": {
            "low": { "reasoningEffort": "low" },
            "none": { "reasoningEffort": "none" },
            "high": { "reasoningEffort": "high" }
          }
        },
        "qwen3.6:35b-a3b-ud-iq3_s-128k": {
          "name": "Qwen 3.6 35B A3B (128K · Fastest)",
          "attachment": false,
          "reasoning": true,
          "tool_call": true,
          "limit": { "context": 131072, "output": 16384 },
          "variants": {
            "low": { "reasoningEffort": "low" },
            "none": { "reasoningEffort": "none" }
          }
        }
      }
    }
  }
}
```

### Why Every Setting Above Matters
1. **`variants.low` (`#low`):** Models like Qwen 4 default to `thinking: high` and can burn 20,000+ thinking tokens on Turn 1 before calling a single tool. Selecting `#low` caps thinking so tool calls happen in seconds.
2. **`limit.context` matching Ollama's `num_ctx` + `compaction: { auto: true, prune: true }`:** OpenCode prunes old tool outputs and compacts the conversation *before* you hit the VRAM wall.
3. **Disable unused global MCPs:** Global MCP servers (Blender, design tools, etc.) inject 10K–20K schema tokens on every turn. Turning them off in your project `opencode.json` keeps local context lean.
4. **Always reload OpenCode after editing config:**
   ```zsh
   opencode reload
   opencode models | grep local-ollama
   ```

Also add a short [AGENTS.md](AGENTS.md) so the model respects your architecture and never gets stuck line-golfing:
- Build one layer at a time (`Layer 1 → Layer 2 → Layer 3`).
- Keep files modular by responsibility (**never** give a hard line cap like `<= 220 lines` — smaller models will burn 20 turns compressing working code to chase a line count!).
- Run `npm run check && npm test` after every layer.

---

## Part 3: The 3-Layer Build Prompts (Copy-Paste Ready)

To recreate this game from scratch with your local model, start from an empty folder (or `git checkout -b my-run c727572` to start at Layer 0 with `opencode.json` and `AGENTS.md` already in place) and run each layer one at a time.

> **CLI Tip:** Use `opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low ...` for scripted runs (`--standalone` ensures `Ctrl-C` stops the session immediately instead of leaving it running on the background daemon), or just run `opencode` interactively and paste the prompt!

---

### Layer 1 — Headless Deterministic Engine + Tests (`src/sim.mjs`, `tests/sim.test.mjs`)

**Goal:** Pure logic, zero DOM/Canvas, 100% verifiable in Node.js in `< 200ms`.

```zsh
opencode run --standalone --auto \
  -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/01-layer1-engine.md \
  "Implement Layer 1 and make npm test pass."
```

<details>
<summary><b>Click to copy the full Layer 1 prompt inline</b></summary>

```text
Create src/sim.mjs (zero DOM/Canvas imports) and tests/sim.test.mjs using node:test and node:assert/strict:

1. World & Determinism:
   - Fixed timestep DT = 1/60, arena W = 960, H = 600.
   - Seeded PRNG (Mulberry32) so two runs with the same seed and inputs are bit-identical.
2. Core Gameplay ("Orbital Ricochet"):
   - Player ship: smooth inertia thrust, aim angle, fire cooldown, 3 shield HP with post-hit invulnerability frames, and a short dash with invulnerability & cooldown.
   - Wall-ricocheting bullets: player shots bounce off arena walls up to 2 times; ricocheted shots deal 1.5x damage and award a ricochet score bonus.
   - 3 enemy archetypes: chaser (pursues player), orbiter (orbits at range and fires aimed bolts), splitter (splits into 2 fast mini-chasers when destroyed).
   - Spawn telegraphing: new enemies telegraph for 0.65s before becoming active so they never unfairly spawn on top of the player.
   - Wave spawner & combo multiplier: clearing a wave advances wave; rapid kills climb combo up to 8x with a decay timer.
   - State machine: title | playing | paused | gameover.
3. Efficiency:
   - Swept segment-circle collision (segmentCircleHit) so high-speed bullets never tunnel.
   - Spatial hash grid broad-phase with zero per-tick object allocations.
   - Pre-allocated object pools for bullets, enemy bolts, enemies, particles, and floating score popups.
4. Edge-Triggered Event Queue:
   - Export consumeEvents(sim) which returns pending events and clears the queue.
   - tick(sim, input) MUST clear stale events at the start of every call and MUST NOT re-emit gameover on subsequent ticks after death.
5. Verification (tests/sim.test.mjs):
   - Test determinism, seed divergence, state machine transitions, swept collision anti-tunneling, spatial hash vs brute force, pool cap reuse, wall ricochet bounce + bonus damage, wave progression & combo decay, a single-fire gameover regression test (120 post-death ticks emit 0 events), and a 5,000-tick @ 250+ entity perf test finishing in < 250ms.
   - Run `npm run check && npm test` until 100% green.
```

</details>

**Layer 1 Gate:** Do not move to Layer 2 until `npm test` is 100% green and the 5,000-tick perf test finishes under `250ms`.

---

### Layer 2 — Playable 60fps HiDPI Canvas + Controls (`index.html`, `src/render.mjs`, `src/main.mjs`)

**Goal:** Put a crisp, playable 60fps arcade shell on top of your already-proven Layer 1 engine.

```zsh
opencode run --standalone --auto \
  -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/02-layer2-playable.md \
  "Implement Layer 2 and verify npm run check && npm test pass."
```

<details>
<summary><b>Click to copy the full Layer 2 prompt inline</b></summary>

```text
Build the playable browser frontend on top of src/sim.mjs (do not break any Layer 1 tests):

1. index.html:
   - Centered responsive dark arcade shell (<canvas id="game">) with crisp retro-vector typography and a minimal controls hint footer.
   - Load ./src/main.mjs as type="module".
2. src/render.mjs:
   - HiDPI (devicePixelRatio) Canvas 2D renderer scaling the 960x600 world cleanly with letterbox centering and toWorld(clientX, clientY) coordinate mapping.
   - Vector neon visuals: parallax starfield, arena border glow, player ship with thruster flame and dash cooldown arc, distinct enemy silhouettes (chaser triangle, orbiter ringed core, splitter hexagon), spawning telegraph rings, glowing ricochet bullet trails, particles, and HUD (score, high score, wave, combo badge, HP shields, FPS, active entity count).
   - Crisp title, paused, and gameover overlays with clear key hints.
3. src/main.mjs:
   - Fixed-timestep requestAnimationFrame accumulator loop (with dt <= 0.25s tab-switch guard and maxSteps = 5 spiral-of-death guard).
   - Keyboard (WASD / Arrows move, Space dash / start, P pause, R restart) + mouse aim & hold-to-fire.
   - Persist high score in localStorage safely (wrapped in try/catch).
   - Run `npm run check && npm test` to confirm everything stays green.
```

</details>

**Layer 2 Gate:** Run `npm run play`, open **http://127.0.0.1:8765/**, and verify smooth 60fps movement, aiming, wall ricochets, pause, and restart with zero browser console errors.

---

### Layer 3 — Game Feel ("Juice"), Edge-Triggered Web Audio & Bug-Proof Tests (`src/audio.mjs`, `tests/audio_events.test.mjs`)

**Goal:** Turn a working game into a *fun* game — procedural arcade sound, combo-escalating pitch, hitstop, screen shake, floating score popups, and a regression test that makes the classic Game Over audio-loop bug impossible.

```zsh
opencode run --standalone --auto \
  -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/03-layer3-juice-audio.md \
  "Implement Layer 3 and verify all tests pass."
```

<details>
<summary><b>Click to copy the full Layer 3 prompt inline</b></summary>

```text
Upgrade the playable game from functional to genuinely fun, with zero external assets:

1. src/audio.mjs — Procedural Web Audio Synthesizer:
   - Synthesize crisp arcade SFX via Web Audio API (shoot, ricochet harmonic ping, hit, kill with combo-scaled pitch escalation, dash whoosh, wave arpeggio, playerHit thud, gameover descending synth chord).
   - Safe browser audio unlock on first user gesture (unlock()), M mute toggle (toggleMute()), and smooth gain envelopes (no clicks/pops).
   - Export a pure dispatchEvents(events, audio, fx, onGameOver) helper so audio wiring is unit-testable without a browser.
2. Wire Edge-Triggered Events + Juice (src/main.mjs & src/render.mjs):
   - Call consumeEvents(sim) once per simulation step so every event fires strictly once (zero audio looping on gameover or paused).
   - Add micro-hitstop (25-45ms) on kills & player hits, decaying screen shake, subtle impact flash, glowing ricochet sparks, floating score popups (+150 x3, RICOCHET!), and a live SFX ON / MUTED (M) HUD indicator.
3. tests/audio_events.test.mjs — Automated Layer 3 Verification:
   - Drive src/sim.mjs with a mock audio recorder through dispatchEvents() and assert:
     - shoot, ricochet, kill, dash, and gameover events fire cleanly.
     - Stepping 120 frames after gameover invokes audio.gameover() strictly 1 time.
     - Restarting resets events cleanly and allows the next game's events to fire.
   - Run `npm run check && npm test` until 100% green.
```

</details>

---

## Real Gotchas We Hit Live (So You Don't Have To)

| Symptom | Root Cause | Fix in This Repo |
| :--- | :--- | :--- |
| Model stalls 5+ minutes on Turn 1 before writing any file | `qwen4` defaults to `thinking: high` (burned 22K–31K thinking tokens!) | Use `#low` variant in `opencode.json` + run `opencode reload` |
| Model loops for 20+ turns rewriting one working file | Hard line-count rules (`<= 220 lines`) trigger small-model golf loops | Ask for *modular files by responsibility* in `AGENTS.md`, no hard line caps |
| Game Over screen loops audio 60×/second | `tick()` returned early on `gameover` without clearing `sim.events` | `tick()` clears `sim.events` first + `consumeEvents()` drains + 120-frame regression test |
| Browser shows `CORS policy` error on `main.mjs` | Opening `index.html` directly via `file://` blocks ES modules | Always serve via `npm run play` (`http://127.0.0.1:8765/`) |
| Killing `opencode run` leaves the model still running | `opencode run` delegates to `opencode serve --service` by default | Pass `--standalone` for scripted/benchmark runs |

---

## Browse Each Layer in Git

```zsh
git log --oneline
# c727572 chore(layer0): add OpenCode local-AI config, AGENTS.md, README, and 3-layer prompts
# 259f083 feat(layer1): add deterministic engine, spatial hash, object pools, and regression tests
# 484c4c6 feat(layer2): add playable 60fps HiDPI Canvas renderer, controls, and HUD
# 3932e0d feat(layer3): add procedural Web Audio, combo pitch, hitstop juice, and single-fire gameover tests
```
