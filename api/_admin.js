// ================================================================
// ARVEXA — Module partagé des fonctions serverless (non déployé)
// ================================================================
// Initialise le SDK Firebase Admin UNE SEULE FOIS par instance,
// à partir du secret FIREBASE_SERVICE_ACCOUNT_JSON (variables
// d'environnement Vercel). Aucun secret n'est jamais écrit en dur.
// ================================================================

let _admin = null;
let _initError = null;

function getAdmin() {
  if (_admin) return _admin;
  if (_initError) throw _initError;
  try {
    const admin = require('firebase-admin');
    if (!admin.apps.length) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (!raw) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON manquant dans les variables Vercel');
      }
      const serviceAccount = JSON.parse(raw);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id
      });
    }
    _admin = admin;
    return _admin;
  } catch (err) {
    _initError = err;
    throw err;
  }
}

// ---------- Lecture du corps JSON (limité) ----------
async function readJsonBody(req, maxBytes = 512 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error('Corps de requête trop volumineux');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8') || '{}';
  return JSON.parse(raw);
}

// ---------- CORS même origine ----------
function sameOrigin(req) {
  const origin = req.headers.origin || '';
  const host = req.headers.host || '';
  if (!origin) return true; // même site sans Origin (fetch même origine n'envoie pas toujours Origin)
  try {
    return new URL(origin).host === host;
  } catch (e) {
    return false;
  }
}

function applySecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res, status, payload) {
  res.status(status).json(payload);
}

// ---------- Rate limit mémoire (par instance) ----------
const rateMap = new Map();

function rateLimit(key, windowMs, maxPerWindow) {
  const now = Date.now();
  for (const [k, arr] of rateMap.entries()) {
    const alive = arr.filter((t) => now - t < windowMs);
    if (alive.length === 0) rateMap.delete(k);
    else rateMap.set(k, alive);
  }
  const arr = rateMap.get(key) || [];
  if (arr.length >= maxPerWindow) return false;
  arr.push(now);
  rateMap.set(key, arr);
  return true;
}

function clientIp(req) {
  return (
    (req.headers['x-real-ip'] || '').split(',')[0].trim() ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    'inconnu'
  );
}

// ---------- Vérification du jeton Firebase Auth ----------
// Renvoie { uid, email, admin } ou lève une erreur.
async function verifyIdToken(bearerToken) {
  const admin = getAdmin();
  const decoded = await admin.auth().verifyIdToken(bearerToken, true);
  let isAdmin = decoded.admin === true;
  if (!isAdmin) {
    // Liste blanche Firestore : admins/{uid}
    try {
      const snap = await admin.firestore().doc(`admins/${decoded.uid}`).get();
      isAdmin = snap.exists();
    } catch (e) {
      isAdmin = false;
    }
  }
  if (!isAdmin && decoded.email_verified === true) {
    // Liste blanche serveur par e-mail (Vercel ADMIN_EMAILS, séparées par
    // des virgules). L'e-mail est validé par Firebase Auth (jeton signé +
    // email_verified) : la décision reste 100 % côté serveur.
    const allow = (process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allow.includes(String(decoded.email || '').toLowerCase())) {
      isAdmin = true;
    }
  }
  return { uid: decoded.uid, email: decoded.email || '', admin: isAdmin };
}

module.exports = {
  getAdmin,
  readJsonBody,
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  rateLimit,
  clientIp,
  verifyIdToken
};
