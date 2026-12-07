// Benchmark/treino headless: node test/train.bench.js [geracoes]
require("../src/rng.js");
require("../src/engine.js");
require("../src/ai.js");
require("../src/evolution.js");
const { Evolution, AI } = globalThis.BR;

const gens = Number(process.argv[2] || 10);
const ev = new Evolution({ popSize: Number(process.argv[3] || 33), games: Number(process.argv[4] || 12) });
// tempo de uma partida
let t0 = performance.now();
const rng = new globalThis.BR.Rng(1);
const h = AI.heuristicBot(), r = AI.randomBot();
let steps = 0;
for (let i = 0; i < 30; i++) steps += AI.playGame(i, [h, h], rng).steps;
console.log(`heurística vs heurística: ${((performance.now() - t0) / 30).toFixed(1)} ms/partida, ${(steps / 30).toFixed(0)} jogadas`);
// heurística vs aleatório
let w = 0;
for (let i = 0; i < 60; i++) {
  const s = AI.playGame(i, i % 2 ? [h, r] : [r, h], rng);
  const hs = i % 2 ? 0 : 1;
  if (s.scores[hs] > s.scores[1 - hs]) w++;
}
console.log(`heurística vence aleatório: ${w}/60`);

t0 = performance.now();
let done = 0;
while (done < gens) {
  if (ev.step(50)) {
    done++;
    const c = ev.stats.champion;
    console.log(`gen ${ev.gen - 1} fit=${c.fitness.toFixed(2)} vsH=${(c.wrH * 100).toFixed(0)}% vsR=${(c.wrR * 100).toFixed(0)}% saldoH=${c.dH.toFixed(0)} σ=${ev.sigma.toFixed(3)} t=${((performance.now() - t0) / 1000).toFixed(1)}s`);
  }
}
console.log("melhor:", ev.bestEver && { gen: ev.bestEver.gen, wrH: ev.bestEver.wrH, wrR: ev.bestEver.wrR });

// avaliação "verdadeira" do melhor modelo com 300 partidas em sementes inéditas
{
  const H = AI.heuristicBot(), R = AI.randomBot();
  const best = AI.netBot(ev.bestGenome());
  const cur = AI.netBot(ev.mean);
  const rng2 = new globalThis.BR.Rng(77);
  const test = (bot, opp, n) => {
    let w = 0, d = 0;
    for (let i = 0; i < n; i++) {
      const seat = i % 2;
      const s = AI.playGame(900000 + (i >> 1) * 17, seat ? [opp, bot] : [bot, opp], rng2);
      const df = s.scores[seat] - s.scores[1 - seat];
      d += df; w += df > 0 ? 1 : df === 0 ? 0.5 : 0;
    }
    return `${((w / n) * 100).toFixed(1)}% (saldo ${(d / n).toFixed(0)})`;
  };
  console.log("TESTE 300 jogos — melhor vs heurística:", test(best, H, 300), "| centro atual vs heurística:", test(cur, H, 300), "| melhor vs aleatório:", test(best, R, 100));
}
