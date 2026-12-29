// ================================================================
// VESTORA — API /api/payments/initiate (paiement automatique SasPay)
// ================================================================
// Le client envoie UNIQUEMENT le montant. Le serveur :
//   1. vérifie le jeton Firebase (utilisateur réel) ;
//   2. valide le montant (bornes + multiple de 5, exigence XOF) ;
//   3. applique la limite de dépôts en attente (anti-spam) ;
//   4. crée le document depots/{id} (statut en_attente, source paiement_en_ligne) ;
//   5. crée une session de checkout hébergé SasPay (Mobile Money +
//      cartes, Afrique de l'Ouest) et renvoie l'URL de paiement ;
//   6. l'utilisateur choisit son opérateur sur la page sécurisée SasPay.
//
// Secrets requis (variables Vercel) :
//   SASPAY_API_KEY            — clé sk_live_... (jamais côté client)
//   SASPAY_WEBHOOK_SECRET     — recommandé (signature HMAC du webhook)
//   FIREBASE_SERVICE_ACCOUNT_JSON
// ================================================================

const {
  getAdmin,
  readJsonBody,
  sameOrigin,
  applySecurityHeaders,
  sendJson,
  rateLimit,
  clientIp,
  verifyIdToken
} = require('../_admin.js');

const MIN_DEPOSIT = 3000;
const MAX_DEPOSIT = 1000000;
const MAX_PENDING_PER_DAY = 2;
const SASPAY_BASE = 'https://api.saspay.me/api/v1';

function makeTransactionId(uid) {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const u = uid.slice(0, 6).toUpperCase();
  return `ARV-${u}-${ts}-${rand}`;
}

function baseUrlOf(req) {
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'arvexa-finance.vercel.app')
    .split(',')[0].trim();
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function callSasPay(payload, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${SASPAY_BASE}/checkout-sessions/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.SASPAY_API_KEY || ''}`,
        'Idempotency-Key': payload.reference
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const text = await resp.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    return { ok: resp.ok, status: resp.status, data, raw: text.slice(0, 300) };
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

  if (!rateLimit('payinit:' + clientIp(req), 60 * 1000, 10)) {
    return sendJson(res, 429, { ok: false, error: 'Trop de requêtes, réessayez plus tard' });
  }

  let identity;
  try {
    identity = await verifyIdToken(auth.slice(7).trim());
  } catch (e) {
    return sendJson(res, 401, { ok: false, error: 'Session invalide ou expirée' });
  }

  let body;
  try {
    body = await readJsonBody(req, 64 * 1024);
  } catch (e) {
    return sendJson(res, 400, { ok: false, error: 'Requête invalide' });
  }

  // Validation du montant AVANT la vérification du fournisseur de
  // paiement (messages d'erreur plus précis pour l'utilisateur).
  const montant = body.montant;
  if (!Number.isInteger(montant) || montant < MIN_DEPOSIT || montant > MAX_DEPOSIT) {
    return sendJson(res, 400, {
      ok: false,
      error: `Le montant doit être compris entre ${MIN_DEPOSIT.toLocaleString('fr-FR')} et ${MAX_DEPOSIT.toLocaleString('fr-FR')} FCFA`
    });
  }
  if (montant % 5 !== 0) {
    return sendJson(res, 400, { ok: false, error: 'Le montant doit être un multiple de 5 FCFA' });
  }

  const apiKey = process.env.SASPAY_API_KEY;
  if (!apiKey) {
    console.error('[api/payments/initiate] SASPAY_API_KEY manquante');
    return sendJson(res, 503, {
      ok: false,
      error: "Le paiement automatique n'est pas encore activé. Contactez le support."
    });
  }

  const db = getAdmin().firestore();
  const uid = identity.uid;

  try {
    // Utilisateur
    const userSnap = await db.doc(`users/${uid}`).get();
    if (!userSnap.exists) {
      return sendJson(res, 400, { ok: false, error: 'Profil utilisateur introuvable' });
    }
    const user = userSnap.data() || {};

    // Limite anti-spam : dépôts en attente aujourd'hui
    const today = new Date().toISOString().split('T')[0];
    const pendingSnap = await db
      .collection('depots')
      .where('userId', '==', uid)
      .where('statut', '==', 'en_attente')
      .get();
    const todayPending = pendingSnap.docs.filter((d) => {
      const data = d.data() || {};
      return data.date === today;
    }).length;
    if (todayPending >= MAX_PENDING_PER_DAY) {
      return sendJson(res, 429, {
        ok: false,
        error: `Vous avez déjà ${MAX_PENDING_PER_DAY} paiements en attente aujourd'hui. Attendez leur confirmation.`
      });
    }

    const transactionId = makeTransactionId(uid);
    const origin = baseUrlOf(req);
    const userName = user.fullName || `${user.prenom || ''} ${user.nom || ''}`.trim() || 'Membre';
    const userEmail = (user.email || identity.email || '').slice(0, 120);

    // Document depot créé côté serveur (jamais par le client)
    const depotRef = await db.collection('depots').add({
      userId: uid,
      displayId: user.id || user.customerId || '',
      userName,
      userEmail,
      userPhone: (user.phone || '').replace(/\D/g, ''),
      userIndicatif: user.indicatif || '+227',
      montant,
      date: today,
      createdAt: new Date().toISOString(),
      timestamp: new Date().toISOString(),
      statut: 'en_attente',
      type: 'recharge',
      source: 'paiement_en_ligne',
      paymentMethod: 'paiement_en_ligne',
      provider: 'saspay',
      providerTransactionId: transactionId,
      saspaySessionId: null,
      statutPaiement: 'initie'
    });

    // Session de checkout hébergé SasPay
    const payload = {
      amount: String(montant),
      currency: 'XOF',
      country: 'NE',
      reference: transactionId,
      description: `Recharge portefeuille VESTORA (${montant} FCFA)`,
      customer_name: String(userName).slice(0, 80),
      customer_email: userEmail || 'membre@vestora.app',
      success_url: `${origin}/recharger.html?retour=paiement&ref=${encodeURIComponent(transactionId)}`,
      cancel_url: `${origin}/recharger.html?retour=annule`,
      webhook_url: `${origin}/api/payments/webhook`
    };

    const payResp = await callSasPay(payload);
    const payData = (payResp.data && payResp.data.data) || {};
    const payUrl = payData.checkout_url || payData.payment_url || payData.url || '';

    if (!payResp.ok || !payUrl) {
      // On marque le depot en echec d'initialisation (traçabilité)
      await depotRef.set(
        {
          statutPaiement: 'erreur_init',
          providerError: payResp.data
            ? `HTTP ${payResp.status} — ${(payResp.data.error && payResp.data.error.message) || payResp.raw || ''}`
            : `HTTP ${payResp.status}`
        },
        { merge: true }
      );
      console.error('[api/payments/initiate] Réponse SasPay:', payResp.status, payResp.raw);
      return sendJson(res, 502, {
        ok: false,
        error: "Impossible d'initier le paiement. Réessayez dans quelques instants."
      });
    }

    await depotRef.set(
      {
        statutPaiement: 'redirige',
        saspaySessionId: (payData.id || '').slice(0, 128)
      },
      { merge: true }
    );

    return sendJson(res, 200, {
      ok: true,
      paymentUrl: payUrl,
      reference: transactionId,
      montant
    });
  } catch (err) {
    console.error('[api/payments/initiate] Erreur:', err && err.message);
    return sendJson(res, 500, {
      ok: false,
      error: 'Erreur serveur. Réessayez dans quelques instants.'
    });
  }
};
