// ================================================================
// VESTORA — API /api/notify (fonction serverless Vercel)
// ================================================================
// Le token du bot Telegram est stocké UNIQUEMENT dans les variables
// d'environnement Vercel (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID).
// Aucun secret n'est exposé dans le code client ou le dépôt GitHub.
//
// Le navigateur appelle : POST /api/notify { "title": "...", "message": "..." }
// ================================================================

const MAX_TITLE = 120;
const MAX_MESSAGE = 3500;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_PER_WINDOW = 12;

// Rate limit PERSISTANT (Firestore, via api/_admin.js) : les instances
// serverless partagent le compteur — un attaquant ne peut plus répartir
// ses requêtes pour contourner la limite. Repli mémoire automatique.
const { getAdmin, persistentRateLimit } = require('./_admin.js');

function cleanOldEntries(now) {
  for (const [key, arr] of rateMap.entries()) {
    const alive = arr.filter((t) => now - t < RATE_WINDOW_MS);
    if (alive.length === 0) {
      rateMap.delete(key);
    } else {
      rateMap.set(key, alive);
    }
  }
}

async function isRateLimited(ip) {
  let db = null;
  try { db = getAdmin().firestore(); } catch (e) { db = null; }
  if (db) {
    return !(await persistentRateLimit(db, 'notify:' + ip, RATE_WINDOW_MS, RATE_MAX_PER_WINDOW, 'notify:mem:' + ip));
  }
  // Repli mémoire (par instance)
  const now = Date.now();
  cleanOldEntries(now);
  const arr = rateMap.get(ip) || [];
  if (arr.length >= RATE_MAX_PER_WINDOW) return true;
  arr.push(now);
  rateMap.set(ip, arr);
  return false;
}

function safeStr(v, max) {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > max) return null;
  // Supprime les caractères de contrôle
  return trimmed.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

module.exports = async function handler(req, res) {
  // CORS strict : uniquement le même domaine.
  const origin = req.headers.origin || '';
  const host = req.headers.host || '';
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return res.status(403).json({ ok: false, error: 'Origine non autorisée' });
      }
    } catch (e) {
      return res.status(403).json({ ok: false, error: 'Origine invalide' });
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(405).json({ ok: false, error: 'Méthode non autorisée' });
  }

  // Anti-spam basique
  const ip =
    (req.headers['x-real-ip'] || '').split(',')[0].trim() ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    'inconnu';
  if (await isRateLimited(ip)) {
    return res.status(429).json({ ok: false, error: 'Trop de requêtes, réessayez plus tard' });
  }

  // Configuration depuis les variables d'environnement Vercel (JAMAIS en dur)
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) {
    console.error('[api/notify] Variables d\'environnement manquantes');
    return res.status(500).json({ ok: false, error: 'Service de notification indisponible' });
  }

  // Lecture du corps (limité)
  let body;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16 * 1024) throw new Error('Corps trop volumineux');
      chunks.push(chunk);
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch (e) {
    return res.status(400).json({ ok: false, error: 'Corps de requête invalide' });
  }

  const title = safeStr(body.title, MAX_TITLE) || 'VESTORA';
  const message = safeStr(body.message, MAX_MESSAGE);
  if (!message) {
    return res.status(400).json({ ok: false, error: 'Message invalide' });
  }

  const tgPayload = {
    chat_id: chatId,
    text: `<b>${title}</b>\n${message}`,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };

  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tgPayload)
    });
    if (!resp.ok) {
      // Ne jamais renvoyer le détail Telegram (ni le token) au client
      console.error('[api/notify] Réponse Telegram:', resp.status);
      return res.status(502).json({ ok: false, error: 'Échec d\'envoi de la notification' });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[api/notify] Erreur réseau:', err && err.message);
    return res.status(502).json({ ok: false, error: 'Échec d\'envoi de la notification' });
  }
};
