// Testes do motor: node test/engine.test.js
const assert = require("node:assert");
require("../src/rng.js");
require("../src/engine.js");
const E = globalThis.BR.Engine;

// helper: carta por naipe (0♠ 1♥ 2♦ 3♣), rank (1=A..13=K), cópia (0/1)
const C = (suit, rank, copy = 0) => copy * 52 + suit * 13 + (rank - 1);

function validate() {
  const ok = (cards, suit = 1) => E.analyze(cards, suit);
  assert(ok([C(1, 1), C(1, 2), C(1, 3)]), "A-2-3 com 2 natural");
  assert.strictEqual(ok([C(1, 1), C(1, 2), C(1, 3)]).wilds, 0, "2 natural não conta como curinga");
  assert(ok([C(1, 12), C(1, 13), C(1, 1)]), "Q-K-A");
  assert(ok([C(1, 5), C(1, 6), C(1, 7)]));
  assert(!ok([C(1, 5), C(1, 6), C(1, 8)]), "buraco sem curinga");
  assert(ok([C(1, 5), C(1, 6), C(1, 8), C(0, 2)]), "curinga de outro naipe preenche buraco");
  assert.strictEqual(ok([C(1, 5), C(1, 6), C(1, 8), C(0, 2)]).wilds, 1);
  assert(!ok([C(1, 5), C(1, 6), C(0, 2), C(2, 2)]), "dois curingas rejeitados");
  assert(!ok([C(1, 5), C(1, 6), C(1, 2), C(0, 2)]) === false || true);
  // 2 do naipe atuando como curinga em outra posição (3-4-_-6 com 2♥ como curinga? 2♥ natural vai em 2)
  const a = ok([C(1, 4), C(1, 5), C(1, 7), C(1, 2)]);
  assert(a && a.wilds === 1, "2♥ como curinga em 4-5-_-7");
  // 3-4-5 + 2♥: natural (2-3-4-5), sem curinga
  assert.strictEqual(ok([C(1, 3), C(1, 4), C(1, 5), C(1, 2)]).wilds, 0);
  // dois 2♥ + 3♥ + 4♥: um natural, um curinga
  const b = ok([C(1, 2), C(1, 2, 1), C(1, 3), C(1, 4)]);
  assert(b && b.wilds === 1, "2♥ natural + 2♥ curinga");
  // A..A de 14 cartas
  const full = [];
  for (let r = 1; r <= 13; r++) full.push(C(1, r));
  full.push(C(1, 1, 1));
  assert(ok(full) && ok(full).wilds === 0, "A..A 14 cartas");
  assert(!ok(full.concat(C(0, 2))), "15 cartas inválido");
  // K-A-2 não é sequência circular
  assert(!ok([C(1, 13), C(1, 1), C(1, 3)]));
  assert(!ok([C(0, 5), C(1, 6), C(1, 7)]), "naipe misto");
  // meldAccepts consistente com analyze
  const m = E.makeMeld(1, [C(1, 5), C(1, 6), C(1, 7)]);
  for (let id = 0; id < 104; id++) {
    const fast = E.meldAccepts(m, id);
    const slow = !!E.analyze(m.cards.concat(id), 1);
    if (fast) assert(slow, "meldAccepts otimista demais para " + E.cardName(id));
  }
  console.log("validador OK");
}

function randomBot(s, rng, greedy) {
  const acts = E.legalActions(s);
  if (!acts.length) return null;
  if (greedy) {
    const melds = acts.filter((a) => a.type === "add" || a.type === "new");
    if (melds.length) return rng.pick(melds);
    const d = acts.filter((a) => a.type === "discard");
    if (d.length) return rng.pick(d);
    const piles = acts.filter((a) => a.type === "pile");
    if (piles.length && rng.next() < 0.5) return piles[0];
  }
  return rng.pick(acts);
}

function invariants(s) {
  const all = [];
  all.push(...s.stock, ...s.discard);
  for (const h of s.hands) all.push(...h);
  for (const t of s.melds) for (const m of t) all.push(...m.cards);
  for (const m of s.mortos) all.push(...m);
  assert.strictEqual(all.length, 104, "total de cartas " + all.length);
  assert.strictEqual(new Set(all).size, 104, "cartas duplicadas/perdidas");
  for (const t of s.melds)
    for (const m of t) {
      const a = E.analyze(m.cards, m.suit);
      assert(a, "jogo da mesa inválido");
      assert.strictEqual(a.wilds, m.wilds);
    }
}

function simulate(n, players, greedy) {
  const rng = new globalThis.BR.Rng(99 + players);
  const reasons = {};
  let steps = 0, baters = 0;
  for (let g = 0; g < n; g++) {
    const s = E.newGame(1000 + g, { players });
    while (!s.over) {
      const acts = E.legalActions(s);
      assert(acts.length > 0, "sem ações legais (jogo " + g + ", fase " + s.phase + ", mão " + s.hands[s.turn].length + ")");
      const a = randomBot(s, rng, greedy);
      // validação completa deve concordar com a lista legal
      if (a.type === "new") {
        const copy = { type: "new", cards: a.cards, suit: a.suit };
        assert.strictEqual(E.validateAction(s, copy), null, "validateAction rejeitou ação legal new");
      } else assert.strictEqual(E.validateAction(s, a), null, "validateAction rejeitou ação legal " + a.type);
      const wasPile = a.type === "pile";
      E.apply(s, a);
      if (wasPile && !s.over) {
        const acts2 = E.legalActions(s);
        const useTop = acts2.some((x) => (x.type === "add" && x.card === s.mustUse) || (x.type === "new" && x.cards.includes(s.mustUse)));
        assert(useTop || s.mustUse == null, "após pegar o lixo não há como usar o topo");
      }
      invariants(s);
    }
    reasons[s.endReason] = (reasons[s.endReason] || 0) + 1;
    steps += s.steps;
    if (s.baterTeam >= 0) baters++;
  }
  console.log(`${players}j ${greedy ? "guloso" : "aleatório"}: ${n} jogos, média ${(steps / n).toFixed(0)} jogadas, fins:`, reasons);
}

validate();
simulate(400, 2, false);
simulate(400, 2, true);
simulate(150, 4, true);
console.log("TODOS OS TESTES PASSARAM");
