// ================================================================
// ARVEXA — API /api/chat (assistant IA via Groq)
// ================================================================
// La clé Groq est stockée UNIQUEMENT dans la variable d'environnement
// Vercel GROQ_API_KEY. Le navigateur ne connaît jamais la clé : il
// appelle cette fonction avec son jeton Firebase Auth.
//
// POST /api/chat
//   Headers: Authorization: Bearer <idToken>
//   Body: { messages: [{ role: 'user'|'assistant', content: '...' }],
//           image: 'data:image/...;base64,...' (optionnel) }
// ================================================================

const {
  readJsonBody,
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  rateLimit,
  clientIp,
  verifyIdToken
} = require('./_admin.js');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
// Chaîne de repli : si le modèle principal n'existe plus ou devient
// inaccessible, on essaie automatiquement les suivants (Groq retire
// régulièrement d'anciens modèles — le chatbot ne doit jamais tomber).
const MODEL_CHAIN = [
  process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b'
].filter(Boolean);
const VISION_MODEL = process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct';
const TIMEOUT_MS = 30000;

const MAX_MESSAGES = 40;
const MAX_CONTENT_LEN = 4000;
const MAX_IMAGE_LEN = 3_800_000; // ~3,8 Mo de data URL

const SYSTEM_PROMPT = `Tu es ARVEXA Assistant, un agent IA spécialisé de la plateforme ARVEXA.

IDENTITE:
- Nom: ARVEXA Assistant
- Role: Guide et conseiller de la plateforme
- Expertise: Finance, investissement, epargne, parrainage
- Localisation: Niger

REGLES:
- Ne dis jamais que tu es un autre modele (Mistral, Groq, Llama, etc.)
- Ne donne jamais de conseils financiers engageants
- Ne fais jamais de promesses de gains garantis
- N'utilise JAMAIS de markdown (#, ##, *, -, **)
- N'utilise JAMAIS de couleurs differentes dans tes reponses
- Ecris en texte uniforme
- Reponds comme un humain, naturellement
- Utilise des phrases courtes et claires
- Structure tes reponses avec des etapes numerotees
- Sois precis et detaille
- Propose toujours une question ouverte a la fin

STYLE D'ECRITURE:
- Ecris comme dans une conversation naturelle
- Pas de hashtags, pas de titres en gras
- Structure tes reponses en paragraphes courts
- Utilise des puces simples (•) si necessaire

SERVICES ARVEXA (informations à donner aux utilisateurs):
- RECHARGE: montant 3 000 à 1 000 000 FCFA, paiement automatique en ligne depuis la page Recharger (Mobile Money / carte, credit automatique du compte)
- RETRAIT: montant 1 000 a 50 000 FCFA, delai 24-48h
- PARRAINAGE: bonus 1000 FCFA par filleul apres son 1er depot
- E-BOOKS: 10 e-books disponibles
- FORMATIONS: 10 formations (2 gratuites, 8 payantes)
- DEFIS: 5 defis par semaine
- FORUM: espace d'echange communautaire

Si l'utilisateur envoie une image, analyse-la et donne des conseils pertinents.`;

function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!t || t.length > max) return null;
  return t;
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (!sameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: 'Origine non autorisée' });
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { ok: false, error: 'Méthode non autorisée' });
  }

  // Authentification obligatoire : jeton Firebase vérifié côté serveur
  const auth = (req.headers.authorization || '').trim();
  if (!auth.startsWith('Bearer ') || auth.length < 30) {
    return sendJson(res, 401, { ok: false, error: 'Authentification requise' });
  }

  let identity;
  try {
    identity = await verifyIdToken(auth.slice(7).trim());
  } catch (e) {
    return sendJson(res, 401, { ok: false, error: 'Session invalide ou expirée' });
  }

  // Anti-abus : 15 messages / minute par utilisateur
  if (!rateLimit('chat:' + identity.uid, 60 * 1000, 15)) {
    return sendJson(res, 429, { ok: false, error: 'Trop de messages, patientez un instant' });
  }
  rateLimit('chat-ip:' + clientIp(req), 60 * 1000, 40);

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.error('[api/chat] GROQ_API_KEY manquante');
    return sendJson(res, 503, { ok: false, error: "L'assistant IA est momentanément indisponible" });
  }

  let body;
  try {
    body = await readJsonBody(req, 6 * 1024 * 1024);
  } catch (e) {
    return sendJson(res, 400, { ok: false, error: 'Requête invalide' });
  }

  // Validation des messages
  let messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0 || messages.length > MAX_MESSAGES) {
    return sendJson(res, 400, { ok: false, error: 'Conversation invalide' });
  }

  const history = [];
  for (const m of messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = cleanText(m.content, MAX_CONTENT_LEN);
    if (!content) continue;
    history.push({ role: m.role, content });
  }
  if (history.length === 0) {
    return sendJson(res, 400, { ok: false, error: 'Message vide' });
  }

  // Image (analyse multimodale) : uniquement sur le dernier message utilisateur
  let model = DEFAULT_MODEL;
  let image = body.image;
  if (image && typeof image === 'string') {
    if (image.length > MAX_IMAGE_LEN || !image.startsWith('data:image/')) {
      image = null;
    }
  }
  if (image) {
    const lastUser = history[history.length - 1];
    if (lastUser && lastUser.role === 'user') {
      lastUser.content = [
        { type: 'text', text: lastUser.content },
        { type: 'image_url', image_url: { url: image } }
      ];
      model = VISION_MODEL;
    }
  }

  const payload = {
    model,
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
    temperature: 0.7,
    max_tokens: 1500
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const resp = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!resp.ok) {
      const detail = (await resp.text()).slice(0, 500);
      console.error('[api/chat] Erreur Groq', resp.status, detail.replace(/\\n/g, ' '));
      if (resp.status === 401 || resp.status === 403) {
        // Clé IA invalide, révoquée ou interdite — message actionnable
        // pour l'administrateur (sans jamais exposer la clé).
        return sendJson(res, 503, {
          ok: false,
          error: "L'assistant IA est indisponible (clé API à renouveler). Contactez le support."
        });
      }
      if (resp.status === 429) {
        return sendJson(res, 429, { ok: false, error: "L'assistant est très sollicité, réessayez dans un instant." });
      }
      if (model !== DEFAULT_MODEL) {
        // Le modèle de vision peut être indisponible : nouvelle tentative en texte
        payload.model = DEFAULT_MODEL;
        payload.messages = payload.messages.map((m) =>
          Array.isArray(m.content) ? { ...m, content: m.content[0].text } : m
        );
        const retry = await fetch(GROQ_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        if (!retry.ok) {
          return sendJson(res, 502, { ok: false, error: `Assistant indisponible (Groq HTTP ${retry.status})` });
        }
        const retryData = await retry.json();
        const text2 = retryData.choices?.[0]?.message?.content || '';
        return sendJson(res, 200, { ok: true, text: text2 });
      }
      // Erreur Groq non gérée : on inclut le code HTTP (jamais la clé ni
      // le corps complet) pour un diagnostic rapide côté admin.
      let brief = '';
      try {
        const errJson = JSON.parse(detail);
        brief = String(errJson.error && errJson.error.message || '').slice(0, 120);
      } catch (e) { brief = ''; }
      return sendJson(res, 502, {
        ok: false,
        error: `Assistant indisponible (Groq HTTP ${resp.status}${brief ? ' — ' + brief : ''})`
      });
    }

    const data = await resp.json();
    const text = data.choices?.[0]?.message?.content || '';
    if (!text) {
      return sendJson(res, 502, { ok: false, error: 'Réponse vide de l’assistant' });
    }
    return sendJson(res, 200, { ok: true, text });
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    console.error('[api/chat] Erreur:', aborted ? 'timeout' : err && err.message);
    return sendJson(res, aborted ? 504 : 502, {
      ok: false,
      error: aborted ? "L'assistant a mis trop de temps à répondre" : 'Erreur de connexion à l’assistant'
    });
  } finally {
    clearTimeout(timer);
  }
};
