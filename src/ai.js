/*
 * Política neural do Buraco.
 *
 * NÃO é um modelo de linguagem: é uma rede neural pequena (MLP) que dá uma NOTA a cada jogada legal
 * (action-scoring). A jogada de maior nota é a escolhida. A rede é "wide & deep":
 *   nota = skip·x  +  W3·tanh(W2·tanh(W1·x + b1) + b2) + b3
 * onde x = [features do estado (40) | features da jogada (23)].
 * A camada `skip` (linear direta) nasce com pesos de uma heurística de Buraco; a evolução ajusta tudo.
 */
(function (g) {
  const BR = (g.BR = g.BR || {});
  const E = BR.Engine;

  /* ---------------- dimensões ---------------- */
  const NS = 40; // features de estado
  const NA = 23; // features de jogada
  const NIN = NS + NA;
  const H1 = 16;
  const H2 = 8;

  const OFF = {};
  let o = 0;
  OFF.W1 = o; o += NIN * H1;
  OFF.b1 = o; o += H1;
  OFF.W2 = o; o += H1 * H2;
  OFF.b2 = o; o += H2;
  OFF.W3 = o; o += H2;
  OFF.b3 = o; o += 1;
  OFF.skip = o; o += NIN;
  const NGENES = o;

  // nomes das features de jogada (índices em A)
  const A = {
    draw: 0, pile: 1, add: 2, new: 3, discard: 4,
    points: 5, wild: 6, lenAfter: 7, mkCanastra: 8, mkClean: 9, wildUse: 10,
    handAfter: 11, empties: 12, count: 13, pts: 14, connect: 15, pair: 16,
    oppUse: 17, fitsOwn: 18, rank: 19, stockFlag: 20, endFlag: 21, pileFit: 22,
  };
  const S = {
    hand: 0, stock: 1, discard: 2, myMorto: 3, opMorto: 4, myMelds: 5, myClean: 6, myDirty: 7,
    opClean: 8, opDirty: 9, opHand: 10, myMeldCards: 11, opMeldCards: 12, phaseDraw: 13, mustUse: 14,
    wilds: 15, rank0: 16, suit0: 29, topRank: 33, topWild: 34, topFits: 35, meldDiff: 36,
    hasClean: 37, handPts: 38, bias: 39,
  };

  const STATE_LABELS = [
    "mão", "monte", "lixo", "meu morto", "morto adv.", "meus jogos", "minhas limpas", "minhas sujas",
    "limpas adv.", "sujas adv.", "mão adv.", "cartas mesa", "cartas adv.", "fase compra", "uso obrig.",
    "curingas", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K",
    "♠", "♥", "♦", "♣", "topo lixo", "topo curinga", "topo encaixa", "dif. mesa", "tenho limpa", "pts mão", "bias",
  ];
  const ACTION_LABELS = [
    "comprar", "pegar lixo", "completar", "novo jogo", "descartar", "pontos", "curinga", "tam. jogo",
    "faz canastra", "canastra limpa", "usa curinga", "mão após", "esvazia", "nº cartas", "pts baixados",
    "conexão", "par", "adv. usa", "encaixa meu", "rank", "monte/uso", "bater", "lixo encaixa",
  ];

  /* ---------------- features ---------------- */

  function makeCtx(s, seat) {
    const team = E.teamOf(seat);
    const hand = s.hands[seat];
    const counts = new Map();
    const bySuit = [[], [], [], []];
    for (const id of hand) {
      const k = E.keyOf(id);
      counts.set(k, (counts.get(k) || 0) + 1);
      bySuit[E.suitOf(id)].push(E.rankOf(id));
    }
    return { s, seat, team, hand, melds: s.melds[team], opMelds: s.melds[1 - team], counts, bySuit, opCache: new Map() };
  }

  function stateFeatures(ctx, out) {
    const { s, seat, team, hand } = ctx;
    out.fill(0);
    const op = 1 - team;
    const meldCards = (t) => s.melds[t].reduce((n, m) => n + m.cards.length, 0);
    const clean = (t) => s.melds[t].filter(E.isClean).length;
    const dirty = (t) => s.melds[t].filter((m) => E.isCanastra(m) && !E.isClean(m)).length;
    out[S.hand] = hand.length / 30;
    out[S.stock] = s.stock.length / 60;
    out[S.discard] = s.discard.length / 30;
    out[S.myMorto] = s.mortoTaken[team] ? 1 : 0;
    out[S.opMorto] = s.mortoTaken[op] ? 1 : 0;
    out[S.myMelds] = s.melds[team].length / 8;
    out[S.myClean] = clean(team) / 3;
    out[S.myDirty] = dirty(team) / 3;
    out[S.opClean] = clean(op) / 3;
    out[S.opDirty] = dirty(op) / 3;
    out[S.opHand] = s.hands[(seat + 1) % s.n].length / 30;
    out[S.myMeldCards] = meldCards(team) / 40;
    out[S.opMeldCards] = meldCards(op) / 40;
    out[S.phaseDraw] = s.phase === "draw" ? 1 : 0;
    out[S.mustUse] = s.mustUse != null ? 1 : 0;
    let wilds = 0, pts = 0;
    for (const id of hand) {
      const r = E.rankOf(id);
      if (r === 2) wilds++;
      out[S.rank0 + r - 1] += 0.5;
      out[S.suit0 + E.suitOf(id)] += 0.1;
      pts += E.cardPoints(id);
    }
    out[S.wilds] = wilds / 4;
    if (s.discard.length) {
      const top = s.discard[s.discard.length - 1];
      out[S.topRank] = E.rankOf(top) / 13;
      out[S.topWild] = E.rankOf(top) === 2 ? 1 : 0;
      let fits = 0;
      for (const m of ctx.melds) if (E.meldAccepts(m, top)) fits = 1;
      out[S.topFits] = fits;
    }
    const sc = E.liveScores(s);
    out[S.meldDiff] = Math.max(-2, Math.min(2, (sc[team] - sc[op]) / 500));
    out[S.hasClean] = E.hasClean(s, team) ? 1 : 0;
    out[S.handPts] = pts / 300;
    out[S.bias] = 1;
  }

  function opponentUses(ctx, id) {
    const k = E.keyOf(id);
    let v = ctx.opCache.get(k);
    if (v === undefined) {
      v = 0;
      for (const m of ctx.opMelds) if (E.meldAccepts(m, id)) { v = 1; break; }
      ctx.opCache.set(k, v);
    }
    return v;
  }

  function actionFeatures(ctx, a, out) {
    const { s, team, hand } = ctx;
    out.fill(0);
    const handN = hand.length;
    const takesMorto = (after) => (after === 0 ? (s.mortoTaken[team] ? 1 : 0.5) : 0);
    switch (a.type) {
      case "draw":
        out[A.draw] = 1;
        out[A.stockFlag] = s.stock.length / 60;
        out[A.handAfter] = (handN + 1) / 30;
        break;
      case "pile": {
        out[A.pile] = 1;
        const pile = s.discard;
        let pts = 0, fit = 0;
        for (const id of pile) {
          pts += E.cardPoints(id);
          for (const m of ctx.melds) if (E.meldAccepts(m, id)) { fit++; break; }
        }
        out[A.count] = pile.length / 10;
        out[A.pts] = pts / 100;
        out[A.pileFit] = fit / pile.length;
        out[A.handAfter] = (handN + pile.length) / 30;
        out[A.stockFlag] = 1;
        break;
      }
      case "add": {
        out[A.add] = 1;
        const m = ctx.melds[a.meld];
        const len = m.cards.length;
        out[A.points] = E.cardPoints(a.card) / 20;
        out[A.wild] = E.rankOf(a.card) === 2 ? 1 : 0;
        out[A.wildUse] = a.wildUse ? 1 : 0;
        out[A.lenAfter] = (len + 1) / 14;
        if (len + 1 >= 7 && len < 7) {
          out[A.mkCanastra] = 1;
          if (m.wilds === 0 && !a.wildUse) out[A.mkClean] = 1;
        }
        out[A.handAfter] = (handN - 1) / 30;
        out[A.empties] = handN - 1 === 0 ? 1 : 0;
        out[A.pts] = E.cardPoints(a.card) / 100;
        out[A.endFlag] = takesMorto(handN - 1);
        out[A.stockFlag] = s.mustUse === a.card ? 1 : 0;
        break;
      }
      case "new": {
        out[A.new] = 1;
        const n = a.cards.length;
        let pts = 0;
        for (const id of a.cards) pts += E.cardPoints(id);
        out[A.points] = pts / n / 20;
        out[A.lenAfter] = n / 14;
        out[A.count] = n / 10;
        out[A.wildUse] = a.wilds;
        if (n >= 7) {
          out[A.mkCanastra] = 1;
          if (!a.wilds) out[A.mkClean] = 1;
        }
        out[A.handAfter] = (handN - n) / 30;
        out[A.empties] = handN - n === 0 ? 1 : 0;
        out[A.pts] = pts / 100;
        out[A.endFlag] = takesMorto(handN - n);
        out[A.stockFlag] = s.mustUse != null && a.cards.includes(s.mustUse) ? 1 : 0;
        break;
      }
      case "discard": {
        out[A.discard] = 1;
        const id = a.card;
        const r = E.rankOf(id), su = E.suitOf(id);
        out[A.points] = E.cardPoints(id) / 20;
        out[A.wild] = r === 2 ? 1 : 0;
        let near = 0;
        for (const r2 of ctx.bySuit[su]) {
          const d = Math.abs(r2 - r);
          const dh = Math.abs((r2 === 1 ? 14 : r2) - (r === 1 ? 14 : r));
          if ((d >= 1 && d <= 2) || (dh >= 1 && dh <= 2)) near++;
        }
        out[A.connect] = Math.min(1, near / 3);
        out[A.pair] = (ctx.counts.get(E.keyOf(id)) || 0) > 1 ? 1 : 0;
        out[A.oppUse] = opponentUses(ctx, id);
        let fits = 0;
        for (const m of ctx.melds) if (E.meldAccepts(m, id)) { fits = 1; break; }
        out[A.fitsOwn] = fits;
        out[A.rank] = r / 13;
        out[A.handAfter] = (handN - 1) / 30;
        out[A.empties] = handN - 1 === 0 ? 1 : 0;
        out[A.endFlag] = takesMorto(handN - 1);
        break;
      }
    }
  }

  /* ---------------- rede ---------------- */

  function heuristicGenome() {
    const w = new Float32Array(NGENES);
    const sk = (idx, v) => { w[OFF.skip + NS + idx] = v; };
    sk(A.draw, 0.0); sk(A.pile, 0.1);
    sk(A.add, 3.0); sk(A.new, 2.0);
    sk(A.points, 0.5); sk(A.wild, -4); sk(A.wildUse, -1.5);
    sk(A.lenAfter, 0.3); sk(A.mkCanastra, 0.8); sk(A.mkClean, 1.2);
    sk(A.count, 0.5); sk(A.pts, 1.5);
    sk(A.connect, -2.0); sk(A.pair, -1.2); sk(A.oppUse, -2.0); sk(A.fitsOwn, -3.0);
    sk(A.endFlag, 6.0); sk(A.pileFit, 2.0);
    // a heurística "compra do lixo" quando as cartas encaixam nos jogos (connect é reutilizado como fração que encaixa)
    return w;
  }

  /** Cria um genoma: heurística + ruído. sigma=0 devolve a heurística pura. */
  function randomGenome(rng, sigma = 0.3, skipSigma = 0.15) {
    const w = heuristicGenome();
    if (sigma === 0) return w;
    for (let i = OFF.W1; i < OFF.skip; i++) w[i] = rng.normal(0, i >= OFF.W3 ? sigma * 0.5 : sigma);
    for (let i = OFF.b1; i < OFF.W2; i++) w[i] = 0;
    for (let i = OFF.skip; i < NGENES; i++) w[i] += rng.normal(0, skipSigma);
    return w;
  }

  class Policy {
    constructor(genome) {
      this.w = genome;
      this.base1 = new Float32Array(H1);
      this.skipS = 0;
      this.h1 = new Float32Array(H1);
      this.h2 = new Float32Array(H2);
    }
    prepare(sv) {
      const w = this.w, base = this.base1;
      for (let j = 0; j < H1; j++) base[j] = w[OFF.b1 + j];
      let sk = 0;
      for (let i = 0; i < NS; i++) {
        const x = sv[i];
        if (x === 0) continue;
        const row = OFF.W1 + i * H1;
        for (let j = 0; j < H1; j++) base[j] += x * w[row + j];
        sk += x * w[OFF.skip + i];
      }
      this.skipS = sk;
    }
    score(av) {
      const w = this.w, h1 = this.h1, h2 = this.h2;
      for (let j = 0; j < H1; j++) h1[j] = this.base1[j];
      let sk = this.skipS;
      for (let i = 0; i < NA; i++) {
        const x = av[i];
        if (x === 0) continue;
        const row = OFF.W1 + (NS + i) * H1;
        for (let j = 0; j < H1; j++) h1[j] += x * w[row + j];
        sk += x * w[OFF.skip + NS + i];
      }
      for (let j = 0; j < H1; j++) h1[j] = Math.tanh(h1[j]);
      let out = w[OFF.b3] + sk;
      for (let k = 0; k < H2; k++) {
        let v = w[OFF.b2 + k];
        for (let j = 0; j < H1; j++) v += h1[j] * w[OFF.W2 + j * H2 + k];
        v = Math.tanh(v);
        h2[k] = v;
        out += v * w[OFF.W3 + k];
      }
      return out;
    }
  }

  const sBuf = new Float32Array(NS);
  const aBuf = new Float32Array(NA);

  /** Escolhe a jogada. bot = {kind:'net', policy} | {kind:'random'}. trace opcional p/ visualização. */
  function chooseAction(bot, s, rng, trace) {
    const acts = E.legalActions(s);
    if (acts.length === 0) return null;
    if (acts.length === 1 && !trace) return acts[0];
    if (bot.kind === "random") return acts[rng.int(acts.length)];
    const ctx = makeCtx(s, s.turn);
    stateFeatures(ctx, sBuf);
    const pol = bot.policy;
    pol.prepare(sBuf);
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < acts.length; i++) {
      actionFeatures(ctx, acts[i], aBuf);
      const sc = pol.score(aBuf) + rng.next() * 1e-6;
      if (sc > bestScore) { bestScore = sc; best = i; }
    }
    if (trace) {
      actionFeatures(ctx, acts[best], aBuf);
      pol.score(aBuf);
      trace.x = new Float32Array(NIN);
      trace.x.set(sBuf, 0);
      trace.x.set(aBuf, NS);
      trace.h1 = Float32Array.from(pol.h1);
      trace.h2 = Float32Array.from(pol.h2);
      trace.out = bestScore;
      trace.action = acts[best];
      trace.count = acts.length;
    }
    return acts[best];
  }

  const netBot = (genome) => ({ kind: "net", policy: new Policy(genome) });
  const randomBot = () => ({ kind: "random" });
  const heuristicBot = () => netBot(heuristicGenome());

  /** Joga uma rodada entre bots (bots[seat]). Retorna o estado final. */
  function playGame(seed, bots, rng, opts) {
    const s = E.newGame(seed, opts);
    // o assento inicial alterna com a semente para não favorecer ninguém
    s.turn = seed % s.n;
    while (!s.over) {
      const a = chooseAction(bots[s.turn], s, rng, null);
      if (!a) { s.over = true; s.endReason = "sem jogadas"; break; }
      E.apply(s, a);
    }
    return s;
  }

  BR.AI = {
    NS, NA, NIN, H1, H2, OFF, NGENES, A, S, STATE_LABELS, ACTION_LABELS,
    makeCtx, stateFeatures, actionFeatures, heuristicGenome, randomGenome, Policy,
    chooseAction, netBot, randomBot, heuristicBot, playGame,
  };
})(typeof window !== "undefined" ? window : globalThis);
