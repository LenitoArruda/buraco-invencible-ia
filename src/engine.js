/*
 * Motor do Buraco (regras customizadas).
 *
 * - 2 baralhos (104 cartas, sem coringas de baralho); o 2 é curinga.
 * - 2 a 4 jogadores. Com 4, os assentos 0/2 e 1/3 formam duplas. Jogos, morto e pontos
 *   são guardados POR TIME (time = assento % 2). Com 2 jogadores cada um é seu time.
 * - Só sequências do mesmo naipe (sem trincas, estilo STBL). No máximo 1 curinga por jogo.
 * - Pegar o lixo exige usar a carta do topo em um jogo na mesma vez.
 * - Esvaziar a mão sem ter pegado o morto => pega o morto. Bater = mão vazia + morto pego + canastra limpa.
 * - Fim da rodada: bater, ou monte de compras esgotado (o morto NÃO vira monte).
 */
(function (g) {
  const BR = (g.BR = g.BR || {});

  const SUITS = ["♠", "♥", "♦", "♣"];
  const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const MAX_STEPS = 700;

  const rankOf = (id) => ((id % 52) % 13) + 1; // 1=A ... 13=K
  const suitOf = (id) => ((id % 52) / 13) | 0;
  const keyOf = (id) => id % 52;
  const cardPoints = (id) => {
    const r = rankOf(id);
    return r === 1 ? 15 : r === 2 ? 20 : r <= 7 ? 5 : 10;
  };
  const cardName = (id) => RANKS[rankOf(id)] + SUITS[suitOf(id)];
  const teamOf = (seat) => seat % 2;

  /* ---------------- validação de sequências ---------------- */

  function place(naturals, wildIds, n) {
    const aces = [];
    const others = [];
    for (const id of naturals) (rankOf(id) === 1 ? aces : others).push(id);
    if (aces.length > 2) return null;
    for (let start = 1; start + n - 1 <= 14; start++) {
      const end = start + n - 1;
      const pos = new Array(15).fill(-1);
      let ok = true;
      for (const id of others) {
        const r = rankOf(id);
        if (r < start || r > end || pos[r] >= 0) { ok = false; break; }
        pos[r] = id;
      }
      if (!ok) continue;
      if (aces.length === 1) {
        if (start === 1) pos[1] = aces[0];
        else if (end === 14) pos[14] = aces[0];
        else continue;
      } else if (aces.length === 2) {
        if (start === 1 && end === 14) { pos[1] = aces[0]; pos[14] = aces[1]; } else continue;
      }
      const order = [];
      let wi = 0;
      for (let q = start; q <= end; q++) {
        if (pos[q] >= 0) order.push({ id: pos[q], pos: q, wild: false });
        else {
          if (wi >= wildIds.length) { ok = false; break; }
          order.push({ id: wildIds[wi++], pos: q, wild: true });
        }
      }
      if (!ok || wi !== wildIds.length) continue;
      return order;
    }
    return null;
  }

  /** Valida cartas como sequência do naipe `suit`. Retorna {wilds, order} ou null. */
  function analyze(ids, suit) {
    const n = ids.length;
    if (n < 3 || n > 14) return null;
    const fixedWild = [];
    const nat = [];
    const twos = [];
    for (const id of ids) {
      const r = rankOf(id), s = suitOf(id);
      if (r === 2) (s === suit ? twos : fixedWild).push(id);
      else if (s === suit) nat.push(id);
      else return null;
    }
    let best = null;
    const T = twos.length;
    for (let mask = 0; mask < 1 << T; mask++) {
      const wildIds = fixedWild.slice();
      const naturals = nat.slice();
      for (let i = 0; i < T; i++) ((mask >> i) & 1 ? wildIds : naturals).push(twos[i]);
      if (wildIds.length > 1) continue;
      if (best && best.wilds <= wildIds.length) continue;
      const order = place(naturals, wildIds, n);
      if (order) best = { wilds: wildIds.length, order };
    }
    return best;
  }

  function refreshMeld(m, a) {
    m.wilds = a.wilds;
    m.order = a.order;
    m.cards = a.order.map((o) => o.id);
    m.min = a.order[0].pos;
    m.max = a.order[a.order.length - 1].pos;
    return m;
  }
  function makeMeld(suit, cards) {
    const a = analyze(cards, suit);
    if (!a) return null;
    return refreshMeld({ suit, cards: cards.slice(), wilds: 0, order: [], min: 0, max: 0 }, a);
  }
  const isCanastra = (m) => m.cards.length >= 7;
  const isClean = (m) => m.cards.length >= 7 && m.wilds === 0;

  /** Pré-checagem barata (sólida): a carta pode entrar no jogo? */
  function meldAccepts(m, id) {
    if (m.cards.length >= 14) return false;
    const r = rankOf(id), su = suitOf(id);
    if (r === 2) {
      if (su !== m.suit) return m.wilds === 0;
      return m.min === 3 || m.wilds === 0;
    }
    if (su !== m.suit) return false;
    if (r === 1) return m.min === 2 || m.max === 13;
    return r === m.min - 1 || r === m.max + 1;
  }
  function guessSuit(cards) {
    const counts = [0, 0, 0, 0];
    for (const id of cards) if (rankOf(id) !== 2) counts[suitOf(id)]++;
    let best = -1;
    for (let s = 0; s < 4; s++) if (counts[s] && (best < 0 || counts[s] > counts[best])) best = s;
    if (best >= 0) return [best];
    return [0, 1, 2, 3];
  }

  /** Candidatos de jogos novos a partir da mão (janelas de 3 + maiores extensões). */
  function genNewMelds(hand, prefer) {
    const out = [];
    const seen = new Set();
    const nat = [0, 1, 2, 3].map(() => Array.from({ length: 15 }, () => []));
    const twos = [];
    for (const id of hand) {
      nat[suitOf(id)][rankOf(id)].push(id);
      if (rankOf(id) === 2) twos.push(id);
    }
    if (prefer != null) {
      const a = nat[suitOf(prefer)][rankOf(prefer)];
      const i = a.indexOf(prefer);
      if (i > 0) { a.splice(i, 1); a.unshift(prefer); }
    }
    for (let s = 0; s < 4; s++) {
      const N = nat[s];
      const pool = twos.filter((id) => suitOf(id) !== s).concat(twos.filter((id) => suitOf(id) === s));
      if (prefer != null && pool.includes(prefer)) {
        pool.splice(pool.indexOf(prefer), 1);
        pool.unshift(prefer);
      }
      for (let start = 1; start <= 12; start++) {
        if (!N[start].length) continue;
        const used = new Set();
        const cards = [];
        let wildIdx = -1;
        let cleanBest = 0, anyBest = 0;
        const push = (len) => {
          const cs = cards.slice(0, len);
          const sig = cs.slice().sort((a, b) => a - b).join(",");
          if (seen.has(sig)) return;
          seen.add(sig);
          out.push({ type: "new", suit: s, cards: cs, wilds: wildIdx >= 0 && wildIdx < len ? 1 : 0 });
        };
        for (let q = start; q <= 14; q++) {
          const r = q === 14 ? 1 : q;
          let c;
          for (const id of N[r]) if (!used.has(id)) { c = id; break; }
          let natural = true;
          if (c === undefined) {
            if (wildIdx >= 0) break;
            for (const id of pool) if (!used.has(id)) { c = id; break; }
            if (c === undefined) break;
            wildIdx = cards.length;
            natural = false;
          }
          used.add(c);
          cards.push(c);
          const len = q - start + 1;
          if (len === 3) push(3);
          if (len > 3 && natural) {
            anyBest = len;
            if (wildIdx < 0) cleanBest = len;
          }
        }
        if (cleanBest > 3) push(cleanBest);
        if (anyBest > 3 && anyBest !== cleanBest) push(anyBest);
      }
    }
    return out;
  }

  /* ---------------- estado ---------------- */

  function newGame(seed, opts = {}) {
    const n = opts.players || 2;
    const rng = new BR.Rng(seed);
    const deck = rng.shuffle(Array.from({ length: 104 }, (_, i) => i));
    const hands = [];
    for (let i = 0; i < n; i++) hands.push(deck.splice(0, 11));
    const mortos = [deck.splice(0, 11), deck.splice(0, 11)];
    const discard = [deck.pop()];
    return {
      n, seed, stock: deck, discard, hands, mortos,
      melds: [[], []], mortoTaken: [false, false],
      turn: 0, phase: "draw", mustUse: null,
      over: false, endReason: "", baterTeam: -1, scores: [0, 0], steps: 0, turns: 0, log: [],
    };
  }

  const hasClean = (s, team, exceptIdx = -1) =>
    s.melds[team].some((m, i) => i !== exceptIdx && isClean(m));

  function endCheck(s, seat, handAfter, cleanAfter, isDiscard) {
    const team = teamOf(seat);
    if (handAfter === 0) {
      if (s.mortoTaken[team] && !cleanAfter) return "Precisa de uma canastra limpa para bater.";
      return null;
    }
    if (handAfter === 1 && !isDiscard && s.mortoTaken[team] && !cleanAfter)
      return "Sem canastra limpa você não poderia descartar a última carta: guarde mais cartas.";
    return null;
  }

  function canTakePile(s, seat) {
    const team = teamOf(seat);
    const pile = s.discard;
    if (!pile.length) return false;
    const top = pile[pile.length - 1];
    const handN = s.hands[seat].length + pile.length;
    const melds = s.melds[team];
    for (let mi = 0; mi < melds.length; mi++) {
      if (!meldAccepts(melds[mi], top)) continue;
      if (!endCheck(s, seat, handN - 1, addOutcome(s, team, mi, melds[mi], top).cleanAfter, false)) return true;
    }
    for (const c of genNewMelds(s.hands[seat].concat(pile), top)) {
      if (!c.cards.includes(top)) continue;
      const cleanAfter = hasClean(s, team) || (c.cards.length >= 7 && c.wilds === 0);
      if (!endCheck(s, seat, handN - c.cards.length, cleanAfter, false)) return true;
    }
    return false;
  }

  function addOutcome(s, team, mi, m, id) {
    const r = rankOf(id), su = suitOf(id);
    const wildUse = r === 2 && !(su === m.suit && m.min === 3);
    const cleanAfter = hasClean(s, team, mi) || (m.cards.length + 1 >= 7 && m.wilds + (wildUse ? 1 : 0) === 0);
    return { wildUse, cleanAfter };
  }

  function actionUses(a, id) {
    return (a.type === "add" && a.card === id) || (a.type === "new" && a.cards.includes(id));
  }

  /** Ações de baixar jogo (sem descartes) da vez atual. */
  function meldActions(s) {
    const seat = s.turn, team = teamOf(seat);
    const hand = s.hands[seat], melds = s.melds[team];
    const acts = [];
    const prefer = s.mustUse;
    for (let mi = 0; mi < melds.length; mi++) {
      const m = melds[mi];
      const seen = new Set();
      for (const id of hand) {
        const k = keyOf(id);
        if (seen.has(k)) continue;
        if (!meldAccepts(m, id)) continue;
        seen.add(k);
        let pick = id;
        if (prefer != null && keyOf(prefer) === k && hand.includes(prefer)) pick = prefer;
        const { wildUse, cleanAfter } = addOutcome(s, team, mi, m, pick);
        if (endCheck(s, seat, hand.length - 1, cleanAfter, false)) continue;
        acts.push({ type: "add", meld: mi, card: pick, wildUse });
      }
    }
    for (const c of genNewMelds(hand, prefer)) {
      const cleanAfter = hasClean(s, team) || (c.cards.length >= 7 && c.wilds === 0);
      if (endCheck(s, seat, hand.length - c.cards.length, cleanAfter, false)) continue;
      acts.push(c);
    }
    return acts;
  }

  function legalActions(s) {
    if (s.over) return [];
    const seat = s.turn, team = teamOf(seat);
    if (s.phase === "draw") {
      const acts = [];
      if (s.stock.length) acts.push({ type: "draw" });
      if (s.discard.length && canTakePile(s, seat)) acts.push({ type: "pile" });
      return acts;
    }
    const hand = s.hands[seat];
    const acts = meldActions(s);
    const blocked = s.mustUse != null && hand.includes(s.mustUse) && acts.some((a) => actionUses(a, s.mustUse));
    if (!blocked) {
      const seen = new Set();
      const clean = hasClean(s, team);
      for (const id of hand) {
        const k = keyOf(id);
        if (seen.has(k)) continue;
        seen.add(k);
        if (endCheck(s, seat, hand.length - 1, clean, true)) continue;
        acts.push({ type: "discard", card: id });
      }
    }
    return acts;
  }

  /** Validação completa (usada na jogada manual). Retorna mensagem de erro ou null. */
  function validateAction(s, a) {
    if (s.over) return "A rodada acabou.";
    const seat = s.turn, team = teamOf(seat), hand = s.hands[seat];
    switch (a.type) {
      case "draw":
        if (s.phase !== "draw") return "Você já comprou nesta vez: baixe jogos e descarte.";
        if (!s.stock.length) return "O monte acabou.";
        return null;
      case "pile":
        if (s.phase !== "draw") return "Você já comprou nesta vez: baixe jogos e descarte.";
        if (!s.discard.length) return "O lixo está vazio.";
        if (!canTakePile(s, seat)) return "Para pegar o lixo é preciso usar a carta do topo em um jogo (novo ou da mesa).";
        return null;
      case "add": {
        if (s.phase !== "play") return "Compre uma carta primeiro (monte ou lixo).";
        const m = s.melds[team][a.meld];
        if (!m) return "Jogo inexistente.";
        if (!hand.includes(a.card)) return "Carta não está na sua mão.";
        const an = analyze(m.cards.concat(a.card), m.suit);
        if (!an) return "Essa carta não encaixa nesse jogo.";
        const cleanAfter = hasClean(s, team, a.meld) || (an.order.length >= 7 && an.wilds === 0);
        return endCheck(s, seat, hand.length - 1, cleanAfter, false);
      }
      case "new": {
        if (s.phase !== "play") return "Compre uma carta primeiro (monte ou lixo).";
        const cards = a.cards;
        if (!cards || cards.length < 3) return "Um jogo precisa de ao menos 3 cartas.";
        if (new Set(cards).size !== cards.length || !cards.every((c) => hand.includes(c))) return "Seleção inválida.";
        let found = null;
        for (const su of a.suit != null ? [a.suit] : guessSuit(cards)) {
          const an = analyze(cards, su);
          if (an && (!found || an.wilds < found.an.wilds)) found = { su, an };
        }
        if (!found) return "Não é uma sequência válida: mesmo naipe, cartas seguidas e no máximo 1 curinga (2).";
        a.suit = found.su;
        const cleanAfter = hasClean(s, team) || (cards.length >= 7 && found.an.wilds === 0);
        return endCheck(s, seat, hand.length - cards.length, cleanAfter, false);
      }
      case "discard": {
        if (s.phase !== "play") return "Compre uma carta primeiro (monte ou lixo).";
        if (!hand.includes(a.card)) return "Carta não está na sua mão.";
        if (s.mustUse != null && hand.includes(s.mustUse) && meldActions(s).some((x) => actionUses(x, s.mustUse)))
          return "Use a carta do topo do lixo (" + cardName(s.mustUse) + ") em um jogo antes de descartar.";
        return endCheck(s, seat, hand.length - 1, hasClean(s, team), true);
      }
    }
    return "Ação desconhecida.";
  }

  function removeFrom(arr, id) {
    const i = arr.indexOf(id);
    if (i < 0) throw new Error("carta ausente da mão: " + id);
    arr.splice(i, 1);
  }

  function takeMorto(s, seat) {
    const team = teamOf(seat);
    s.mortoTaken[team] = true;
    const pile = s.mortos.shift() || [];
    s.hands[seat].push(...pile);
    s.log.push("Time " + (team + 1) + " pegou o morto");
  }

  function finish(s, reason, baterTeam) {
    s.over = true;
    s.endReason = reason;
    s.baterTeam = baterTeam;
    s.scores = roundScores(s);
  }

  function afterMeld(s) {
    const seat = s.turn, team = teamOf(seat);
    if (s.hands[seat].length === 0) {
      if (!s.mortoTaken[team]) takeMorto(s, seat);
      else finish(s, "bateu", team);
    }
  }

  /** Aplica uma ação já validada (legalActions / validateAction). */
  function apply(s, a) {
    const seat = s.turn, team = teamOf(seat), hand = s.hands[seat];
    s.steps++;
    switch (a.type) {
      case "draw":
        hand.push(s.stock.pop());
        s.phase = "play";
        s.mustUse = null;
        break;
      case "pile": {
        const top = s.discard[s.discard.length - 1];
        hand.push(...s.discard);
        s.discard = [];
        s.phase = "play";
        s.mustUse = top;
        break;
      }
      case "add": {
        const m = s.melds[team][a.meld];
        removeFrom(hand, a.card);
        const an = analyze(m.cards.concat(a.card), m.suit);
        if (!an) throw new Error("add inválido");
        refreshMeld(m, an);
        if (s.mustUse === a.card) s.mustUse = null;
        afterMeld(s);
        break;
      }
      case "new": {
        for (const c of a.cards) removeFrom(hand, c);
        const m = makeMeld(a.suit, a.cards);
        if (!m) throw new Error("new inválido");
        s.melds[team].push(m);
        if (a.cards.includes(s.mustUse)) s.mustUse = null;
        afterMeld(s);
        break;
      }
      case "discard": {
        removeFrom(hand, a.card);
        s.discard.push(a.card);
        s.mustUse = null;
        if (hand.length === 0) {
          if (!s.mortoTaken[team]) takeMorto(s, seat);
          else { finish(s, "bateu", team); break; }
        }
        s.turn = (seat + 1) % s.n;
        s.phase = "draw";
        s.turns++;
        if (!s.stock.length && !(s.discard.length && canTakePile(s, s.turn))) finish(s, "monte acabou", -1);
        break;
      }
      default:
        throw new Error("ação desconhecida " + a.type);
    }
    if (!s.over && s.steps >= MAX_STEPS) finish(s, "limite de jogadas", -1);
  }

  function meldPoints(m) {
    let p = 0;
    for (const c of m.cards) p += cardPoints(c);
    if (m.cards.length >= 7) p += m.wilds === 0 ? 200 : 100;
    return p;
  }

  function roundScores(s) {
    const out = [0, 0];
    for (let t = 0; t < 2; t++) {
      for (const m of s.melds[t]) out[t] += meldPoints(m);
      if (s.baterTeam === t) out[t] += 100;
      if (!s.mortoTaken[t]) out[t] -= 100;
    }
    for (let seat = 0; seat < s.n; seat++)
      for (const c of s.hands[seat]) out[teamOf(seat)] -= cardPoints(c);
    return out;
  }

  BR.Engine = {
    SUITS, RANKS, rankOf, suitOf, keyOf, cardPoints, cardName, teamOf,
    analyze, makeMeld, meldAccepts, genNewMelds, guessSuit, isClean, isCanastra, meldPoints,
    newGame, legalActions, meldActions, validateAction, apply, canTakePile, hasClean,
    liveScores: roundScores,
  };
})(typeof window !== "undefined" ? window : globalThis);
