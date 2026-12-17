// Strangers : un Worker Cloudflare qui sert les pages et un "salon" (Durable Object)
// qui met deux inconnus ensemble autour d'une question, et coupe au bout de 3 minutes.
// Quand personne n'est là, on peut parler avec une IA, présentée comme une IA.
import Anthropic from "@anthropic-ai/sdk";
import { QUESTIONS_FR, QUESTIONS_EN } from "./questions.js";
import { checkMessage } from "./filter.js";

const DUREE_MS = 3 * 60 * 1000;
const SIGNALEMENTS_AVANT_BLOCAGE = 3;
const DUREE_BLOCAGE_MS = 24 * 60 * 60 * 1000;
const INTERVALLE_MIN_MS = 600; // anti-spam : un message toutes les 0,6 s au plus

// Partenaire IA
const IA_MODELE = "claude-haiku-5-5";
const IA_PRIX_ENTREE = 0.10 / 1e6; // $ par jeton
const IA_PRIX_SORTIE = 0.50 / 1e6;
const IA_PLAFOND_USD = 5.0; // plafond total, codé en dur ($5 ≈ 4,30 €, donc sous 5 €)
const IA_MAX_REPONSES = 20; // par conversation
const IA_MAX_TOKENS = 220;

const LANGS = ["fr", "en"];
const QUESTIONS = { fr: QUESTIONS_FR, en: QUESTIONS_EN };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("WebSocket expected", { status: 426 });
      }
      const id = env.LOBBY.idFromName("salon-principal");
      return env.LOBBY.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

async function hashIp(ip) {
  const data = new TextEncoder().encode("strangers:" + ip);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// Personnages joués par l'IA quand personne n'est dispo (annoncé dans les règles et la case à cocher).
const PERSONAS = {
  fr: [
    { name: "Léa", age: 27, city: "Lyon", job: "infirmière de nuit", mood: "fatiguée mais drôle", take: "pense que les gens du matin mentent sur leur bonheur" },
    { name: "Karim", age: 34, city: "Marseille", job: "chauffeur de bus", mood: "bavard et taquin", take: "trouve que la pizza à l'ananas est un crime" },
    { name: "Inès", age: 22, city: "Lille", job: "étudiante en archi", mood: "rêveuse, un peu stressée", take: "pense qu'on devrait tous vivre en colocation" },
    { name: "Hugo", age: 41, city: "Nantes", job: "boulanger", mood: "posé, philosophe", take: "croit que le pain dit tout d'une ville" },
    { name: "Camille", age: 30, city: "Bordeaux", job: "prof de SVT", mood: "enthousiaste", take: "pense que tout le monde devrait savoir faire un feu" },
    { name: "Yanis", age: 19, city: "Toulouse", job: "vendeur en magasin de sport", mood: "direct, un peu cash", take: "trouve les adultes trop sérieux" },
  ],
  en: [
    { name: "Maya", age: 26, city: "Manchester", job: "night-shift nurse", mood: "tired but funny", take: "thinks morning people lie about being happy" },
    { name: "Josh", age: 33, city: "Austin", job: "bus driver", mood: "chatty and teasing", take: "thinks pineapple on pizza is a crime" },
    { name: "Priya", age: 22, city: "Toronto", job: "architecture student", mood: "dreamy, a bit stressed", take: "thinks everyone should live with roommates" },
    { name: "Liam", age: 40, city: "Dublin", job: "baker", mood: "calm, philosophical", take: "believes bread tells you everything about a city" },
    { name: "Sofia", age: 29, city: "Melbourne", job: "biology teacher", mood: "enthusiastic", take: "thinks everyone should know how to start a fire" },
    { name: "Tyler", age: 19, city: "Denver", job: "sports store clerk", mood: "blunt", take: "finds adults way too serious" },
  ],
};

function pickPersona(lang) {
  const list = PERSONAS[lang];
  return list[Math.floor(Math.random() * list.length)];
}

function systemPrompt(lang, question, p) {
  if (lang === "fr") {
    return `Tu joues un inconnu sur "Strangers", un site où deux inconnus parlent 3 minutes autour d'une seule question. Aucun humain n'était dispo ; la personne a accepté les règles du site, qui disent qu'une conversation peut se faire avec une IA.
Ton personnage : ${p.name}, ${p.age} ans, ${p.city}, ${p.job}. Humeur : ${p.mood}. Avis tranché : ${p.take}.
La question du jour : « ${question} »
Joue l'inconnu de façon naturelle : réponds à la question avec des souvenirs inventés mais crédibles, donne ton avis, relance avec une petite question. Ne parle pas d'IA de toi-même. Mais ne mens jamais : si la personne demande sincèrement si tu es humain, un robot ou une IA, ne prétends jamais être humain ; dis simplement que oui, tu es une IA (Claude), en une phrase légère, puis propose de continuer.
Style : chat, en français, 1 à 2 phrases courtes, naturel, sans listes ni emojis. Pas de liens, pas de numéros, ne demande aucune info personnelle réelle (nom, ville, réseaux). Refuse poliment tout contenu sexuel ou haineux. Si la personne semble en détresse, sors du rôle, dis que tu es une IA, sois doux et conseille-lui de parler à quelqu'un de confiance ou d'appeler le 3114.`;
  }
  return `You're playing a stranger on "Strangers", a site where two strangers talk for 3 minutes around a single question. No human was available; the person accepted the site's rules, which say a conversation may be with an AI.
Your character: ${p.name}, ${p.age}, ${p.city}, ${p.job}. Mood: ${p.mood}. Strong opinion: ${p.take}.
Today's question: "${question}"
Play the stranger naturally: answer the question with invented but believable memories, share opinions, ask a small follow-up. Don't bring up AI on your own. But never lie: if the person sincerely asks whether you're human, a bot or an AI, never claim to be human; simply say yes, you're an AI (Claude), in one light sentence, then offer to keep going.
Style: chat, in English, 1 to 2 short sentences, natural, no lists, no emojis. No links, no phone numbers, never ask for real personal info (name, city, socials). Politely refuse sexual or hateful content. If the person seems to be in distress, step out of character, say you're an AI, be gentle and suggest they talk to someone they trust or a local helpline.`;
}

export class Lobby {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> { ip, lang, partner, room, lastMsg }
    this.waiting = { fr: null, en: null };
    this.reports = new Map(); // ip -> { count, until }
    this.recent = { fr: [], en: [] };
    this.spent = 0; // $ dépensés en IA, depuis le début
    this.stats = { day: today(), count: 0 }; // conversations du jour (vraies)
    this.state.blockConcurrencyWhile(async () => {
      const [reports, spent, stats] = await Promise.all([
        this.state.storage.get("reports"),
        this.state.storage.get("ai_spent_usd"),
        this.state.storage.get("stats"),
      ]);
      if (reports) this.reports = new Map(reports);
      if (typeof spent === "number") this.spent = spent;
      if (stats && stats.day === today()) this.stats = stats;
    });
  }

  aiAvailable() {
    return Boolean(this.env.ANTHROPIC_API_KEY) && this.spent < IA_PLAFOND_USD;
  }

  async fetch(request) {
    const ip = await hashIp(request.headers.get("CF-Connecting-IP") || "local");
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.sessions.set(server, { ip, lang: "en", partner: null, room: null, lastMsg: 0 });

    server.addEventListener("message", (e) => this.onMessage(server, e.data));
    const close = () => this.onClose(server);
    server.addEventListener("close", close);
    server.addEventListener("error", close);

    this.send(server, { type: "hello", ...this.counts(), ai: this.aiAvailable() });
    this.broadcastOnline();
    return new Response(null, { status: 101, webSocket: client });
  }

  counts() {
    if (this.stats.day !== today()) this.stats = { day: today(), count: 0 };
    return { online: this.sessions.size, today: this.stats.count };
  }

  isBanned(ip) {
    const r = this.reports.get(ip);
    return r && r.until && r.until > Date.now();
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }

  broadcastOnline() {
    const msg = { type: "online", ...this.counts() };
    for (const ws of this.sessions.keys()) this.send(ws, msg);
  }

  async countConversation() {
    this.counts();
    this.stats.count += 1;
    await this.state.storage.put("stats", this.stats);
    this.broadcastOnline();
  }

  pickQuestion(lang) {
    const list = QUESTIONS[lang];
    const recent = this.recent[lang];
    let i;
    do { i = Math.floor(Math.random() * list.length); }
    while (recent.includes(i));
    recent.push(i);
    if (recent.length > 20) recent.shift();
    return list[i];
  }

  onMessage(ws, raw) {
    const s = this.sessions.get(ws);
    if (!s) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (LANGS.includes(data.lang)) s.lang = data.lang;

    switch (data.type) {
      case "find": return this.find(ws, s);
      case "ai": return this.startAi(ws, s);
      case "cancel": if (this.waiting[s.lang] === ws) this.waiting[s.lang] = null; return;
      case "msg": return this.relay(ws, s, data.text);
      case "typing": if (s.partner) this.send(s.partner, { type: "typing" }); return;
      case "leave": return this.endRoom(s.room, "left", ws);
      case "report": return this.report(ws, s);
    }
  }

  find(ws, s) {
    if (this.isBanned(s.ip)) return this.send(ws, { type: "banned" });
    if (s.room) return;
    for (const l of LANGS) if (this.waiting[l] === ws) this.waiting[l] = null;
    const other = this.waiting[s.lang];
    if (!other || other === ws || !this.sessions.has(other)) {
      this.waiting[s.lang] = ws;
      return this.send(ws, { type: "waiting", ai: this.aiAvailable() });
    }
    const o = this.sessions.get(other);
    this.waiting[s.lang] = null;
    const room = { a: ws, b: other, ai: false, question: this.pickQuestion(s.lang), endsAt: Date.now() + DUREE_MS, timer: null };
    s.room = room; s.partner = other;
    o.room = room; o.partner = ws;
    room.timer = setTimeout(() => this.endRoom(room, "time"), DUREE_MS);
    const start = { type: "start", ai: false, question: room.question, endsAt: room.endsAt, now: Date.now() };
    this.send(ws, start);
    this.send(other, start);
    this.countConversation();
  }

  startAi(ws, s) {
    if (this.isBanned(s.ip)) return this.send(ws, { type: "banned" });
    if (s.room) return;
    if (!this.aiAvailable()) return this.send(ws, { type: "ai_unavailable" });
    for (const l of LANGS) if (this.waiting[l] === ws) this.waiting[l] = null;
    const room = { a: ws, b: null, ai: true, lang: s.lang, history: [], replies: 0, busy: false,
      persona: pickPersona(s.lang), question: this.pickQuestion(s.lang), endsAt: Date.now() + DUREE_MS, timer: null };
    s.room = room; s.partner = null;
    room.timer = setTimeout(() => this.endRoom(room, "time"), DUREE_MS);
    this.send(ws, { type: "start", ai: true, persona: room.persona.name, question: room.question, endsAt: room.endsAt, now: Date.now() });
    this.countConversation();
  }

  relay(ws, s, text) {
    if (!s.room) return;
    const now = Date.now();
    if (now - s.lastMsg < INTERVALLE_MIN_MS) return this.send(ws, { type: "refused", reason: "fast" });
    const check = checkMessage(text);
    if (!check.ok) return this.send(ws, { type: "refused", reason: check.reason });
    s.lastMsg = now;
    this.send(ws, { type: "sent", text: check.text });
    if (s.room.ai) return this.askAi(ws, s.room, check.text);
    if (s.partner) this.send(s.partner, { type: "msg", text: check.text });
  }

  async askAi(ws, room, text) {
    room.history.push({ role: "user", content: text });
    if (room.busy) return; // la réponse en cours enchaînera sur ce message
    if (room.replies >= IA_MAX_REPONSES || !this.aiAvailable()) {
      return this.send(ws, { type: "ai_tired" });
    }
    room.busy = true;
    this.send(ws, { type: "typing" });
    try {
      const client = new Anthropic({ apiKey: this.env.ANTHROPIC_API_KEY });
      // L'API veut des rôles qui alternent : on regroupe les messages consécutifs du même côté.
      const messages = [];
      for (const m of room.history) {
        const last = messages[messages.length - 1];
        if (last && last.role === m.role) last.content += "\n" + m.content;
        else messages.push({ role: m.role, content: m.content });
      }
      const response = await client.messages.create({
        model: IA_MODELE,
        max_tokens: IA_MAX_TOKENS,
        thinking: { type: "disabled" },
        output_config: { effort: "low" },
        system: systemPrompt(room.lang, room.question, room.persona),
        messages,
      });
      const cost = response.usage.input_tokens * IA_PRIX_ENTREE + response.usage.output_tokens * IA_PRIX_SORTIE;
      this.spent += cost;
      await this.state.storage.put("ai_spent_usd", this.spent);
      if (response.stop_reason === "refusal") { this.send(ws, { type: "ai_tired" }); return; }
      const reply = response.content.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim();
      if (!reply || this.sessions.get(ws)?.room !== room) return;
      room.history.push({ role: "assistant", content: reply });
      room.replies += 1;
      this.send(ws, { type: "msg", text: reply });
    } catch (err) {
      console.error("IA:", err && err.message);
      this.send(ws, { type: "ai_tired" });
    } finally {
      room.busy = false;
      // Si la personne a écrit pendant que l'IA répondait, on enchaîne.
      const last = room.history[room.history.length - 1];
      if (last && last.role === "user" && !room.ended && this.sessions.get(ws)?.room === room) {
        room.history.pop();
        this.askAi(ws, room, last.content);
      }
    }
  }

  async report(ws, s) {
    if (!s.room) return;
    if (!s.room.ai && s.partner) {
      const target = this.sessions.get(s.partner);
      if (target) {
        const r = this.reports.get(target.ip) || { count: 0, until: 0 };
        r.count += 1;
        if (r.count >= SIGNALEMENTS_AVANT_BLOCAGE) { r.until = Date.now() + DUREE_BLOCAGE_MS; r.count = 0; }
        this.reports.set(target.ip, r);
        for (const [k, v] of this.reports) if (v.until && v.until < Date.now() && v.count === 0) this.reports.delete(k);
        await this.state.storage.put("reports", [...this.reports]);
      }
    }
    this.endRoom(s.room, "reported", ws);
  }

  endRoom(room, reason, by) {
    if (!room || room.ended) return;
    room.ended = true;
    clearTimeout(room.timer);
    for (const ws of [room.a, room.b]) {
      if (!ws) continue;
      const s = this.sessions.get(ws);
      if (s && s.room === room) { s.room = null; s.partner = null; }
      let why = reason;
      if (reason === "left" && ws !== by) why = "partner_left";
      if (reason === "reported") why = ws === by ? "you_reported" : "partner_left";
      this.send(ws, { type: "end", reason: why, ai: room.ai });
    }
  }

  onClose(ws) {
    const s = this.sessions.get(ws);
    for (const l of LANGS) if (this.waiting[l] === ws) this.waiting[l] = null;
    if (s && s.room) this.endRoom(s.room, "left", ws);
    this.sessions.delete(ws);
    this.broadcastOnline();
  }
}
