#!/usr/bin/env python3
"""Correctifs ARVEXA — retrait du secret Telegram, remplacement par /api/notify,
suppression du double-crédit de parrainage, fix notifications.js."""
import re, sys, pathlib

ROOT = pathlib.Path('/home/z/my-project/ARVEXA')

NEW_SEND_TG = '''function sendTelegramMessage(message) {
  // ✅ SÉCURITÉ : le token du bot n'est plus dans le navigateur.
  // La notification passe par la fonction serverless /api/notify (Vercel)
  // qui détient le secret dans une variable d'environnement.
  return fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'ARVEXA', message: message })
  }).then(function(response) {
    return response.json();
  }).then(function(data) {
    if (!data.ok) console.warn('Notification non envoyée:', data.error || 'inconnu');
    return data.ok === true;
  }).catch(function(error) {
    console.error('Erreur notification:', error);
    return false;
  });
}'''

TOKEN_COMMENT = '''// ✅ SÉCURITÉ : TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID ne sont plus
// présents dans le code client. Ils sont stockés dans les variables
// d'environnement Vercel (voir .env.example) et utilisés uniquement
// par la fonction serverless api/notify.js.'''

TG_FUNC_RE = re.compile(r'function sendTelegramMessage\(message\) \{.*?\n\}', re.S)
TOKEN_LINE_RE = re.compile(r'^var TELEGRAM_BOT_TOKEN = "[^"]*";\nvar TELEGRAM_CHAT_ID = "[^"]*";\n', re.M)

files = ['coming-soon.html', 'epargne.html', 'login.html', 'parrainage.html',
         'recharger.html', 'register.html', 'retrait.html']

for name in files:
    p = ROOT / name
    src = p.read_text(encoding='utf-8')
    orig = src

    # 1. Supprimer les lignes de tokens
    src, n_tok = TOKEN_LINE_RE.subn(TOKEN_COMMENT + '\n', src)

    # 2. Remplacer la fonction sendTelegramMessage
    src, n_fn = TG_FUNC_RE.subn(NEW_SEND_TG, src)

    # 3. Vérifier qu'il ne reste aucune référence directe au bot
    leftover = re.findall(r'api\.telegram\.org|TELEGRAM_BOT_TOKEN = "', src)
    status = 'OK' if (n_tok == 1 and n_fn == 1 and not leftover) else f'ATTENTION tok={n_tok} fn={n_fn} leftover={leftover}'
    print(f'{name}: {status}')

    if n_tok == 1 and n_fn == 1 and not leftover:
        p.write_text(src, encoding='utf-8')
    elif src != orig:
        print(f'  -> {name} modifié partiellement, à vérifier manuellement')
        p.write_text(src, encoding='utf-8')

# ── boutique.html : remplacer l'appel direct Telegram dans testTelegram ──
p = ROOT / 'boutique.html'
src = p.read_text(encoding='utf-8')
# la page sera entièrement réécrite plus tard ; on neutralise ici si elle existe encore
src = re.sub(r'var url = [\'"]https://api\.telegram\.org/bot[\'"] \+ TELEGRAM_BOT_TOKEN \+ [\'"]/sendMessage[\'"];',
             "var url = '/api/notify';", src)
p.write_text(src, encoding='utf-8')
print('boutique.html: URL Telegram neutralisée')

# ── recharger.html : suppression du double-crédit de parrainage ──
p = ROOT / 'recharger.html'
src = p.read_text(encoding='utf-8')

# a) retirer l'appel à checkReferralBonus dans notifyDepositValidated
src2, n1 = re.subn(r'\n  await checkReferralBonus\(userId, amount\);',
                   '\n  // ✅ SÉCURITÉ : le bonus de parrainage est crédité UNIQUEMENT par\n'
                   '  // l\'admin lors de la validation du dépôt (transaction Firestore).\n'
                   '  // La voie client (ancien checkReferralBonus) provoquait un double\n'
                   '  // crédit et une écriture inter-utilisateurs interdite par les règles.',
                   src)

# b) retirer la fonction checkReferralBonus complète
CHECK_RE = re.compile(r'async function checkReferralBonus\(userId, amount\) \{.*?\n\}\n', re.S)
src3, n2 = CHECK_RE.subn('', src2)

if n1 == 1 and n2 == 1:
    p.write_text(src3, encoding='utf-8')
    print(f'recharger.html: double-crédit supprimé (appel={n1}, fonction={n2})')
else:
    print(f'recharger.html: ATTENTION appel={n1}, fonction={n2} — vérifier manuellement')

# ── notifications.js : retrait de l'écriture du champ isAdmin par le client ──
p = ROOT / 'notifications.js'
src = p.read_text(encoding='utf-8')
src, n3 = re.subn(r"      isAdmin: true,\n", '', src)
src, n4 = re.subn(r"        isAdmin: true,\n", '', src)
p.write_text(src, encoding='utf-8')
print(f'notifications.js: écritures isAdmin retirées ({n3 + n4})')

print('\nTerminé.')
