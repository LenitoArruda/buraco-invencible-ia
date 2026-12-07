# Buraco · Invencible AI

Buraco (a custom variant of the Brazilian rummy-style card game) running in the browser, with an AI that
**learns by playing against itself**. The game canvas is on the left; the training panel is on the right
(start/stop, speed slider, live stats, real-time neural network graph, evolution charts, manual play and
"best AI plays").

> **About the "LLM":** the model here is a **small neural network (MLP) evolved by neuroevolution**, not a language
> model. The seeded RNG (`mulberry32`) comes from `coders-modulo-5-mini-claude/src/random.ts`. The reference project's
> dense layers + `tanh` + Adam were replaced by evolution, because there is no gradient for "win the game".
> Results are **measured** (the panel shows win rates against fixed opponents); there is no guarantee of invincibility.
> The in-app interface is in Portuguese.

## Running

Open `index.html` directly in a browser (plain scripts, no build step) **or**:

```bash
npm start                # node serve.mjs → http://localhost:5174
npm test                 # engine tests (sequence validator + thousands of simulated games)
npm run train:headless   # trains without a UI and prints the evolution (~1.2 s per generation)
```

## How training works

1. **Population:** 33 players = center θ + σ·ε (mirrored pairs +ε/−ε) + the center itself.
2. **Evaluation:** every player plays the *same deals* (each deal in both seats) against the frozen heuristic and the
   previous best model (self-play) — a paired comparison with less noise.
3. **Selection:** the top 25% are recombined (rank-weighted average) into the new center.
4. **Benchmark:** the new center plays 40 games against the heuristic and 16 against a random player (fixed seeds).
   This is what the chart shows and what defines the "best model". σ decays slowly; after 12 generations without
   progress it returns to the best model.
5. Repeats **forever** until you press *Stop*. State is saved to `localStorage` (survives page reloads).

**The policy:** the network scores each legal move (draw, take discard pile, extend a meld, lay a new meld, discard)
and plays the highest-scoring one. Input = 40 state features + 23 move features; layers 16 → 8 → 1, plus a direct
linear (*skip*) connection initialized with a Buraco heuristic, which evolution then tunes (1,232 weights).

Typical measured result (headless, 60 generations, 300 unseen games): **~55–58% win rate against the heuristic**
and ~95% against the random player. It is a real but modest and noisy improvement; longer training helps little
after a plateau.

## Implemented rules (what the spec left open)

- 104 cards (2 decks), **no deck jokers**; the **2 is wild** (and is natural at position 2 of its own suit's sequence).
- 11-card hands; 2 mortos of 11; the discard pile starts with 1 card. **Same-suit sequences only** (no sets);
  A can be low (A-2-3) or high (Q-K-A); at most 1 wild per meld; melds of 3 to 14 cards.
- Taking the discard pile takes all its cards and **requires using the top card** in a meld that turn (the move is
  only allowed if that is possible).
- Emptying your hand without having taken the morto → take the morto and keep playing. **Going out (bater)** = empty
  hand + morto taken + a **clean canasta**. The engine blocks moves that would leave a team unable to discard or go out.
- A round ends on going out or when the **stock runs out** (the morto does not become stock).
- Scoring: A=15, 2=20, 3–7=5, 8–K=10; clean canasta +200, dirty +100; going out +100; −100 if the team never took the
  morto; cards left in hand count against you.
- Engine supports **teams**: 2 players (1v1, used by the UI) or 4 (pairs, seats 0/2 vs 1/3 — covered by tests, no UI yet).
- Manual play: rounds accumulate to a target (1500/3000/5000); the hint button uses the best model.

## Structure

```
index.html · styles.css · serve.mjs
src/rng.js        seeded RNG (from the reference project)
src/engine.js     rules: sequence validation, legal moves, scoring
src/ai.js         features, network (wide & deep), heuristic, bots
src/evolution.js  evolution strategy + benchmark + persistence
src/table.js      canvas table rendering and clicks
src/netviz.js     network graph, charts, population strip
src/app.js        controller: incremental training, game modes, panel
test/             engine tests and headless training
```
