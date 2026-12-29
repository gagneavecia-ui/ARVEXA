// ================================================================
// VESTORA — API /api/payments/verify (vérification après retour client)
// ================================================================
// Quand l'utilisateur revient de la page de paiement, le front demande
// l'état réel de sa transaction (référence fournie par NOUS). Le serveur
// re-vérifie auprès de SasPay (statut de session + montant), puis crédite
// idempotemment. Le navigateur ne peut rien falsifier : il n'envoie qu'une
// référence.
// ================================================================

const {
  getAdmin,
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  verifyIdToken
} = require('../_admin.js');

const { creditValidatedDeposit } = require('../_credit.js');

const SASPAY_BASE = 'https://api.saspay.me/api/v1';

async function saspayGet(path, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${SASPAY_BASE}${path}`, {
      headers: { Authorization: `Bearer ${process.env.SASPAY_API_KEY || ''}` },
      signal: controller.signal
    });
    const text = await resp.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: resp.status, json, raw: text.slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (!sameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: 'Origine non autorisée' });
  }

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(res, 405, { ok: false, error: 'Méthode non autorisée' });
  }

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

  const url = new URL(req.url, 'http://x');
  const ref = (url.searchParams.get('ref') || '').trim();
  if (!ref || ref.length > 80) {
    return sendJson(res, 400, { ok: false, error: 'Référence invalide' });
  }

  const db = getAdmin().firestore();

  try {
    const depSnap = await db
      .collection('depots')
      .where('providerTransactionId', '==', ref)
      .limit(1)
      .get();

    if (depSnap.empty) {
      return sendJson(res, 404, { ok: false, error: 'Transaction introuvable' });
    }

    const depDoc = depSnap.docs[0];
    const dep = depDoc.data() || {};
    if (dep.userId !== identity.uid) {
      return sendJson(res, 403, { ok: false, error: 'Transaction non autorisée' });
    }

    // Re-vérification temps réel auprès de SasPay si toujours en attente
    let statut = dep.statut || 'en_attente';
    if (statut === 'en_attente' && process.env.SASPAY_API_KEY && dep.saspaySessionId) {
      try {
        const statusRes = await saspayGet(
          `/checkout-sessions/${encodeURIComponent(dep.saspaySessionId)}/status/`
        );
        const s = (statusRes.json && statusRes.json.data) || statusRes.json || {};
        const sessionStatus = String(s.status || '').toUpperCase();
        const txStatus = String(s.transaction_status || '').toUpperCase();

        if (sessionStatus === 'SUCCESS' || txStatus === 'SUCCESS' || sessionStatus === 'COMPLETED') {
          // Montant réellement payé re-vérifié sur le détail de session
          const detailRes = await saspayGet(
            `/checkout-sessions/${encodeURIComponent(dep.saspaySessionId)}/`
          );
          const d = (detailRes.json && detailRes.json.data) || detailRes.json || {};
          const paidAmount = Math.round(parseFloat(d.amount || d.charged || '0'));
          if (paidAmount === Number(dep.montant)) {
            await creditValidatedDeposit(db, depDoc.ref, dep, {
              providerStatus: 'SUCCESS',
              providerMethod: String(d.payment_method || d.network || ''),
              validatedBy: 'system:saspay_verify'
            });
            statut = 'validé';
          }
        } else if (['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(sessionStatus)) {
          await depDoc.ref.set(
            {
              statutPaiement: 'echec',
              providerStatus: sessionStatus,
              providerCheckedAt: new Date().toISOString()
            },
            { merge: true }
          );
          statut = 'echec';
        }
      } catch (e) {
        console.error('[api/payments/verify] re-vérification SasPay:', e && e.message);
      }
    }

    const refreshed = (await depDoc.ref.get()).data() || {};
    return sendJson(res, 200, {
      ok: true,
      statut: refreshed.statut || statut,
      montant: refreshed.montant || dep.montant,
      reference: ref
    });
  } catch (err) {
    console.error('[api/payments/verify] Erreur:', err && err.message);
    return sendJson(res, 500, { ok: false, error: 'Erreur serveur' });
  }
};
