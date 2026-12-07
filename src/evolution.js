/*
 * Neuroevolução (estratégia evolutiva (μ/μ_w, λ) com amostragem espelhada) + self-play.
 * Roda "infinitamente" até o usuário parar.
 *
 * Cada geração:
 *   1. nasce uma população de λ jogadores = centro θ + σ·ε (pares espelhados +ε/−ε, mais o próprio centro);
 *   2. todos jogam as MESMAS partidas (mesmas mãos) contra a heurística congelada e contra o melhor modelo
 *      anterior (self-play) — assim a comparação entre indivíduos é "pareada" e menos ruidosa;
 *   3. fitness = saldo de pontos normalizado + vitórias;
 *   4. seleção: os μ melhores são recombinados (média ponderada por ranking) e viram o novo centro;
 *   5. o novo centro é medido contra adversários FIXOS (heurística e aleatório) com sementes fixas.
 * σ se adapta ao progresso desse benchmark. Se o centro ficar estagnado, volta ao melhor modelo já visto.
 *
 * O treino é incremental: step(ms) executa um pedaço do trabalho e devolve o controle à interface.
 */
(function (g) {
  const BR = (g.BR = g.BR || {});
  const AI = BR.AI;

  const BENCH_H = 40; // partidas do benchmark contra a heurística
  const BENCH_R = 16; // partidas do benchmark contra o aleatório
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

  function duel(botA, botB, seed, aSeat, rng) {
    const bots = aSeat === 0 ? [botA, botB] : [botB, botA];
    const s = AI.playGame(seed, bots, rng);
    const diff = s.scores[aSeat] - s.scores[1 - aSeat];
    return { diff, win: diff > 0 ? 1 : diff === 0 ? 0.5 : 0, state: s };
  }

  // escala de mutação por região do genoma (a camada skip carrega a heurística: mexe-se mais nela)
  function mutationScale() {
    const sc = new Float32Array(AI.NGENES);
    sc.fill(0.6);
    for (let i = AI.OFF.skip; i < AI.NGENES; i++) sc[i] = 1.0;
    return sc;
  }

  class Evolution {
    constructor(opts = {}) {
      this.pairs = Math.max(2, Math.floor(((opts.popSize || 33) - 1) / 2));
      this.popSize = 1 + 2 * this.pairs;
      this.games = opts.games || 12;
      this.mu = Math.max(2, Math.round(this.popSize * 0.25));
      this.seed = opts.seed || 20260101;
      this.scale = mutationScale();
      this.heur = AI.heuristicBot();
      this.rand = AI.randomBot();
      this.reset();
    }

    reset() {
      this.rng = new BR.Rng(this.seed);
      this.mean = AI.randomGenome(this.rng, 0.3, 0); // heurística + rede pequena aleatória
      for (let i = AI.OFF.W3; i < AI.OFF.W3 + AI.H2; i++) this.mean[i] *= 0.3;
      this.gen = 0;
      this.sigma = 0.12;
      this.history = [];
      this.bestEver = null;
      this.sinceBest = 0;
      this.totalGames = 0;
      this.trainMs = 0;
      this.events = [];
      this.stats = { champion: null };
      this.rank = null;
      this.beginGeneration();
    }

    beginGeneration() {
      const n = AI.NGENES, rng = this.rng;
      this.pop = [Float32Array.from(this.mean)];
      this.eps = [null];
      for (let p = 0; p < this.pairs; p++) {
        const eps = new Float32Array(n);
        for (let i = 0; i < n; i++) eps[i] = rng.normal() * this.scale[i];
        const a = new Float32Array(n), b = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          a[i] = this.mean[i] + this.sigma * eps[i];
          b[i] = this.mean[i] - this.sigma * eps[i];
        }
        this.pop.push(a, b);
        this.eps.push(eps, eps);
      }
      this.policies = this.pop.map((w) => AI.netBot(w));
      this.fit = new Float64Array(this.popSize);
      this.diffAvg = new Float64Array(this.popSize);
      this.winAvg = new Float64Array(this.popSize);
      this.evalIdx = 0;
      this.phase = "eval";
      this.genSeeds = [];
      for (let k = 0; k < this.games; k++) this.genSeeds.push((this.seed + this.gen * 7919 + (k >> 1) * 104729) >>> 0); // mãos espelhadas: cada mão é jogada nos dois assentos
      // adversário de cada partida: igual para todos os indivíduos (comparação pareada)
      this.selfBot = this.bestEver && this.gen % 1 === 0 ? AI.netBot(this.bestEver.genome) : this.heur;
      this.genStart = now();
      this.benchIdx = 0;
      this.benchH = { w: 0, n: 0, diff: 0 };
      this.benchR = { w: 0, n: 0, diff: 0 };
      this.genBestIdx = 0;
      this.genBest = -Infinity;
      this.champBot = null;
    }

    evalIndividual(i) {
      const me = this.policies[i];
      let fit = 0, diffSum = 0, wins = 0;
      for (let k = 0; k < this.games; k++) {
        const opp = k % 3 === 2 ? this.selfBot : this.heur;
        const r = duel(me, opp, this.genSeeds[k], k % 2, this.rng);
        fit += clamp(r.diff / 400, -3, 3) + 0.5 * r.win;
        diffSum += r.diff;
        wins += r.win;
        this.totalGames++;
      }
      this.fit[i] = fit / this.games;
      this.diffAvg[i] = diffSum / this.games;
      this.winAvg[i] = wins / this.games;
      if (this.fit[i] > this.genBest) { this.genBest = this.fit[i]; this.genBestIdx = i; }
    }

    /** Seleção + recombinação: o novo centro é a média ponderada dos μ melhores. */
    updateMean() {
      const order = Array.from({ length: this.popSize }, (_, i) => i).sort((a, b) => this.fit[b] - this.fit[a]);
      this.rank = order;
      const mu = this.mu;
      const w = [];
      let sum = 0;
      for (let r = 0; r < mu; r++) { const v = Math.log(mu + 0.5) - Math.log(r + 1); w.push(v); sum += v; }
      const next = new Float32Array(AI.NGENES);
      for (let r = 0; r < mu; r++) {
        const p = this.pop[order[r]], wr = w[r] / sum;
        for (let i = 0; i < next.length; i++) next[i] += wr * p[i];
      }
      this.mean = next;
      this.champBot = AI.netBot(next);
    }

    benchGame(k) {
      const vsH = k < BENCH_H;
      const idx = vsH ? k : k - BENCH_H;
      const seed = (vsH ? 555000 : 777000) + (idx >> 1) * 31;
      const r = duel(this.champBot, vsH ? this.heur : this.rand, seed, idx % 2, this.rng);
      const b = vsH ? this.benchH : this.benchR;
      b.w += r.win; b.n++; b.diff += r.diff;
      this.totalGames++;
    }

    /** Executa trabalho por até `ms` milissegundos. Retorna true se terminou alguma geração. */
    step(ms) {
      const t0 = now();
      let finished = false;
      do {
        if (this.phase === "eval") {
          this.evalIndividual(this.evalIdx++);
          if (this.evalIdx >= this.popSize) {
            this.updateMean();
            this.phase = "bench";
          }
        } else if (this.phase === "bench") {
          this.benchGame(this.benchIdx++);
          if (this.benchIdx >= BENCH_H + BENCH_R) {
            this.finishGeneration();
            finished = true;
          }
        }
      } while (now() - t0 < ms);
      this.trainMs += now() - t0;
      return finished;
    }

    finishGeneration() {
      let sum = 0;
      for (let i = 0; i < this.popSize; i++) sum += this.fit[i];
      const avg = sum / this.popSize;
      const wrH = this.benchH.w / this.benchH.n;
      const wrR = this.benchR.w / this.benchR.n;
      const dH = this.benchH.diff / this.benchH.n;
      const dR = this.benchR.diff / this.benchR.n;
      const benchScore = 0.7 * wrH + 0.3 * wrR + clamp(dH / 4000, -0.1, 0.1);

      let improved = false;
      if (!this.bestEver || benchScore > this.bestEver.benchScore) {
        this.bestEver = { genome: Float32Array.from(this.mean), benchScore, gen: this.gen, wrH, wrR, dH, dR, fitness: this.genBest };
        improved = true;
        this.sinceBest = 0;
        this.log(`Geração ${this.gen}: novo melhor modelo — vence heurística ${(wrH * 100).toFixed(0)}% · aleatório ${(wrR * 100).toFixed(0)}% (saldo ${dH.toFixed(0)} pts)`);
      } else this.sinceBest++;
      this.stats.champion = { gen: this.gen, fitness: this.genBest, wrH, wrR, dH, dR };

      this.history.push({
        gen: this.gen, best: this.genBest, avg, wrH, wrR, dH, sigma: this.sigma,
        ms: now() - this.genStart, bestEverScore: this.bestEver.benchScore,
      });
      if (this.history.length > 2000) this.history.splice(0, this.history.length - 2000);

      // σ decai devagar (recozimento); o fitness é ruidoso demais para adaptá-lo geração a geração
      this.sigma = Math.max(0.03, this.sigma * 0.992);
      // estagnado por muito tempo: volta ao melhor modelo conhecido
      if (this.sinceBest >= 12) {
        this.mean = Float32Array.from(this.bestEver.genome);
        this.sinceBest = 0;
        this.log(`Geração ${this.gen}: sem progresso — retornando ao melhor modelo (geração ${this.bestEver.gen})`);
      }

      this.gen++;
      this.beginGeneration();
      return improved;
    }

    log(msg) {
      this.events.push({ t: Date.now(), msg });
      if (this.events.length > 60) this.events.shift();
    }

    /** Melhor modelo conhecido (ou a heurística pura, se ainda não há treino). */
    bestGenome() {
      return this.bestEver ? this.bestEver.genome : AI.heuristicGenome();
    }

    /* ---------- persistência ---------- */
    serialize() {
      const r4 = (a) => Array.from(a, (x) => Math.round(x * 1e4) / 1e4);
      return {
        v: 2, gen: this.gen, popSize: this.popSize, games: this.games, sigma: this.sigma, seed: this.seed,
        totalGames: this.totalGames, trainMs: this.trainMs, sinceBest: this.sinceBest,
        history: this.history.slice(-600),
        mean: r4(this.mean),
        bestEver: this.bestEver ? { ...this.bestEver, genome: r4(this.bestEver.genome) } : null,
      };
    }
    restore(d) {
      if (!d || d.v !== 2 || !d.mean || d.mean.length !== AI.NGENES) return false;
      this.gen = d.gen; this.sigma = d.sigma; this.totalGames = d.totalGames || 0; this.trainMs = d.trainMs || 0;
      this.sinceBest = d.sinceBest || 0;
      this.mean = Float32Array.from(d.mean);
      this.history = d.history || [];
      this.bestEver = d.bestEver ? { ...d.bestEver, genome: Float32Array.from(d.bestEver.genome) } : null;
      const last = this.history[this.history.length - 1];
      this.stats.champion = last ? { gen: last.gen, fitness: last.best, wrH: last.wrH, wrR: last.wrR, dH: last.dH } : null;
      this.beginGeneration();
      return true;
    }
  }

  BR.Evolution = Evolution;
  BR.duel = duel;
})(typeof window !== "undefined" ? window : globalThis);
