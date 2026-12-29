// ================================================================
// VESTORA — API /api/payments/webhook (notification SasPay)
// ================================================================
// Appelé par SasPay après un paiement. Principes de sécurité :
//   1. signature HMAC-SHA256 hex sur "{timestamp}.{corps_brut}" vérifiée
//      quand SASPAY_WEBHOOK_SECRET est configuré (headers X-Webhook-*) ;
//   2. ON NE CROIT JAMAIS LES CHAMPS DU WEBHOOK : la transaction est
//      re-vérifiée via l'API officielle SasPay (clé serveur) avant crédit ;
//   3. crédit idempotent en transaction Firestore (jamais deux fois) ;
//   4. montant repris du document serveur, jamais du payload ;
//   5. toute anomalie est journalisée et le dépôt marqué « anomalie ».
// ================================================================

const crypto = require('crypto');
const { getAdmin, applySecurityHeaders } = require('../_admin.js');
const { creditValidatedDeposit } = require('../_credit.js');

const SASPAY_BASE = 'https://api.saspay.me/api/v1';
const TOLERANCE_SECONDS = 300;

module.exports.config = { api: { bodyParser: false } }; // corps brut pour la signature

function readRawBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error('Corps trop volumineux'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function verifySignature(rawBody, signature, timestamp, secret) {
  const now = Math.floor(Date.now() / 1000);
  if (!timestamp || Math.abs(now - Number(timestamp)) > TOLERANCE_SECONDS) {
    return { ok: false, reason: 'timestamp_expired' };
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const a = Buffer.from(String(signature || ''));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return { ok: false, reason: 'signature_invalid' };
  return crypto.timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'signature_invalid' };
}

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

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).send('Method Not Allowed');
  }

  let raw = '';
  try {
    raw = await readRawBody(req);
  } catch (e) {
    return res.status(400).send('Bad Request');
  }

  // 1. Signature HMAC (si le secret est configuré)
  const secret = process.env.SASPAY_WEBHOOK_SECRET;
  if (secret) {
    const check = verifySignature(
      raw,
      req.headers['x-webhook-signature'],
      req.headers['x-webhook-timestamp'],
      secret
    );
    if (!check.ok) {
      console.warn('[api/payments/webhook] rejeté :', check.reason);
      return res.status(401).send('Signature invalide');
    }
  } else {
    // Sans secret de signature, le webhook reste un simple DÉCLENCHEUR :
    // aucune donnée du payload n'est utilisée pour créditer, tout est
    // re-vérifié via l'API SasPay ci-dessous.
    console.warn('[api/payments/webhook] SASPAY_WEBHOOK_SECRET absent — re-vérification API stricte');
  }

  let payload = {};
  try { payload = JSON.parse(raw || '{}'); } catch (e) { payload = {}; }

  const event = payload.event || req.headers['x-webhook-event'] || '';
  const data = payload.data || {};
  const reference = String(data.reference || '').trim();
  const transactionId = String(data.id || '').trim();

  // SasPay exige une réponse 200 pour ne pas rappeler sans fin.
  if (!reference && !transactionId) {
    console.error('[api/payments/webhook] référence/ID manquants — acquitté sans traitement');
    return res.status(200).send('OK');
  }

  try {
    const db = getAdmin().firestore();

    // 2. Le dépôt est retrouvé par la référence fournie PAR NOUS à
    //    l'initialisation (jamais par un montant ou un uid du payload).
    let depSnap = null;
    if (reference) {
      depSnap = await db
        .collection('depots')
        .where('providerTransactionId', '==', reference)
        .limit(1)
        .get();
    }
    if ((!depSnap || depSnap.empty) && transactionId) {
      depSnap = await db
        .collection('depots')
        .where('saspaySessionId', '==', transactionId)
        .limit(1)
        .get();
    }
    if (!depSnap || depSnap.empty) {
      console.error('[api/payments/webhook] depot introuvable pour', reference || transactionId);
      return res.status(200).send('OK');
    }

    const depDoc = depSnap.docs[0];
    const depot = depDoc.data() || {};

    if (depot.statut === 'validé' || depot.statut === 'valide') {
      return res.status(200).send('OK'); // idempotent
    }

    if (event === 'transaction.failed' || event === 'transaction.cancelled') {
      await depDoc.ref.set(
        { statutPaiement: 'echec', providerStatus: String(data.status || event) },
        { merge: true }
      );
      return res.status(200).send('OK');
    }

    // 3. Re-vérification officielle auprès de SasPay (source de vérité)
    const sessionKey = depot.saspaySessionId || transactionId;
    let verified = false;
    let paidAmount = 0;
    let method = '';

    if (process.env.SASPAY_API_KEY && sessionKey) {
      try {
        const statusRes = await saspayGet(
          `/checkout-sessions/${encodeURIComponent(sessionKey)}/status/`
        );
        const s = (statusRes.json && statusRes.json.data) || statusRes.json || {};
        const sessionStatus = String(s.status || '').toUpperCase();
        const txStatus = String(s.transaction_status || '').toUpperCase();

        if (sessionStatus === 'SUCCESS' || txStatus === 'SUCCESS' || sessionStatus === 'COMPLETED') {
          const detailRes = await saspayGet(
            `/checkout-sessions/${encodeURIComponent(sessionKey)}/`
          );
          const d = (detailRes.json && detailRes.json.data) || detailRes.json || {};
          paidAmount = Math.round(parseFloat(d.amount || d.charged || '0'));
          method = String(d.payment_method || d.network || '');
          verified = paidAmount === Number(depot.montant);
        } else if (['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(sessionStatus)) {
          await depDoc.ref.set(
            { statutPaiement: 'echec', providerStatus: sessionStatus },
            { merge: true }
          );
          return res.status(200).send('OK');
        } else {
          // WAITING / PENDING : rien à créditer pour l'instant
          await depDoc.ref.set(
            { providerStatus: sessionStatus, providerCheckedAt: new Date().toISOString() },
            { merge: true }
          );
          return res.status(200).send('OK');
        }
      } catch (e) {
        console.error('[api/payments/webhook] re-vérification SasPay:', e && e.message);
        return res.status(200).send('OK'); // SasPay réessaiera
      }
    }

    if (!verified) {
      await depDoc.ref.set(
        {
          statutPaiement: 'anomalie',
          anomalyReason: `vérification SasPay non concluante (${reference || transactionId})`,
          providerCheckedAt: new Date().toISOString()
        },
        { merge: true }
      );
      console.error('[api/payments/webhook] ANOMALIE', reference || transactionId);
      return res.status(200).send('OK');
    }

    // 4. Crédit idempotent (montant = document serveur)
    await creditValidatedDeposit(db, depDoc.ref, depot, {
      providerStatus: 'SUCCESS',
      providerMethod: method,
      validatedBy: 'system:saspay_webhook'
    });

    return res.status(200).send('OK');
  } catch (err) {
    console.error('[api/payments/webhook] Erreur:', err && err.message);
    return res.status(200).send('OK');
  }
};
