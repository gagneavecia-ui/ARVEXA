// ================================================================
// ARVEXA — API /api/payments/webhook (notification agrégateur)
// ================================================================
// Appelé par CinetPay après un paiement. Principes de sécurité :
//   1. NE JAMAIS croire les champs du webhook : on re-vérifie la
//      transaction via l'API officielle /v2/payment/check (clé serveur) ;
//   2. crédit idempotent en transaction Firestore (pas de double crédit
//      si le webhook est rappelé plusieurs fois) ;
//   3. montant + devise vérifiés avant tout crédit ;
//   4. toute anomalie est journalisée et le dépôt marqué « anomalie ».
// ================================================================

const { getAdmin, applySecurityHeaders } = require('../_admin.js');

const CINETPAY_CHECK_URL = 'https://api-checkout.cinetpay.com/v2/payment/check';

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

async function checkWithCinetPay(transactionId) {
  const apiKey = process.env.CINETPAY_API_KEY;
  const siteId = process.env.CINETPAY_SITE_ID;
  if (!apiKey || !siteId) throw new Error('Config agrégateur manquante');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const resp = await fetch(CINETPAY_CHECK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apikey: apiKey, site_id: siteId, transaction_id: transactionId }),
      signal: controller.signal
    });
    return await resp.json().catch(() => null);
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

  // Le webhook CinetPay peut arriver en form-urlencoded ou JSON
  let params = {};
  const ctype = (req.headers['content-type'] || '').toLowerCase();
  if (ctype.includes('application/json')) {
    try {
      params = JSON.parse(raw || '{}');
    } catch (e) {
      params = {};
    }
  } else {
    params = Object.fromEntries(new URLSearchParams(raw));
  }

  const transactionId = String(params.cpm_trans_id || params.transaction_id || '').trim();
  if (!transactionId) {
    // CinetPay exige une réponse 200 même si l'ID est absent (sinon il
    // rappelle sans fin). On journalise pour traçabilité.
    console.error('[api/payments/webhook] transaction_id manquant');
    return res.status(200).send('OK');
  }

  try {
    const check = await checkWithCinetPay(transactionId);
    const data = check && check.data;
    if (!data) {
      console.error('[api/payments/webhook] vérification sans réponse pour', transactionId);
      return res.status(200).send('OK');
    }

    const status = String(data.status || '').toUpperCase();
    const db = getAdmin().firestore();

    // Le dépôt est retrouvé par l'ID de transaction fourni PAR NOUS au
    // moment de l'initialisation (pas par un champ du webhook).
    const depSnap = await db
      .collection('depots')
      .where('providerTransactionId', '==', transactionId)
      .limit(1)
      .get();

    if (depSnap.empty) {
      console.error('[api/payments/webhook] depot introuvable pour', transactionId);
      return res.status(200).send('OK');
    }

    const depRef = depSnap.docs[0].ref;
    const depot = depSnap.docs[0].data() || {};

    if (['REFUSED', 'CANCELED', 'CANCELLED'].includes(status)) {
      await depRef.set(
        {
          statutPaiement: 'echec',
          providerStatus: status,
          providerMethod: data.payment_method || '',
          providerCheckedAt: new Date().toISOString()
        },
        { merge: true }
      );
      return res.status(200).send('OK');
    }

    if (status !== 'ACCEPTED') {
      // WAITING / PENDING : rien à créditer pour l'instant
      await depRef.set(
        { providerStatus: status, providerCheckedAt: new Date().toISOString() },
        { merge: true }
      );
      return res.status(200).send('OK');
    }

    // === PAIEMENT ACCEPTÉ : vérifications strictes puis crédit ===
    const montantAnnonce = Number(data.amount);
    const devise = String(data.currency || '').toUpperCase();
    const montantAttendu = Number(depot.montant);

    if (!Number.isFinite(montantAnnonce) || montantAnnonce !== montantAttendu || devise !== 'XOF') {
      await depRef.set(
        {
          statutPaiement: 'anomalie',
          anomalyReason: `montant/devise incohérents (${montantAnnonce} ${devise} vs ${montantAttendu} XOF)`,
          providerStatus: status,
          providerCheckedAt: new Date().toISOString()
        },
        { merge: true }
      );
      console.error('[api/payments/webhook] ANOMALIE montant/devise', transactionId, montantAnnonce, devise);
      return res.status(200).send('OK');
    }

    const userRef = db.doc(`users/${depot.userId}`);
    const now = new Date().toISOString();

    // Transaction idempotente : si le dépôt est déjà validé, on ne
    // crédite JAMAIS deux fois (lecture du statut DANS la transaction).
    await db.runTransaction(async (tx) => {
      const depTx = await tx.get(depRef);
      if (!depTx.exists) return;
      const depData = depTx.data() || {};
      if (depData.statut === 'validé' || depData.statut === 'valide') return; // déjà traité

      const userTx = await tx.get(userRef);
      const u = userTx.exists ? userTx.data() || {} : {};
      const credit = montantAttendu;

      tx.update(depRef, {
        statut: 'validé',
        statutPaiement: 'confirme',
        validatedAt: now,
        validatedBy: 'system:paiement_en_ligne',
        providerStatus: 'ACCEPTED',
        providerMethod: String(data.payment_method || ''),
        providerCheckedAt: now
      });

      if (userTx.exists) {
        tx.update(userRef, {
          balance: (u.balance || 0) + credit,
          realBalance: (u.realBalance || 0) + credit,
          totalDeposits: (u.totalDeposits || 0) + credit,
          lastDeposit: now,
          hasDeposited: true,
          isUnlocked: true
        });
      }
    });

    // Notification utilisateur + Telegram (hors transaction, best effort)
    try {
      await db.collection('notifications').add({
        type: 'deposit_validated',
        title: `💰 Recharge de ${montantAttendu.toLocaleString('fr-FR')} FCFA confirmée`,
        body: 'Votre paiement a été confirmé. Votre compte a été crédité automatiquement.',
        userId: depot.userId,
        userName: depot.userName || '',
        amount: montantAttendu,
        depositId: depRef.id,
        read: false,
        createdAt: now,
        target: 'user'
      });
    } catch (e) {
      console.error('[api/payments/webhook] notification Firestore:', e && e.message);
    }

    try {
      const botToken = process.env.TELEGRAM_BOT_TOKEN;
      const chatId = process.env.TELEGRAM_CHAT_ID;
      if (botToken && chatId) {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: `<b>💰 PAIEMENT AUTO CONFIRMÉ</b>\n👤 ${depot.userName || depot.userId}\n💵 ${montantAttendu.toLocaleString('fr-FR')} FCFA\n🏦 ${data.payment_method || 'n/a'}\n🆔 ${transactionId}`,
            parse_mode: 'HTML',
            disable_web_page_preview: true
          })
        });
      }
    } catch (e) {
      console.error('[api/payments/webhook] Telegram:', e && e.message);
    }

    return res.status(200).send('OK');
  } catch (err) {
    console.error('[api/payments/webhook] Erreur:', err && err.message);
    return res.status(200).send('OK');
  }
};
