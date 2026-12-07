/* Visualizações do painel: grafo da rede neural (ativações em tempo real), gráficos e população. */
(function (g) {
  const BR = (g.BR = g.BR || {});
  const AI = BR.AI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const UI = (BR.FONT && BR.FONT.ui) || '"Segoe UI", system-ui, sans-serif';

  const POS = "76,195,255", NEG = "255,107,107";

  function setup(canvas, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  class NetViz {
    constructor(canvas) {
      this.canvas = canvas;
      this.w = 440;
      this.h = 330;
      this.ctx = setup(canvas, this.w, this.h);
      const { NIN, H1, H2 } = AI;
      const top = 30, bottom = this.h - 12;
      const col = (n, x, rmin) => Array.from({ length: n }, (_, i) => ({ x, y: top + ((i + 0.5) * (bottom - top)) / n }));
      this.inp = col(NIN, 34);
      this.h1 = col(H1, 170);
      this.h2 = col(H2, 290);
      this.out = [{ x: 400, y: (top + bottom) / 2 }];
    }

    draw(genome, trace, label) {
      const ctx = this.ctx, { NIN, H1, H2, OFF } = AI;
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.font = `500 11px ${UI}`;
      ctx.fillStyle = "#9db3a6";
      ctx.textAlign = "center";
      ctx.fillText(`Entrada (${NIN})`, 34, 14);
      ctx.fillText(`Oculta 1 (${H1})`, 170, 14);
      ctx.fillText(`Oculta 2 (${H2})`, 290, 14);
      ctx.fillText("Nota", 400, 14);
      if (!genome) return;
      const w = genome;
      const x = trace ? trace.x : null, a1 = trace ? trace.h1 : null, a2 = trace ? trace.h2 : null;

      const line = (p, q, wt, act, scaleK, minA) => {
        const c = trace ? wt * act : wt * 0.25;
        const al = clamp(Math.abs(c) * scaleK, 0, 0.85);
        if (al < minA) return;
        ctx.strokeStyle = `rgba(${c >= 0 ? POS : NEG},${al.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      };
      ctx.lineWidth = 0.6;
      for (let i = 0; i < NIN; i++) {
        const act = x ? x[i] : 1;
        if (trace && Math.abs(act) < 1e-6) continue;
        for (let j = 0; j < H1; j++) line(this.inp[i], this.h1[j], w[OFF.W1 + i * H1 + j], act, 1.4, 0.05);
      }
      ctx.lineWidth = 0.9;
      for (let j = 0; j < H1; j++)
        for (let k = 0; k < H2; k++) line(this.h1[j], this.h2[k], w[OFF.W2 + j * H2 + k], a1 ? a1[j] : 1, 1.6, 0.05);
      ctx.lineWidth = 1.4;
      for (let k = 0; k < H2; k++) line(this.h2[k], this.out[0], w[OFF.W3 + k], a2 ? a2[k] : 1, 1.2, 0.04);
      // camada "skip" (linear direta entrada → nota): só as ligações mais fortes
      ctx.lineWidth = 0.9;
      for (let i = 0; i < NIN; i++) {
        const act = x ? x[i] : 1;
        line(this.inp[i], this.out[0], w[OFF.skip + i], act, 0.5, 0.22);
      }

      // nós
      for (let i = 0; i < NIN; i++) {
        const v = x ? clamp(x[i], 0, 1) : 0.15;
        ctx.fillStyle = `rgba(255,205,90,${(0.15 + 0.85 * v).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(this.inp[i].x, this.inp[i].y, i < AI.NS ? 2.3 : 2.3, 0, Math.PI * 2);
        ctx.fill();
        if (i >= AI.NS) {
          ctx.fillStyle = "rgba(93,255,143,.55)";
          ctx.fillRect(this.inp[i].x - 9, this.inp[i].y - 0.6, 3, 1.2);
        }
      }
      const node = (p, v, r) => {
        const m = Math.abs(v);
        ctx.fillStyle = v >= 0 ? `rgba(255,170,60,${(0.2 + 0.8 * m).toFixed(2)})` : `rgba(80,160,255,${(0.2 + 0.8 * m).toFixed(2)})`;
        ctx.strokeStyle = "rgba(255,255,255,.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      for (let j = 0; j < H1; j++) node(this.h1[j], a1 ? a1[j] : 0, 6);
      for (let k = 0; k < H2; k++) node(this.h2[k], a2 ? a2[k] : 0, 8);
      node(this.out[0], trace ? clamp(trace.out / 6, -1, 1) : 0, 12);
      if (trace) {
        ctx.fillStyle = "#fff";
        ctx.font = `700 10px ${UI}`;
        ctx.textAlign = "center";
        ctx.fillText(trace.out.toFixed(1), this.out[0].x, this.out[0].y + 3.5);
      }
      ctx.fillStyle = "#9db3a6";
      ctx.font = `10px ${UI}`;
      ctx.textAlign = "left";
      ctx.fillText("Azul: peso positivo. Vermelho: peso negativo. Verde: dados da jogada.", 8, this.h - 4);
    }
  }

  /** Gráficos de linha: fitness e taxa de vitória. */
  class Charts {
    constructor(canvas) {
      this.canvas = canvas;
      this.w = 440;
      this.h = 300;
      this.ctx = setup(canvas, this.w, this.h);
    }
    chart(rect, title, series, yMin, yMax, fmt, refLine) {
      const ctx = this.ctx;
      const { x, y, w, h } = rect;
      ctx.fillStyle = "rgba(0,0,0,.22)";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#cfe3d7";
      ctx.font = `700 11px ${UI}`;
      ctx.textAlign = "left";
      ctx.fillText(title, x + 6, y + 13);
      // legenda
      let lx = x + w - 6;
      ctx.textAlign = "right";
      for (const s of series.slice().reverse()) {
        ctx.fillStyle = s.color;
        ctx.fillText(s.label, lx, y + 13);
        lx -= ctx.measureText(s.label).width + 12;
      }
      const px = x + 34, py = y + 20, pw = w - 42, ph = h - 30;
      ctx.strokeStyle = "rgba(255,255,255,.12)";
      ctx.lineWidth = 1;
      ctx.fillStyle = "#8aa396";
      ctx.font = `10px ${UI}`;
      ctx.textAlign = "right";
      for (let i = 0; i <= 4; i++) {
        const v = yMin + ((yMax - yMin) * i) / 4;
        const yy = py + ph - (ph * i) / 4;
        ctx.beginPath(); ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy); ctx.stroke();
        ctx.fillText(fmt(v), px - 4, yy + 3);
      }
      if (refLine != null) {
        const yy = py + ph - (ph * (refLine - yMin)) / (yMax - yMin);
        ctx.strokeStyle = "rgba(255,255,255,.45)";
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy); ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const s of series) {
        const d = s.data;
        if (d.length < 2) continue;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        d.forEach((v, i) => {
          const xx = px + (pw * i) / (d.length - 1);
          const yy = py + ph - (ph * (clamp(v, yMin, yMax) - yMin)) / (yMax - yMin);
          i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
        });
        ctx.stroke();
      }
      if (series[0] && series[0].data.length < 2) {
        ctx.fillStyle = "#8aa396";
        ctx.textAlign = "center";
        ctx.fillText("Aguardando as primeiras gerações…", px + pw / 2, py + ph / 2);
      }
    }
    draw(history) {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);
      // suaviza a taxa de vitória (média móvel de 5) para leitura
      const ma = (arr, k = 5) => arr.map((_, i) => {
        const sl = arr.slice(Math.max(0, i - k + 1), i + 1);
        return sl.reduce((a, b) => a + b, 0) / sl.length;
      });
      const best = history.map((h) => h.best), avg = history.map((h) => h.avg);
      const all = best.concat(avg);
      const lo = all.length ? Math.floor(Math.min(...all) * 2) / 2 : 0;
      const hi = all.length ? Math.ceil(Math.max(...all) * 2) / 2 : 2;
      this.chart({ x: 0, y: 0, w: this.w, h: 146 }, "Fitness da população", [
        { label: "melhor", color: "#e0b04a", data: best },
        { label: "média", color: "#6fb7ff", data: avg },
      ], lo, Math.max(hi, lo + 1), (v) => v.toFixed(1));
      this.chart({ x: 0, y: 154, w: this.w, h: 146 }, "Campeão vs adversários fixos (média móvel)", [
        { label: "vs heurística", color: "#5dff8f", data: ma(history.map((h) => h.wrH * 100)) },
        { label: "vs aleatório", color: "#ff8c7a", data: ma(history.map((h) => h.wrR * 100)) },
      ], 0, 100, (v) => v.toFixed(0) + "%", 50);
    }
  }

  /** Tira de população: um quadradinho por jogador, colorido pelo fitness. */
  class PopStrip {
    constructor(canvas) {
      this.canvas = canvas;
      this.w = 440;
      this.h = 64;
      this.ctx = setup(canvas, this.w, this.h);
    }
    draw(ev) {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);
      const n = ev.popSize;
      const cols = Math.min(n, 33), cw = this.w / cols;
      const done = ev.phase === "eval" ? ev.evalIdx : n;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < done; i++) { lo = Math.min(lo, ev.fit[i]); hi = Math.max(hi, ev.fit[i]); }
      for (let i = 0; i < n; i++) {
        const x = i * cw + 1;
        if (i < done) {
          const t = hi > lo ? (ev.fit[i] - lo) / (hi - lo) : 0.5;
          const bh = 8 + t * 44;
          ctx.fillStyle = i === 0 ? "#e0b04a" : `hsl(${100 + t * 60},65%,${35 + t * 22}%)`;
          ctx.fillRect(x, this.h - 4 - bh, cw - 2, bh);
        } else {
          ctx.fillStyle = "rgba(255,255,255,.12)";
          ctx.fillRect(x, this.h - 12, cw - 2, 8);
        }
        if (ev.phase === "eval" && i === ev.evalIdx) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x - 0.5, 4, cw - 1, this.h - 8);
        }
      }
    }
  }

  BR.NetViz = NetViz;
  BR.Charts = Charts;
  BR.PopStrip = PopStrip;
})(typeof window !== "undefined" ? window : globalThis);
