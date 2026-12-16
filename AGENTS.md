# Local-AI OpenCode Playbook (Small-Model Guardrails)

These rules keep 26B–35B local models fast, focused, and accurate inside OpenCode:

1. **Build strictly one layer at a time (Layer 1 -> Layer 2 -> Layer 3).**
   Do not touch rendering or audio until Layer 1 (`src/sim.mjs` + `tests/sim.test.mjs`) passes `npm test`.
2. **Keep files modular by responsibility (not rigid line counts).**
   Split `src/sim.mjs` (pure simulation), `src/render.mjs` (Canvas 2D), `src/audio.mjs` (Web Audio), and `src/main.mjs` (loop + input). Never waste turns line-golfing working code to hit an arbitrary line limit.
3. **Zero external dependencies / zero bundler.**
   Use plain ES modules (`.mjs`) and Node's built-in `node --test` runner so you get instant deterministic feedback.
4. **Edge-triggered events only.**
   Simulation events (e.g. `shoot`, `ricochet`, `kill`, `gameover`) MUST be drained once per tick (`consumeEvents(sim)`) and cleared even in `paused` / `gameover` states so audio never loops on static screens.
5. **Verify before stopping.**
   Run `npm run check && npm test` after every layer edit and report exact test counts and benchmark ms.
