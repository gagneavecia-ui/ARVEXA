// ================================================================
// ARVEXA — API /api/admin/verify (protection réelle de l'espace admin)
// ================================================================
// Le front-end seul (comparaison d'e-mail en JavaScript) n'est PAS une
// sécurité. Cette fonction :
//   1. vérifie le jeton Firebase Auth SIGNATURE + validité + révocation ;
//   2. exige le claim serveur admin == true OU le document admins/{uid} ;
//   3. renvoie 403 pour tout compte non autorisé.
// Les pages /admin appellent cette fonction après connexion : si la
// réponse n'est pas ok, elles déconnectent l'utilisateur.
// ================================================================

const {
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  persistentRateLimit,
  rateLimit,
  clientIp,
  verifyIdToken,
  getAdmin
} = require('../_admin.js');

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

  const auth = (req.headers.authorization || '').trim();
  if (!auth.startsWith('Bearer ') || auth.length < 30) {
    return sendJson(res, 401, { ok: false, error: 'Authentification requise' });
  }

  // Limite de débit PERSISTANTE (Firestore) : résiste à la répartition
  // entre instances serverless — le brute-force du jeton admin est
  // bloqué globalement, pas seulement par instance.
  const ip = clientIp(req);
  let db = null;
  try { db = getAdmin().firestore(); } catch (e) { db = null; }
  const allowed = db
    ? await persistentRateLimit(db, 'adminverify:' + ip, 60 * 1000, 20, 'adminverify:mem:' + ip)
    : rateLimit('adminverify:mem:' + ip, 60 * 1000, 20);
  if (!allowed) {
    return sendJson(res, 429, { ok: false, error: 'Trop de requêtes' });
  }

  try {
    const identity = await verifyIdToken(auth.slice(7).trim());
    if (!identity.admin) {
      return sendJson(res, 403, { ok: false, error: 'Accès réservé à l’administration' });
    }
    return sendJson(res, 200, {
      ok: true,
      uid: identity.uid,
      email: identity.email
    });
  } catch (e) {
    // Token invalide, expiré, révoqué ou service non configuré
    const msg = e && e.message && e.message.includes('FIREBASE_SERVICE_ACCOUNT_JSON')
      ? 'Service de vérification indisponible'
      : 'Session invalide ou expirée';
    return sendJson(res, 401, { ok: false, error: msg });
  }
};
