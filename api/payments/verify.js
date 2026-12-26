// ================================================================
// ARVEXA — API /api/payments/verify (vérification après retour client)
// ================================================================
// Quand l'utilisateur revient de la page de paiement, le front demande
// l'état réel de sa transaction (référence fournie par NOUS). Le serveur
// re-vérifie auprès de l'agrégateur, puis renvoie le statut du dépôt.
// Le navigateur ne peut rien falsifier : il n'envoie qu'une référence.
// ================================================================

const {
  getAdmin,
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  verifyIdToken
} = require('../_admin.js');

const CINETPAY_CHECK_URL = 'https://api-checkout.cinetpay.com/v2/payment/check';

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

    const dep = depSnap.docs[0].data() || {};
    if (dep.userId !== identity.uid) {
      return sendJson(res, 403, { ok: false, error: 'Transaction non autorisée' });
    }

    // Re-vérification temps réel auprès de l'agrégateur si toujours en attente
    let statut = dep.statut || 'en_attente';
    if (statut === 'en_attente') {
      const apiKey = process.env.CINETPAY_API_KEY;
      const siteId = process.env.CINETPAY_SITE_ID;
      if (apiKey && siteId) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          const resp = await fetch(CINETPAY_CHECK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apikey: apiKey, site_id: siteId, transaction_id: ref }),
            signal: controller.signal
          });
          clearTimeout(timer);
          const check = await resp.json().catch(() => null);
          const status = String(check && check.data && check.data.status || '').toUpperCase();
          if (status === 'ACCEPTED' && Number(check.data.amount) === Number(dep.montant)) {
            // Crédit idempotent (même logique que le webhook)
            const depRef = depSnap.docs[0].ref;
            const userRef = db.doc(`users/${identity.uid}`);
            const now = new Date().toISOString();
            await db.runTransaction(async (tx) => {
              const depTx = await tx.get(depRef);
              if (!depTx.exists) return;
              if ((depTx.data() || {}).statut === 'validé') return;
              const userTx = await tx.get(userRef);
              const u = userTx.exists ? userTx.data() || {} : {};
              tx.update(depRef, {
                statut: 'validé',
                statutPaiement: 'confirme',
                validatedAt: now,
                validatedBy: 'system:paiement_en_ligne',
                providerStatus: 'ACCEPTED',
                providerCheckedAt: now
              });
              if (userTx.exists) {
                tx.update(userRef, {
                  balance: (u.balance || 0) + Number(dep.montant),
                  realBalance: (u.realBalance || 0) + Number(dep.montant),
                  totalDeposits: (u.totalDeposits || 0) + Number(dep.montant),
                  lastDeposit: now,
                  hasDeposited: true,
                  isUnlocked: true
                });
              }
            });
            statut = 'validé';
          } else if (['REFUSED', 'CANCELED', 'CANCELLED'].includes(status)) {
            await depSnap.docs[0].ref.set(
              { statutPaiement: 'echec', providerStatus: status, providerCheckedAt: new Date().toISOString() },
              { merge: true }
            );
          } else if (status) {
            await depSnap.docs[0].ref.set(
              { providerStatus: status, providerCheckedAt: new Date().toISOString() },
              { merge: true }
            );
          }
        } catch (e) {
          console.error('[api/payments/verify] check agrégateur:', e && e.message);
        }
      }
    }

    return sendJson(res, 200, {
      ok: true,
      statut,
      montant: dep.montant || 0,
      providerStatus: dep.providerStatus || ''
    });
  } catch (err) {
    console.error('[api/payments/verify] Erreur:', err && err.message);
    return sendJson(res, 500, { ok: false, error: 'Erreur interne' });
  }
};
