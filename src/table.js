/* Desenho da mesa de Buraco no <canvas> + detecção de cliques (jogo manual). */
(function (g) {
  const BR = (g.BR = g.BR || {});
  const E = BR.Engine;

  const W = 1000, H = 720;
  const RED = "#c0392b", BLACK = "#16181d";

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  const sortKey = (id) => E.suitOf(id) * 20 + (E.rankOf(id) === 1 ? 14 : E.rankOf(id));

  class Table {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      canvas.width = W;
      canvas.height = H;
      this.hits = [];
      this.t = 0;
    }

    toCanvas(ev) {
      const r = this.canvas.getBoundingClientRect();
      return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
    }
    hitTest(x, y) {
      for (let i = this.hits.length - 1; i >= 0; i--) {
        const h = this.hits[i];
        if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
      }
      return null;
    }

    card(x, y, w, h, id, o = {}) {
      const ctx = this.ctx;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.35)";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
      rr(ctx, x, y, w, h, Math.max(3, w * 0.1));
      if (o.back) {
        ctx.fillStyle = "#274b86";
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.strokeStyle = "#e8eefc";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        rr(ctx, x + 3, y + 3, w - 6, h - 6, 3);
        ctx.strokeStyle = "rgba(255,255,255,.35)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        return;
      }
      ctx.fillStyle = "#fbfaf4";
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.lineWidth = o.selected ? 3 : o.glow ? 3 : 1;
      ctx.strokeStyle = o.selected ? "#ffd33d" : o.glow ? "#ff8c1a" : "#555";
      ctx.stroke();
      const su = E.suitOf(id), r = E.rankOf(id);
      ctx.fillStyle = su === 1 || su === 2 ? RED : BLACK;
      const fs = Math.max(9, Math.round(w * 0.36));
      ctx.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillText(E.RANKS[r], x + w * 0.09, y + h * 0.05);
      ctx.font = `${Math.round(fs * 0.9)}px "Segoe UI Symbol","Segoe UI", sans-serif`;
      ctx.fillText(E.SUITS[su], x + w * 0.09, y + h * 0.05 + fs * 1.05);
      if (h >= 70) {
        ctx.font = `${Math.round(w * 0.55)}px "Segoe UI Symbol","Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(E.SUITS[su], x + w * 0.6, y + h * 0.66);
      }
      if (o.wild) {
        ctx.beginPath();
        ctx.arc(x + w - 6, y + 6, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#ff8c1a";
        ctx.fill();
      }
      ctx.restore();
    }

    text(str, x, y, o = {}) {
      const ctx = this.ctx;
      ctx.save();
      ctx.font = `${o.weight || 400} ${o.size || 13}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = o.color || "#dfe8e2";
      ctx.textAlign = o.align || "left";
      ctx.textBaseline = o.base || "alphabetic";
      ctx.fillText(str, x, y);
      ctx.restore();
    }

    /** Distribui jogos em linhas; devolve retângulos. */
    layoutMelds(melds, x0, y0, maxW, maxH) {
      const sizes = [[40, 58, 20], [34, 50, 16], [28, 42, 13], [24, 36, 10]];
      let chosen = null;
      for (const [cw, ch, ov] of sizes) {
        const rects = [];
        let x = x0, y = y0 + 16;
        let ok = true;
        for (let i = 0; i < melds.length; i++) {
          const n = melds[i].cards.length;
          const w = cw + ov * (n - 1);
          if (x + w > x0 + maxW && x > x0) { x = x0; y += ch + 22; }
          rects.push({ idx: i, x, y, w, h: ch, cw, ch, ov });
          x += w + 16;
        }
        if (y + ch <= y0 + maxH || ok === false) { chosen = rects; break; }
        chosen = rects;
      }
      return chosen || [];
    }

    drawMelds(team, area, m, interactive) {
      const ctx = this.ctx;
      const melds = m.state.melds[team];
      if (!melds.length) {
        this.text("nenhum jogo baixado", area.x + 4, area.y + 36, { color: "rgba(255,255,255,.35)", size: 13 });
        return;
      }
      const rects = this.layoutMelds(melds, area.x, area.y, area.w, area.h);
      const sel = m.selection && m.selection.size ? [...m.selection] : [];
      for (const r of rects) {
        const meld = melds[r.idx];
        const canastra = E.isCanastra(meld);
        if (canastra) {
          rr(ctx, r.x - 5, r.y - 5, r.w + 10, r.h + 10, 8);
          ctx.fillStyle = meld.wilds === 0 ? "rgba(255,211,61,.28)" : "rgba(200,205,215,.2)";
          ctx.fill();
          ctx.strokeStyle = meld.wilds === 0 ? "#ffd33d" : "#aab0bd";
          ctx.lineWidth = 2;
          ctx.stroke();
          this.text(meld.wilds === 0 ? "CANASTRA LIMPA" : "canastra suja", r.x - 2, r.y - 9, {
            size: 10, weight: 700, color: meld.wilds === 0 ? "#ffd33d" : "#c4c9d4",
          });
        }
        if (interactive && sel.length === 1 && E.meldAccepts(meld, sel[0])) {
          rr(ctx, r.x - 4, r.y - 4, r.w + 8, r.h + 8, 7);
          ctx.strokeStyle = "#5dff8f";
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        meld.order.forEach((o, i) => {
          this.card(r.x + i * r.ov, r.y, r.cw, r.ch, o.id, { wild: o.wild });
        });
        if (interactive) this.hits.push({ type: "meld", idx: r.idx, x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 });
      }
    }

    drawHand(seat, y, m, faceUp, interactive) {
      const hand = m.state.hands[seat].slice();
      const n = hand.length;
      const x0 = 250, availW = W - x0 - 16;
      if (!faceUp) {
        const cw = 34, ch = 48;
        const step = Math.min(cw + 4, (availW - cw) / Math.max(1, n - 1));
        for (let i = 0; i < n; i++) this.card(x0 + i * step, y, cw, ch, 0, { back: true });
        return;
      }
      hand.sort((a, b) => sortKey(a) - sortKey(b));
      const cw = faceUp === "small" ? 40 : 62, ch = faceUp === "small" ? 58 : 88;
      const step = Math.min(cw + 6, (availW - cw) / Math.max(1, n - 1));
      for (let i = 0; i < n; i++) {
        const id = hand[i];
        const selected = m.selection && m.selection.has(id);
        const glow = m.state.mustUse === id || (m.hintCards && m.hintCards.has(id));
        const yy = selected ? y - 16 : y;
        this.card(x0 + i * step, yy, cw, ch, id, { selected, glow, wild: E.rankOf(id) === 2 });
        if (interactive) this.hits.push({ type: "hand", id, x: x0 + i * step, y: yy, w: i === n - 1 ? cw : step, h: ch });
      }
    }

    draw(m) {
      const ctx = this.ctx;
      this.hits = [];
      this.t = performance.now();
      // feltro
      const grd = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 640);
      grd.addColorStop(0, "#1f7a4d");
      grd.addColorStop(1, "#0e4029");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, W, H);
      if (!m || !m.state) {
        this.text("Buraco · Invencible AI", W / 2, H / 2 - 10, { size: 34, weight: 700, align: "center", color: "#fff" });
        this.text("Clique em “Iniciar treino”, “Jogar manual” ou “Melhor IA joga”.", W / 2, H / 2 + 28, { size: 16, align: "center", color: "rgba(255,255,255,.75)" });
        return;
      }
      const s = m.state;
      const human = m.humanSeat;
      const myTurn = human >= 0 && s.turn === human && !s.over;
      const bottomSeat = human >= 0 ? human : 0;
      const topSeat = 1 - bottomSeat;

      // divisórias
      ctx.strokeStyle = "rgba(255,255,255,.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(240, 10); ctx.lineTo(240, H - 10);
      ctx.moveTo(250, 306); ctx.lineTo(W - 12, 306);
      ctx.moveTo(250, 520); ctx.lineTo(W - 12, 520);
      ctx.stroke();

      // mãos
      const revealTop = !!m.reveal;
      this.text(`${m.names[topSeat]} · ${s.hands[topSeat].length} carta${s.hands[topSeat].length === 1 ? "" : "s"}`, 250, 18, {
        size: 13, weight: 700, color: s.turn === topSeat && !s.over ? "#ffd33d" : "#e8f3ec",
      });
      this.drawHand(topSeat, 26, m, revealTop ? "small" : false, false);
      this.text(`${m.names[bottomSeat]} · ${s.hands[bottomSeat].length} carta${s.hands[bottomSeat].length === 1 ? "" : "s"}`, 250, 538, {
        size: 13, weight: 700, color: s.turn === bottomSeat && !s.over ? "#ffd33d" : "#e8f3ec",
      });
      this.drawHand(bottomSeat, 576, m, human >= 0 ? "big" : "small", myTurn || human >= 0);

      // jogos
      this.text(`Jogos de ${m.names[topSeat]}`, 250, 98, { size: 12, color: "rgba(255,255,255,.55)" });
      this.drawMelds(E.teamOf(topSeat), { x: 250, y: 100, w: W - 270, h: 200 }, m, false);
      this.text(`Jogos de ${m.names[bottomSeat]}`, 250, 322, { size: 12, color: "rgba(255,255,255,.55)" });
      this.drawMelds(E.teamOf(bottomSeat), { x: 250, y: 326, w: W - 270, h: 188 }, m, human >= 0);

      // coluna esquerda: monte, lixo, mortos
      this.text("Monte", 18, 24, { size: 12, color: "rgba(255,255,255,.6)" });
      if (s.stock.length) {
        this.card(18, 30, 70, 100, 0, { back: true });
        this.card(21, 27, 70, 100, 0, { back: true });
      } else {
        rr(ctx, 18, 30, 70, 100, 6);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.stroke(); ctx.setLineDash([]);
      }
      this.text(String(s.stock.length), 55, 148, { size: 13, align: "center", weight: 700 });
      if (myTurn && s.phase === "draw") this.hits.push({ type: "stock", x: 18, y: 27, w: 73, h: 103 });

      this.text("Lixo", 110, 24, { size: 12, color: "rgba(255,255,255,.6)" });
      if (s.discard.length) {
        const n = s.discard.length;
        for (let i = Math.max(0, n - 4); i < n; i++) {
          const k = i - Math.max(0, n - 4);
          this.card(110 + k * 3, 30 - k * 2, 70, 100, s.discard[i], {});
        }
        this.text(`${n} carta${n === 1 ? "" : "s"}`, 145, 148, { size: 13, align: "center", weight: 700 });
      } else {
        rr(ctx, 110, 30, 70, 100, 6);
        ctx.setLineDash([4, 4]); ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.stroke(); ctx.setLineDash([]);
        this.text("vazio", 145, 148, { size: 13, align: "center" });
      }
      if (myTurn && s.phase === "draw" && s.discard.length) this.hits.push({ type: "pile", x: 110, y: 20, w: 82, h: 110 });
      if (m.hint && (m.hint.type === "draw" || m.hint.type === "pile")) {
        const hx = m.hint.type === "draw" ? 18 : 110;
        const pulse = 0.5 + 0.5 * Math.sin(this.t / 160);
        rr(ctx, hx - 4, 22, 82, 112, 8);
        ctx.strokeStyle = `rgba(255,140,26,${0.4 + 0.6 * pulse})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      this.text("Mortos", 18, 186, { size: 12, color: "rgba(255,255,255,.6)" });
      for (let i = 0; i < 2; i++) {
        const x = 18 + i * 78, taken = i >= s.mortos.length;
        if (!taken) {
          this.card(x, 194, 56, 78, 0, { back: true });
          this.card(x + 3, 191, 56, 78, 0, { back: true });
        } else {
          rr(ctx, x, 194, 56, 78, 5);
          ctx.setLineDash([3, 4]); ctx.strokeStyle = "rgba(255,255,255,.3)"; ctx.stroke(); ctx.setLineDash([]);
          this.text("pego", x + 28, 238, { size: 11, align: "center", color: "rgba(255,255,255,.5)" });
        }
      }
      const tk = (t) => (s.mortoTaken[t] ? "pegou o morto" : "sem morto");
      this.text(`${m.names[bottomSeat]}: ${tk(E.teamOf(bottomSeat))}`, 18, 292, { size: 11, color: "rgba(255,255,255,.65)" });
      this.text(`${m.names[topSeat]}: ${tk(E.teamOf(topSeat))}`, 18, 306, { size: 11, color: "rgba(255,255,255,.65)" });

      // placar
      const live = E.liveScores(s);
      const total = m.total || [0, 0];
      rr(ctx, 14, 322, 216, 112, 8);
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.fill();
      this.text("Placar", 24, 342, { size: 13, weight: 700, color: "#fff" });
      this.text(`Rodada: ${live[E.teamOf(bottomSeat)]} × ${live[E.teamOf(topSeat)]}`, 24, 362, { size: 12 });
      this.text(`Total: ${total[bottomSeat]} × ${total[topSeat]}`, 24, 380, { size: 12 });
      this.text(`Meta: ${m.target} pts · rodada ${m.round}`, 24, 398, { size: 12, color: "rgba(255,255,255,.7)" });
      const phaseTxt = s.over ? "Rodada encerrada" : s.phase === "draw" ? "comprar" : "baixar / descartar";
      this.text(`Vez: ${m.names[s.turn]} (${phaseTxt})`, 24, 420, { size: 12, weight: 700, color: "#ffd33d" });

      // últimos lances
      this.text("Últimos lances", 18, 456, { size: 12, color: "rgba(255,255,255,.6)" });
      const lines = (m.log || []).slice(-8);
      lines.forEach((l, i) => this.text(l, 18, 474 + i * 15, { size: 11, color: i === lines.length - 1 ? "#fff" : "rgba(255,255,255,.62)" }));

      // fim de rodada
      if (s.over) {
        rr(ctx, 300, 250, 560, 200, 14);
        ctx.fillStyle = "rgba(8,20,14,.9)";
        ctx.fill();
        ctx.strokeStyle = "#ffd33d";
        ctx.lineWidth = 2;
        ctx.stroke();
        const sc = s.scores;
        this.text(`Rodada encerrada — ${s.endReason}`, 580, 290, { size: 22, weight: 700, align: "center", color: "#fff" });
        const bt = E.teamOf(bottomSeat), tt = E.teamOf(topSeat);
        this.text(`${m.names[bottomSeat]}: ${sc[bt]} pts`, 580, 330, { size: 18, align: "center", color: sc[bt] >= sc[tt] ? "#5dff8f" : "#ff9c8a" });
        this.text(`${m.names[topSeat]}: ${sc[tt]} pts`, 580, 360, { size: 18, align: "center", color: sc[tt] >= sc[bt] ? "#5dff8f" : "#ff9c8a" });
        if (m.matchOver) this.text(m.matchMsg || "Fim da partida", 580, 400, { size: 18, weight: 700, align: "center", color: "#ffd33d" });
        else this.text(human >= 0 ? "Clique em “Próxima rodada”" : "Próxima rodada em instantes…", 580, 400, { size: 14, align: "center", color: "rgba(255,255,255,.75)" });
      }
    }
  }

  BR.Table = Table;
})(typeof window !== "undefined" ? window : globalThis);
