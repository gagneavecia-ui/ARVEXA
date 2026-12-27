// ================================================================
// ARVEXA — API /api/payments/initiate (paiement automatique)
// ================================================================
// Le client envoie UNIQUEMENT le montant. Le serveur :
//   1. vérifie le jeton Firebase (utilisateur réel) ;
//   2. valide le montant (bornes + multiple de 5, exigence XOF) ;
//   3. applique la limite de dépôts en attente (anti-spam) ;
//   4. crée le document depots/{id} (statut en_attente, source paiement_en_ligne) ;
//   5. initialise la session de paiement chez l'agrégateur (CinetPay)
//      qui accepte Mobile Money (MTN, Moov, Orange, Airtel, Wave...) et cartes ;
//   6. renvoie l'URL de paiement hébergée vers laquelle le navigateur
//      est redirigé. L'opérateur est choisi par l'utilisateur sur la
//      page de paiement sécurisée — plus aucun moyen manuel ni logo en dur.
//
// Secrets requis (variables Vercel) :
//   CINETPAY_API_KEY, CINETPAY_SITE_ID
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
const CINETPAY_PAYMENT_URL = 'https://api-checkout.cinetpay.com/v2/payment';

function makeTransactionId(uid) {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const u = uid.slice(0, 6).toUpperCase();
  return `ARV-${u}-${ts}-${rand}`;
}

function baseUrlOf(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'arvexa-finance.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
}

async function callCinetPay(payload, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(CINETPAY_PAYMENT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await resp.json().catch(() => null);
    return { ok: resp.ok, status: resp.status, data };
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

  const apiKey = process.env.CINETPAY_API_KEY;
  const siteId = process.env.CINETPAY_SITE_ID;
  if (!apiKey || !siteId) {
    console.error('[api/payments/initiate] CINETPAY_API_KEY / CINETPAY_SITE_ID manquants');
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

    // Document depot créé côté serveur (jamais par le client)
    const depotRef = await db.collection('depots').add({
      userId: uid,
      displayId: user.id || user.customerId || '',
      userName,
      userEmail: user.email || identity.email || '',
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
      provider: 'cinetpay',
      providerTransactionId: transactionId,
      statutPaiement: 'initie'
    });

    // Initialisation de la session de paiement (agregateur)
    const payResp = await callCinetPay({
      apikey: apiKey,
      site_id: siteId,
      transaction_id: transactionId,
      amount: montant,
      currency: 'XOF',
      description: `Recharge portefeuille ARVEXA (${montant} FCFA)`,
      channels: 'ALL',
      customer_id: uid,
      customer_name: (user.prenom || userName).slice(0, 50),
      customer_surname: (user.nom || '').slice(0, 50) || '-',
      customer_email: (user.email || identity.email || '').slice(0, 100),
      customer_phone_number: (user.phone || '').replace(/\D/g, '').slice(0, 15) || undefined,
      notify_url: `${origin}/api/payments/webhook`,
      return_url: `${origin}/recharger.html?retour=paiement&ref=${encodeURIComponent(transactionId)}`,
      metadata: depotRef.id
    });

    const payUrl = payResp.data && payResp.data.data && payResp.data.data.payment_url;

    if (!payResp.ok || !payUrl) {
      // On marque le depot en echec d'initialisation (traçabilité)
      await depotRef.set(
        {
          statutPaiement: 'erreur_init',
          providerError: (payResp.data && payResp.data.description) || `HTTP ${payResp.status}`
        },
        { merge: true }
      );
      console.error('[api/payments/initiate] Réponse agrégateur:', payResp.status, payResp.data);
      return sendJson(res, 502, {
        ok: false,
        error: "Impossible d'initier le paiement. Réessayez dans quelques instants."
      });
    }

    await depotRef.set(
      { statutPaiement: 'redirige', paymentToken: (payResp.data.data.payment_token || '').slice(0, 200) },
      { merge: true }
    );

    return sendJson(res, 200, {
      ok: true,
      paymentUrl: payUrl,
      reference: transactionId,
      depotId: depotRef.id
    });
  } catch (err) {
    console.error('[api/payments/initiate] Erreur:', err && err.message);
    return sendJson(res, 500, { ok: false, error: 'Erreur interne, réessayez' });
  }
};
