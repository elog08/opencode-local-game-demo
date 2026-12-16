# Layer 3 Prompt — Game Feel ("Juice"), Edge-Triggered Web Audio & Regression Proof

Run with:
```zsh
opencode run --standalone --auto -m local-ollama/qwen4:35b-a3b-ud-iq3_s-256k#low \
  -f prompts/03-layer3-juice-audio.md "Implement Layer 3 and verify all tests pass."
```

## Spec

Upgrade the playable game from functional to genuinely fun, with zero external assets:

1. **`src/audio.mjs` — Procedural Web Audio Synthesizer:**
   - Synthesize crisp arcade SFX via Web Audio API (`shoot`, `ricochet` harmonic ping, `hit`, `kill` with **combo-scaled pitch escalation**, `dash` whoosh, `wave` arpeggio, `playerHit` thud, `gameover` descending synth chord).
   - Safe browser audio unlock on first user gesture (`unlock()`), `M` mute toggle (`toggleMute()`), and smooth gain envelopes (no clicks/pops).
2. **Wire Edge-Triggered Events + Juice (`src/main.mjs` & `src/render.mjs`):**
   - Call `consumeEvents(sim)` exactly once per simulation step so every event fires **strictly once** (zero audio looping on `gameover` or `paused`).
   - Add micro-hitstop (`25-45ms`) on kills & player hits, decaying directional screen shake, subtle impact flash, glowing ricochet sparks, floating score popups (`+150 x3`, `RICOCHET!`), and a live `SFX ON / MUTED (M)` HUD pill.
3. **`tests/audio_events.test.mjs` — Automated Layer 3 Verification:**
   - Drive `src/sim.mjs` with a mock audio recorder and assert:
     - `shoot`, `ricochet`, `kill`, `dash`, and `gameover` events fire cleanly through the exact event dispatcher.
     - Stepping 120 frames after `gameover` invokes `audio.gameover()` **strictly 1 time** (proving the game-over audio loop is impossible).
     - Restarting resets events cleanly and allows the next game's events to fire.
   - Run `npm run check && npm test` until 100% green.
