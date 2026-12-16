# Local AI + OpenCode 3-Layer Game Demo (*Orbital Ricochet*)

A minimal, zero-dependency demo showing how to get **reliable, fast, genuinely fun software** out of **local open-weight models (26B–35B)** using [OpenCode](https://opencode.ai) and a **3-layer test-gated workflow**.

> **Why 3 layers?** Asking a local 35B model to one-shot an entire game in one giant file usually leads to edit loops, broken physics, or subtle bugs (like audio looping 60×/sec on the Game Over screen). Splitting the work into **Layer 1 (Headless Engine + Tests) → Layer 2 (Playable Canvas) → Layer 3 (Game Feel + Edge-Triggered Audio)** gives the local model fast, deterministic feedback at every step.

---

## Play It Right Now (Zero Install)

ES modules require HTTP (not `file://`), so serve the folder with Python or Node:

```zsh
npm run play
# or: python3 -m http.server 8765 --bind 127.0.0.1
```

Open **http://127.0.0.1:8765/** in your browser.

**Controls:** `WASD` / `Arrows` Move · `Mouse` Aim & Hold to Fire (bank shots off walls for **1.5× ricochet bonus!**) · `Space` Dash · `P` Pause · `R` Restart · `M` Mute SFX

Run the full automated test + performance suite anytime:

```zsh
npm run check && npm test
```

---

## Walk the 3 Layers in Git History

Each layer is its own clean commit so you can inspect the exact progression (`git log --oneline`):

| Layer | What It Builds | Gate / Proof | Prompt File |
| :--- | :--- | :--- | :--- |
| **Layer 0** | Lean `opencode.json` (VRAM-safe context limits + `#low` reasoning + disabled noisy MCPs) & `AGENTS.md` | Config & guardrails ready | — |
| **Layer 1** | Pure deterministic simulation (`src/sim.mjs`): fixed `1/60s` step, seeded PRNG, swept segment-circle collision, spatial hash grid, pre-allocated object pools, wall-ricochet physics, edge-triggered event queue | `node --test tests/sim.test.mjs` (10 tests incl. 5,000-tick @ 250+ entity perf gate `< 250ms` & single-fire `gameover` test) | [prompts/01-layer1-engine.md](prompts/01-layer1-engine.md) |
| **Layer 2** | Playable 60fps HiDPI Canvas 2D arcade loop (`index.html`, `src/render.mjs`, `src/main.mjs`), vector neon visuals, spawn telegraph rings, keyboard + mouse controls, HUD, `localStorage` high score | `npm run check && npm test` + playable in browser | [prompts/02-layer2-playable.md](prompts/02-layer2-playable.md) |
| **Layer 3** | Game feel ("juice") & procedural Web Audio (`src/audio.mjs`): combo-escalating kill pitch, ricochet pings, hitstop, screen shake, floating score popups, mute toggle (`M`), and mock-audio event regression tests | `tests/audio_events.test.mjs` proves `gameover` SFX fires **strictly once** across 120 post-death frames | [prompts/03-layer3-juice-audio.md](prompts/03-layer3-juice-audio.md) |

---

## Local Hardware & Model Cheat Sheet (Measured on 16 GB RTX 5070 Ti)

| Local Model (Ollama / MLX) | Safe Context Cap | Speed (5070 Ti 16 GB) | Speed (48 GB M4 Pro MLX) | Notes for OpenCode |
| :--- | :---: | :---: | :---: | :--- |
| **`qwen4:35b-a3b-ud-iq3_s-256k`** | `262,144` (256K) | 64–89 tok/s | ~75–105 tok/s (4-bit) | Best local coder; **always use `#low`** so it doesn't burn 25K thinking tokens on Turn 1 |
| **`qwen3.6:35b-a3b-ud-iq3_s-128k`** | `131,072` (128K) | **131–163 tok/s** (100% GPU) | ~75–105 tok/s (4-bit) | Snappiest interactive local loop on 16 GB VRAM |
| **`inkling2-mini:ud-iq3_xxs-128k`** | `131,072` (128K) | 72–101 tok/s | ~75–95 tok/s (4-bit) | Fast up to 128K; spills to CPU at 256K on 16 GB VRAM |

---

## 4 Real Local-Model Gotchas (Already Solved in This Repo)

These came straight out of live local OpenCode runs while building this demo:

1. **Unbounded thinking stalls Turn 1:** `qwen4` defaults to `thinking: high` and burned 22,000+ thinking tokens before writing a single file. **Fix:** `opencode.json` defines `#low` (`reasoningEffort: "low"`) and `#none` variants; always run `opencode reload` after editing config.
2. **Rigid line-count limits trigger golf loops:** Telling a 26B–35B model *"every file must be <= 220 lines"* caused both `inkling2-mini` and `qwen4` to spend 10–45 minutes compressing working code instead of moving to the next file. **Fix:** `AGENTS.md` asks for *modular files by responsibility*, never hard line caps.
3. **Unrelated MCP schemas bloat local context:** Global MCP servers (e.g., Blender/design tools) quietly add 15K+ prompt tokens on Turn 1. **Fix:** Project-local `opencode.json` disables unused MCPs and sets `limit.context` to match your Ollama `num_ctx` so auto-compaction triggers before VRAM overflows.
4. **The 60×/sec Game Over audio loop bug:** A first pass returned early on `sim.state === 'gameover'` without clearing `sim.events`, causing `audio.gameover()` to fire on every animation frame! **Fix:** Edge-triggered `consumeEvents(sim)` + an automated Layer 1 & Layer 3 regression test asserting 120 post-death frames emit `0` additional `gameover` events.

---

## Try Recreating It Yourself with OpenCode

1. Point `opencode.json`'s `baseURL` at your Ollama / LM Studio / MLX server (`http://127.0.0.1:11434/v1` by default).
2. Create a fresh branch from Layer 0 (`git checkout -b my-run <layer0-commit>`).
3. Run each layer prompt sequentially (pass `--standalone` so stopping the CLI stops the session cleanly):

```zsh
opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/01-layer1-engine.md "Implement Layer 1 and make npm test pass."

opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/02-layer2-playable.md "Implement Layer 2 and verify npm run check && npm test pass."

opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/03-layer3-juice-audio.md "Implement Layer 3 and verify npm run check && npm test pass."
```
