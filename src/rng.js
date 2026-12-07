/* Gerador pseudoaleatório determinístico (mulberry32) — portado de coders-modulo-5-mini-claude/src/random.ts */
(function (g) {
  const BR = (g.BR = g.BR || {});

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Rng {
    constructor(seed) { this.nextFn = mulberry32(seed); }
    next() { return this.nextFn(); }
    int(n) { return n <= 0 ? 0 : Math.floor(this.next() * n); }
    range(a, b) { return a + this.next() * (b - a); }
    pick(items) { return items[this.int(items.length)]; }
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = this.int(i + 1);
        const t = out[i]; out[i] = out[j]; out[j] = t;
      }
      return out;
    }
    normal(mean = 0, std = 1) {
      let u = 0, v = 0;
      while (u === 0) u = this.next();
      while (v === 0) v = this.next();
      return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
  }

  BR.mulberry32 = mulberry32;
  BR.Rng = Rng;
})(typeof window !== "undefined" ? window : globalThis);
