// ================================================================
// ARVEXA — Module partagé : crédit idempotent d'un dépôt validé
// ================================================================
// Utilisé par /api/payments/verify et /api/payments/webhook.
// Garanties :
//   1. UN SEUL crédit par dépôt (lecture du statut DANS la transaction) ;
//   2. montant repris du document serveur (jamais du webhook/client) ;
//   3. notification utilisateur + alerte Telegram (best effort).
// ================================================================

async function creditValidatedDeposit(db, depRef, depot, opts = {}) {
  const now = new Date().toISOString();
  const montant = Math.round(Number(depot.montant) || 0);
  const providerStatus = opts.providerStatus || 'SUCCESS';
  const providerMethod = String(opts.providerMethod || '');
  const validatedBy = opts.validatedBy || 'system:paiement_en_ligne';

  const userRef = db.doc(`users/${depot.userId}`);
  const credited = await db.runTransaction(async (tx) => {
    const depTx = await tx.get(depRef);
    if (!depTx.exists) return false;
    const depData = depTx.data() || {};
    // Idempotence : déjà validé → aucun second crédit
    if (depData.statut === 'validé' || depData.statut === 'valide') return false;

    tx.update(depRef, {
      statut: 'validé',
      statutPaiement: 'confirme',
      validatedAt: now,
      validatedBy,
      providerStatus,
      providerMethod,
      providerCheckedAt: now
    });

    const userTx = await tx.get(userRef);
    if (userTx.exists) {
      const u = userTx.data() || {};
      tx.update(userRef, {
        balance: (u.balance || 0) + montant,
        realBalance: (u.realBalance || 0) + montant,
        totalDeposits: (u.totalDeposits || 0) + montant,
        lastDeposit: now,
        hasDeposited: true,
        isUnlocked: true
      });
    }
    return true;
  });

  if (!credited) return { credited: false, reason: 'deja_traite' };

  // Notification utilisateur (best effort)
  try {
    await db.collection('notifications').add({
      type: 'deposit_validated',
      title: `Recharge de ${montant.toLocaleString('fr-FR')} FCFA confirmée`,
      body: 'Votre paiement a été confirmé. Votre compte a été crédité automatiquement.',
      userId: depot.userId,
      userName: depot.userName || '',
      amount: montant,
      depositId: depRef.id,
      read: false,
      createdAt: now,
      target: 'user'
    });
  } catch (e) {
    console.error('[credit] notification Firestore:', e && e.message);
  }

  // Alerte Telegram (best effort)
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (botToken && chatId) {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: `<b>PAIEMENT AUTO CONFIRME</b>\n👤 ${depot.userName || depot.userId}\n💵 ${montant.toLocaleString('fr-FR')} FCFA\n🏦 ${providerMethod || 'n/a'}\n🆔 ${depot.providerTransactionId || depRef.id}`,
          parse_mode: 'HTML',
          disable_web_page_preview: true
        })
      });
    }
  } catch (e) {
    console.error('[credit] Telegram:', e && e.message);
  }

  return { credited: true, montant };
}

module.exports = { creditValidatedDeposit };
