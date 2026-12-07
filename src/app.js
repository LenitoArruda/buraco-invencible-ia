/* Controlador: treino (loop incremental), partidas (assistir / IA / manual) e painel. */
(function () {
  const { Engine: E, AI, Evolution, Table, NetViz, Charts, PopStrip, Rng } = window.BR;
  const $ = (id) => document.getElementById(id);
  const SAVE_KEY = "br-invencible-ai-v2";

  const ev = new Evolution({});
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (saved && ev.restore(saved)) ev.log(`Treino restaurado do navegador (geração ${ev.gen}).`);
  } catch (e) { /* storage indisponível */ }

  const table = new Table($("table"));
  const netviz = new NetViz($("net"));
  const charts = new Charts($("charts"));
  const strip = new PopStrip($("pop"));
  const rng = new Rng((Math.random() * 2 ** 31) | 0);

  let training = false;
  let trainTimer = null;
  let match = null;
  let lastSave = 0;

  /* ---------------- utilidades ---------------- */
  const speed = () => Number($("speed").value);
  const aiInterval = () => 900 * Math.pow(0.03, (speed() - 1) / 99); // 900ms → ~27ms
  const fmtTime = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ":" : ""}${String(Math.floor((s % 3600) / 60)).padStart(Math.floor(s / 3600) ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  const pct = (v) => (v == null ? "–" : (v * 100).toFixed(0) + "%");
  function setMsg(text, kind) {
    const el = $("msg");
    el.textContent = text;
    el.className = "msg" + (kind ? " " + kind : "");
  }
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(ev.serialize())); } catch (e) { /* cheio */ }
  }
  function bestLabel() {
    return ev.bestEver ? `G${ev.bestEver.gen}` : "heurística";
  }

  /* ---------------- partidas ---------------- */
  function describe(a, s, who, pileCount) {
    const n = E.cardName;
    switch (a.type) {
      case "draw": return `${who} comprou do monte`;
      case "pile": return `${who} pegou o lixo (${pileCount} cartas)`;
      case "add": return `${who} completou um jogo com ${n(a.card)}`;
      case "new": return `${who} baixou ${a.cards.map(n).join(" ")}`;
      case "discard": return `${who} descartou ${n(a.card)}`;
    }
    return "";
  }

  function newRound(m) {
    const seed = (Math.random() * 2 ** 31) | 0;
    m.state = E.newGame(seed, { players: 2 });
    m.state.turn = (m.round - 1) % 2;
    m.log = [];
    m.selection = new Set();
    m.hint = null;
    m.hintCards = null;
    m.ended = false;
    m.matchOver = false;
    m.nextAt = performance.now() + 500;
    m.trace = {};
  }

  function createMatch(mode) {
    const m = {
      mode, total: [0, 0], round: 1, target: Number($("target").value), humanSeat: -1, reveal: true,
      names: ["", ""], bots: [null, null], vizBot: null, log: [], selection: new Set(), paused: false,
    };
    if (mode === "spectate") {
      m.bots = [AI.netBot(ev.mean), AI.heuristicBot()];
      m.names = [`Modelo atual (G${ev.gen})`, "Heurística"];
      m.vizBot = m.bots[0];
    } else if (mode === "ai") {
      const opp = $("oppSel").value;
      m.bots = [AI.netBot(ev.bestGenome()), opp === "random" ? AI.randomBot() : opp === "self" ? AI.netBot(ev.bestGenome()) : AI.heuristicBot()];
      m.names = [`Melhor IA (${bestLabel()})`, opp === "random" ? "Aleatório" : opp === "self" ? "Melhor IA (espelho)" : "Heurística"];
      m.vizBot = m.bots[0];
    } else {
      m.humanSeat = 0;
      m.reveal = false;
      m.bots = [null, AI.netBot(ev.bestGenome())];
      m.names = ["Você", `IA (${bestLabel()})`];
      m.vizBot = m.bots[1];
    }
    newRound(m);
    return m;
  }

  function setMode(mode) {
    match = createMatch(mode);
    $("manualBar").classList.toggle("hidden", mode !== "manual");
    $("btnNext").classList.add("hidden");
    $("btnManual").setAttribute("aria-pressed", String(mode === "manual"));
    $("btnAi").setAttribute("aria-pressed", String(mode === "ai"));
    const badge = $("modeBadge");
    badge.className = "badge live";
    badge.textContent = { spectate: "Assistindo o treino ao vivo", ai: "Melhor IA jogando", manual: "Jogo manual" }[mode];
    if (mode === "spectate") setMsg("Você está assistindo o modelo atual (a mão de baixo) jogar contra a heurística enquanto ele treina.");
    if (mode === "ai") setMsg(`${match.names[0]} × ${match.names[1]}. Ajuste a velocidade no painel.`);
    if (mode === "manual") setMsg("Sua vez: compre do monte ou pegue o lixo. A IA joga contra você na meta escolhida.", "ok");
    $("netWho").textContent = mode === "manual" ? "da IA adversária" : mode === "ai" ? "da melhor IA" : "do modelo em treino";
  }

  function onRoundEnd(t) {
    const s = match.state;
    match.total[0] += s.scores[0];
    match.total[1] += s.scores[1];
    const hit = match.total.some((v) => v >= match.target);
    match.ended = true;
    match.matchOver = hit;
    if (hit) {
      const w = match.total[0] >= match.total[1] ? 0 : 1;
      match.matchMsg = `${match.names[w]} venceu a partida: ${match.total[w]} × ${match.total[1 - w]}`;
    }
    match.nextAt = match.humanSeat >= 0 ? Infinity : t + 2200 / Math.max(1, speed() / 30);
    if (match.humanSeat >= 0) {
      $("btnNext").classList.remove("hidden");
      $("btnNext").textContent = hit ? "Nova partida" : "Próxima rodada";
      setMsg(`Rodada encerrada (${s.endReason}): você ${s.scores[0]} × ${s.scores[1]} IA.` + (hit ? ` ${match.matchMsg}` : ""), hit ? "ok" : "");
    }
  }

  function nextRound() {
    if (match.matchOver) { match.total = [0, 0]; match.round = 1; } else match.round++;
    newRound(match);
    $("btnNext").classList.add("hidden");
    if (match.humanSeat >= 0) setMsg(match.state.turn === 0 ? "Sua vez: compre uma carta." : "A IA começa a rodada.", "ok");
  }

  function stepMatch(t) {
    if (!match || match.paused) return;
    const s = match.state;
    if (s.over) {
      if (!match.ended) onRoundEnd(t);
      else if (t >= match.nextAt) nextRound();
      return;
    }
    const bot = match.bots[s.turn];
    if (!bot || t < match.nextAt) return;
    const pileCount = s.discard.length;
    const trace = bot === match.vizBot || match.vizBot == null ? match.trace : null;
    const a = AI.chooseAction(bot, s, rng, trace);
    if (!a) { s.over = true; s.endReason = "sem jogadas"; return; }
    const who = match.names[s.turn];
    E.apply(s, a);
    const line = describe(a, s, who, pileCount);
    match.log.push(line);
    if (match.humanSeat >= 0) {
      setMsg(line + (s.over ? "" : s.turn === match.humanSeat ? ". Sua vez." : ""), "");
      if (s.turn === match.humanSeat && !s.over) setMsg(`${line}. Sua vez: compre uma carta.`, "ok");
    }
    const iv = match.humanSeat >= 0 ? 650 : aiInterval();
    match.nextAt = t + iv;
  }

  /* ---------------- jogo manual ---------------- */
  function humanAct(action) {
    const s = match.state;
    const pileCount = s.discard.length;
    const err = E.validateAction(s, action);
    if (err) { setMsg(err, "warn"); return false; }
    E.apply(s, action);
    match.log.push(describe(action, s, "Você", pileCount));
    match.selection = new Set();
    match.hint = null;
    match.hintCards = null;
    if (action.type === "pile" && s.mustUse != null)
      setMsg(`Você pegou o lixo: use a carta ${E.cardName(s.mustUse)} (destacada) em um jogo antes de descartar.`, "ok");
    else if (action.type === "draw") setMsg("Agora baixe jogos (selecione cartas) e termine descartando uma carta.", "ok");
    else if (s.over) setMsg(`Você bateu! ${s.endReason}`, "ok");
    else if (action.type === "discard") { setMsg("Descartou. Vez da IA…", ""); match.nextAt = performance.now() + 700; }
    else setMsg(describe(action, s, "Você", pileCount), "ok");
    return true;
  }
  const isHumanTurn = () => match && match.mode === "manual" && !match.state.over && match.state.turn === match.humanSeat;

  $("table").addEventListener("click", (ev2) => {
    if (!isHumanTurn()) return;
    const p = table.toCanvas(ev2);
    const hit = table.hitTest(p.x, p.y);
    if (!hit) return;
    const s = match.state;
    if (hit.type === "stock") humanAct({ type: "draw" });
    else if (hit.type === "pile") humanAct({ type: "pile" });
    else if (hit.type === "hand") {
      if (match.selection.has(hit.id)) match.selection.delete(hit.id);
      else match.selection.add(hit.id);
    } else if (hit.type === "meld") {
      if (!match.selection.size) { setMsg("Selecione primeiro uma ou mais cartas da sua mão para completar este jogo.", "warn"); return; }
      for (const id of [...match.selection]) {
        if (!humanAct({ type: "add", meld: hit.idx, card: id })) return;
      }
    }
  });
  $("table").addEventListener("dblclick", (ev2) => {
    if (!isHumanTurn()) return;
    const p = table.toCanvas(ev2);
    const hit = table.hitTest(p.x, p.y);
    if (hit && hit.type === "hand") humanAct({ type: "discard", card: hit.id });
  });
  $("table").addEventListener("mousemove", (ev2) => {
    if (!isHumanTurn()) { $("table").style.cursor = "default"; return; }
    const p = table.toCanvas(ev2);
    $("table").style.cursor = table.hitTest(p.x, p.y) ? "pointer" : "default";
  });
  $("btnDraw").onclick = () => {
    if (!isHumanTurn()) return setMsg("Não é a sua vez.", "warn");
    humanAct({ type: "draw" });
  };
  $("btnPile").onclick = () => {
    if (!isHumanTurn()) return setMsg("Não é a sua vez.", "warn");
    humanAct({ type: "pile" });
  };
  $("btnMeld").onclick = () => {
    if (!isHumanTurn()) return setMsg("Não é a sua vez.", "warn");
    const cards = [...match.selection];
    if (cards.length < 3) return setMsg("Selecione ao menos 3 cartas da mão para baixar um jogo.", "warn");
    humanAct({ type: "new", cards });
  };
  $("btnDiscard").onclick = () => {
    if (!isHumanTurn()) return setMsg("Não é a sua vez.", "warn");
    if (match.selection.size !== 1) return setMsg("Selecione exatamente 1 carta para descartar.", "warn");
    humanAct({ type: "discard", card: [...match.selection][0] });
  };
  $("btnClear").onclick = () => { if (match) match.selection = new Set(); };
  $("btnNext").onclick = () => { if (match && match.state.over) nextRound(); };
  $("btnHint").onclick = () => {
    if (!isHumanTurn()) return setMsg("A dica só está disponível na sua vez.", "warn");
    const hintBot = AI.netBot(ev.bestGenome());
    const a = AI.chooseAction(hintBot, match.state, rng, null);
    if (!a) return;
    match.hint = a;
    match.selection = new Set();
    match.hintCards = new Set();
    const n = E.cardName;
    if (a.type === "draw") setMsg("Dica: compre do monte.", "ok");
    else if (a.type === "pile") setMsg("Dica: pegue o lixo.", "ok");
    else if (a.type === "discard") { match.selection.add(a.card); setMsg(`Dica: descarte ${n(a.card)} (carta selecionada).`, "ok"); }
    else if (a.type === "add") { match.selection.add(a.card); setMsg(`Dica: complete um dos seus jogos com ${n(a.card)} (clique no jogo com borda verde).`, "ok"); }
    else { a.cards.forEach((c) => match.selection.add(c)); setMsg(`Dica: baixe ${a.cards.map(n).join(" ")} (cartas selecionadas → “Baixar jogo”).`, "ok"); }
  };
  $("target").onchange = () => { if (match) match.target = Number($("target").value); };

  /* ---------------- treino ---------------- */
  function trainTick() {
    trainTimer = null;
    if (!training) return;
    const sp = speed();
    const budget = 3 + sp * 0.5;
    const finished = ev.step(budget);
    if (finished) {
      const h = ev.history[ev.history.length - 1];
      ev.log(`G${h.gen}: fitness ${h.best.toFixed(2)} (média ${h.avg.toFixed(2)}), vs heurística ${pct(h.wrH)}, vs aleatório ${pct(h.wrR)}, σ ${h.sigma.toFixed(3)}`);
      if (performance.now() - lastSave > 3000) { save(); lastSave = performance.now(); }
    }
    trainTimer = setTimeout(trainTick, Math.max(3, 110 - sp * 1.05));
  }

  $("btnStart").onclick = () => {
    if (training) return;
    training = true;
    ev.log("Treinamento iniciado.");
    if (!match || match.mode !== "manual") setMode("spectate");
    else match.paused = match.paused;
    updateButtons();
    trainTick();
  };
  $("btnStop").onclick = () => {
    training = false;
    if (trainTimer) clearTimeout(trainTimer);
    trainTimer = null;
    save();
    ev.log("Treinamento parado. Modelo salvo no navegador.");
    if (match && match.mode === "spectate") { match.paused = true; $("modeBadge").className = "badge"; $("modeBadge").textContent = "treino parado"; }
    updateButtons();
  };
  $("btnManual").onclick = () => setMode("manual");
  $("btnAi").onclick = () => setMode("ai");
  $("btnReset").onclick = () => {
    if (!confirm("Zerar o treinamento e apagar o modelo salvo?")) return;
    const was = training;
    if (was) $("btnStop").onclick();
    ev.reset();
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    match = null;
    $("manualBar").classList.add("hidden");
    $("modeBadge").className = "badge";
    $("modeBadge").textContent = "ocioso";
    $("btnManual").setAttribute("aria-pressed", "false");
    $("btnAi").setAttribute("aria-pressed", "false");
    ev.log("Treinamento zerado.");
    lastHist = -1;
  };
  $("speed").oninput = updateSpeedLabel;
  function updateSpeedLabel() {
    const sp = speed();
    $("speedLabel").textContent = sp < 15 ? `${sp}, lento (assistir)` : sp < 60 ? `${sp}, normal` : sp < 90 ? `${sp}, rápido` : `${sp}, turbo`;
  }
  function updateButtons() {
    $("btnStart").disabled = training;
    $("btnStop").disabled = !training;
    const chip = $("status");
    chip.textContent = training ? "treinando" : "parado";
    chip.className = "chip " + (training ? "on" : "off");
  }

  /* ---------------- painel ---------------- */
  let lastHist = -1, lastPanel = 0, lastNet = 0, lastLog = -1;
  let rateRef = { t: performance.now(), games: ev.totalGames, v: 0 };

  function updatePanel(t) {
    if (t - lastPanel < 200) return;
    lastPanel = t;
    const h = ev.history[ev.history.length - 1];
    $("sGen").textContent = ev.gen;
    $("sPop").textContent = `${ev.popSize} jogadores, ${ev.games} partidas cada`;
    $("sGenes").textContent = AI.NGENES;
    $("sGames").textContent = ev.totalGames.toLocaleString("pt-BR");
    $("sTime").textContent = fmtTime(ev.trainMs);
    $("sSigma").textContent = ev.sigma.toFixed(3);
    const dt = t - rateRef.t;
    if (dt > 1000) {
      rateRef.v = ((ev.totalGames - rateRef.games) / dt) * 1000;
      rateRef = { t, games: ev.totalGames, v: rateRef.v };
    }
    $("sRate").textContent = training ? rateRef.v.toFixed(0) : "–";
    let cur, prog;
    if (ev.phase === "eval") {
      cur = `${Math.min(ev.evalIdx + 1, ev.popSize)}/${ev.popSize}`;
      prog = ev.evalIdx / (ev.popSize + 4);
      $("phaseTxt").textContent = `Geração ${ev.gen}: avaliando jogadores (${ev.evalIdx}/${ev.popSize})`;
    } else {
      cur = "campeão";
      prog = (ev.popSize + 4 * (ev.benchIdx / 56)) / (ev.popSize + 4);
      $("phaseTxt").textContent = `Geração ${ev.gen}: medindo o campeão contra adversários fixos (${ev.benchIdx}/56)`;
    }
    $("sCur").textContent = cur;
    $("genBar").style.width = (clamp01(prog) * 100).toFixed(0) + "%";
    if (!training && ev.evalIdx === 0 && ev.gen === 0) $("phaseTxt").textContent = "Geração 0, aguardando início.";
    const partial = ev.evalIdx > 0 && ev.phase === "eval";
    $("sBest").textContent = partial ? ev.genBest.toFixed(2) : h ? h.best.toFixed(2) : "–";
    if (partial) {
      let s = 0; for (let i = 0; i < ev.evalIdx; i++) s += ev.fit[i];
      $("sAvg").textContent = (s / ev.evalIdx).toFixed(2);
    } else $("sAvg").textContent = h ? h.avg.toFixed(2) : "–";
    $("sWrH").textContent = h ? pct(h.wrH) : "–";
    $("sWrR").textContent = h ? pct(h.wrR) : "–";
    $("barH").style.width = h ? (clamp01(h.wrH) * 100).toFixed(0) + "%" : "0";
    $("barR").style.width = h ? (clamp01(h.wrR) * 100).toFixed(0) + "%" : "0";
    const be = ev.bestEver;
    $("sBestEver").textContent = be
      ? `Melhor modelo: geração ${be.gen}. Vence a heurística em ${pct(be.wrH)} das partidas (saldo de ${be.dH.toFixed(0)} pts) e o aleatório em ${pct(be.wrR)}. É ele quem joga em “Ver a melhor IA jogar” e “Jogar contra a IA”.`
      : "Melhor modelo: ainda não há treino (usando a heurística inicial).";
    if (ev.history.length !== lastHist) { lastHist = ev.history.length; charts.draw(ev.history); }
    strip.draw(ev);
    const last = ev.events.length ? ev.events[ev.events.length - 1].t + ev.events.length : 0;
    if (last !== lastLog) {
      lastLog = last;
      const el = $("log");
      el.innerHTML = ev.events.slice(-30).map((e) => `<div><time>${new Date(e.t).toLocaleTimeString("pt-BR")}</time>${e.msg}</div>`).join("");
      el.scrollTop = el.scrollHeight;
    }
  }
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  function updateNet(t) {
    if (t - lastNet < 120) return;
    lastNet = t;
    const bot = match && match.vizBot;
    const genome = bot ? bot.policy.w : ev.mean;
    const trace = match && match.trace && match.trace.x ? match.trace : null;
    netviz.draw(genome, trace);
    if (trace) {
      const a = trace.action;
      const n = E.cardName;
      const txt = a.type === "draw" ? "comprar do monte" : a.type === "pile" ? "pegar o lixo" : a.type === "discard" ? `descartar ${n(a.card)}` : a.type === "add" ? `completar jogo com ${n(a.card)}` : `baixar ${a.cards.map(n).join(" ")}`;
      $("netCaption").textContent = `Última decisão: ${txt}, nota ${trace.out.toFixed(2)} (entre ${trace.count} jogadas legais).`;
    }
  }

  /* ---------------- loop de quadros ---------------- */
  function frame(t) {
    stepMatch(t);
    table.draw(match);
    updatePanel(t);
    updateNet(t);
    requestAnimationFrame(frame);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { lastHist = -1; lastNet = 0; });
  }

  updateSpeedLabel();
  updateButtons();
  if (ev.history.length) charts.draw(ev.history);
  requestAnimationFrame(frame);

  window.__br = { ev, get match() { return match; }, setMode, AI, E }; // depuração
})();
