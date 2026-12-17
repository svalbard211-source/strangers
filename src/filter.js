// Filtre des messages : pas de liens, pas de numéros, pas de réseaux sociaux, pas d'insultes graves.
const MAX = 300;

const LIEN = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|fr|net|org|io|be|ch|ca|me|gg|ly|co|xyz|tv|app|link)\b)/i;
const RESEAUX = /\b(snap(chat)?|twitter|facebook|fb|insta(gram)?|tiktok|telegram|whatsapp|discord|onlyfans|kik|wickr|signal)\b|@[a-z0-9_.]{3,}/i;
const MOT_INTERDIT = [
  "salope", "pute", "enculé", "encule", "nègre", "negre", "bougnoule", "pédé", "pede", "youpin",
  "nude", "nudes", "bite", "chatte", "porn", "porno",
  "nigger", "nigga", "faggot", "fag", "whore", "slut", "cunt", "retard", "dick", "cock", "pussy",
];

function normalise(t) {
  return t.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[0@]/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/4/g, "a").replace(/[5$]/g, "s");
}

// reason = code court, traduit côté navigateur
export function checkMessage(text) {
  if (typeof text !== "string") return { ok: false, reason: "empty" };
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, reason: "empty" };
  if (t.length > MAX) return { ok: false, reason: "long" };

  if (LIEN.test(t)) return { ok: false, reason: "link" };
  if (RESEAUX.test(t)) return { ok: false, reason: "social" };
  const chiffres = t.replace(/[^0-9]/g, "");
  if (chiffres.length >= 7) return { ok: false, reason: "number" };

  const n = normalise(t).replace(/\s+/g, " ");
  const mots = n.split(/[^a-z]+/);
  if (MOT_INTERDIT.some((m) => mots.includes(normalise(m)))) {
    return { ok: false, reason: "word" };
  }
  return { ok: true, text: t };
}
