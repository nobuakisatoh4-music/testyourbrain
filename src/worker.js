// じゃんけんネーションズ — Cloudflare Worker + one Durable Object ("Lobby").
// The Worker serves the page from /public and sends /ws to the Lobby.
// The Lobby pairs players, runs every match itself (so nobody can peek at the
// other hand), keeps Elo ratings in its storage and broadcasts the country ranking.
import { DurableObject } from "cloudflare:workers";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
      return env.LOBBY.get(env.LOBBY.idFromName("world")).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

const COUNTRIES = new Set("JP US KR CN TW HK TH VN PH ID MY SG IN AU NZ CA MX BR AR CL GB FR DE IT ES PT NL BE CH AT SE NO FI DK PL UA TR IL SA AE EG NG KE ZA MA IE GR CZ HU RO".split(" "));
const ROUND_MS = 5000, REVEAL_MS = 1600, K = 32, MAX_ROUNDS = 9;
const HANDS = ["g", "c", "p"];
const beats = (a, b) => (a === "g" && b === "c") || (a === "c" && b === "p") || (a === "p" && b === "g");
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
const clean = s => String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 16);

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.socks = new Map();   // ws -> {id, p, match}
    this.queue = [];          // ws waiting
    this.players = null;      // id -> {tok,n,c,r,w,l}
    this.statsT = null;
  }

  async load() {
    if (this.players) return;
    this.players = new Map();
    const all = await this.ctx.storage.list({ prefix: "p:" });
    for (const [k, v] of all) this.players.set(k.slice(2), v);
  }

  async fetch(request) {
    await this.load();
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    this.socks.set(server, { id: null, p: null, match: null });
    server.addEventListener("message", e => this.onMsg(server, e.data));
    const bye = () => this.onClose(server);
    server.addEventListener("close", bye);
    server.addEventListener("error", bye);
    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (e) {} }

  onMsg(ws, raw) {
    const s = this.socks.get(ws); if (!s) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (typeof raw === "string" && raw.length > 2000) return;
    if (m.t === "hello" && !s.id) {
      let id = typeof m.id === "string" ? m.id : "", p = this.players.get(id);
      if (!p || p.tok !== m.tok) { id = rid(); p = { tok: rid(), n: "", c: "JP", r: 1000, w: 0, l: 0 }; this.players.set(id, p); }
      if (COUNTRIES.has(m.c)) p.c = m.c;
      if (m.n !== undefined) p.n = clean(m.n);
      s.id = id; s.p = p; this.persist(id);
      this.send(ws, { t: "me", id, tok: p.tok, n: p.n, c: p.c, r: p.r, w: p.w, l: p.l });
      this.queueStats();
    } else if (!s.id) return;
    else if (m.t === "profile") {
      if (COUNTRIES.has(m.c)) s.p.c = m.c;
      s.p.n = clean(m.n); this.persist(s.id); this.queueStats();
    } else if (m.t === "find") {
      if (s.match || this.queue.includes(ws)) return;
      // one waiting tab per player
      this.queue = this.queue.filter(w => this.socks.get(w)?.id !== s.id);
      const opp = this.queue.shift();
      if (opp) this.startMatch(opp, ws); else this.queue.push(ws);
      this.queueStats();
    } else if (m.t === "cancel") {
      this.queue = this.queue.filter(w => w !== ws); this.queueStats();
    } else if (m.t === "hand" && s.match && HANDS.includes(m.h)) {
      const M = s.match, i = M.ws[0] === ws ? 0 : 1;
      if (M.phase !== "pick" || M.h[i]) return;
      M.h[i] = m.h;
      if (M.h[0] && M.h[1]) this.reveal(M);
    }
  }

  onClose(ws) {
    const s = this.socks.get(ws); if (!s) return;
    this.socks.delete(ws);
    this.queue = this.queue.filter(w => w !== ws);
    if (s.match && !s.match.done) this.end(s.match, s.match.ws[0] === ws ? 1 : 0, "left");
    this.queueStats();
  }

  startMatch(a, b) {
    const M = { ws: [a, b], score: [0, 0], rd: 0, h: [null, null], phase: "", done: false, t: null };
    const sa = this.socks.get(a), sb = this.socks.get(b);
    sa.match = M; sb.match = M;
    M.r = [sa.p.r, sb.p.r]; M.ids = [sa.id, sb.id];
    this.send(a, { t: "match", opp: { n: sb.p.n, c: sb.p.c, r: sb.p.r } });
    this.send(b, { t: "match", opp: { n: sa.p.n, c: sa.p.c, r: sa.p.r } });
    M.t = setTimeout(() => this.round(M), 900);
  }

  round(M) {
    if (M.done) return;
    M.rd++; M.h = [null, null]; M.phase = "pick";
    for (const w of M.ws) this.send(w, { t: "round", rd: M.rd, ms: ROUND_MS });
    clearTimeout(M.t);
    M.t = setTimeout(() => {   // anyone who did not pick gets a random hand
      if (M.done || M.phase !== "pick") return;
      for (const i of [0, 1]) M.h[i] ??= HANDS[Math.floor(Math.random() * 3)];
      this.reveal(M);
    }, ROUND_MS + 800);
  }

  reveal(M) {
    clearTimeout(M.t); M.phase = "reveal";
    const [a, b] = M.h;
    if (beats(a, b)) M.score[0]++; else if (beats(b, a)) M.score[1]++;
    this.send(M.ws[0], { t: "reveal", me: a, op: b, score: [M.score[0], M.score[1]] });
    this.send(M.ws[1], { t: "reveal", me: b, op: a, score: [M.score[1], M.score[0]] });
    if (M.score[0] >= 2 || M.score[1] >= 2 || M.rd >= MAX_ROUNDS) {
      const w = M.score[0] > M.score[1] ? 0 : M.score[1] > M.score[0] ? 1 : -1;
      this.end(M, w, "score");
    } else M.t = setTimeout(() => this.round(M), REVEAL_MS);
  }

  end(M, winner, reason) {
    if (M.done) return; M.done = true; clearTimeout(M.t);
    const ss = M.ws.map(w => this.socks.get(w));
    // players are looked up by id so a closed socket still gets its rating change
    const ids = M.ids;
    const ps = M.ws.map((w, i) => (ss[i]?.p) || this.players.get(ids[i]));
    const d = [0, 0];
    if (winner >= 0 && ps[0] && ps[1]) {
      const e0 = 1 / (1 + 10 ** ((M.r[1] - M.r[0]) / 400));
      const ch = Math.round(K * ((winner === 0 ? 1 : 0) - e0));
      d[0] = ch; d[1] = -ch;
      ps[0].r += d[0]; ps[1].r += d[1];
      ps[winner].w++; ps[1 - winner].l++;
    }
    M.ws.forEach((w, i) => {
      const s = ss[i]; if (s) s.match = null;
      this.persist(ids[i]);
      const p = ps[i]; if (!p) return;
      this.send(w, { t: "end", result: winner < 0 ? "draw" : winner === i ? "win" : "lose", d: d[i], r: p.r, w: p.w, l: p.l, reason });
    });
    this.queueStats();
  }

  persist(id) { const p = this.players.get(id); if (p) this.ctx.storage.put("p:" + id, p); }

  queueStats() {
    if (this.statsT) return;
    this.statsT = setTimeout(() => { this.statsT = null; this.broadcastStats(); }, 500);
  }

  broadcastStats() {
    const g = {};
    for (const p of this.players.values()) {
      if (!(p.w + p.l > 0) || !COUNTRIES.has(p.c)) continue;
      const x = g[p.c] ??= { c: p.c, n: 0, sum: 0, w: 0 };
      x.n++; x.sum += p.r; x.w += p.w;
    }
    const rank = Object.values(g).map(x => ({ c: x.c, n: x.n, w: x.w, avg: Math.round(x.sum / x.n) }));
    const msg = { t: "stats", online: [...this.socks.values()].filter(s => s.id).length, waiting: this.queue.length, rank };
    for (const ws of this.socks.keys()) this.send(ws, msg);
  }
}
