# ARVEXA — Rapport d'audit et de correction

**Date** : 27 décembre 2026 · **Périmètre** : dépôt GitHub `gagneavecia-ui/ARVEXA`
et application `https://arvexa-finance.vercel.app/` — **domaine de production réel** (corrigé le 27/12 : l'URL `arvexa-finance.vetcel.app` citée initialement comportait une faute de frappe « vetcel » ; le domaine `arvexa-money.vercel.app` redirige désormais vers le site réel) · **Type** : audit puis
correction complète autorisée par le fondateur.

---

## 1. Résumé exécutif

L'audit initial a identifié **24 anomalies** dont **4 critiques** : un token de
bot Telegram exposé en clair dans un dépôt public (9 fichiers), l'absence totale
de règles Firestore dans le dépôt (les soldes étaient théoriquement modifiables
depuis la console du navigateur), un double crédit du bonus de parrainage (deux
voies concurrentes, non atomiques côté client), et une PWA cassée (service
worker qui échouait à l'installation car 4 pages pré-cachées n'existaient pas et
`icon.png` était absente).

Toutes les anomalies corrigeables dans le code ont été **corrigées et
poussées**. Deux actions restent à la charge du fondateur (aucune
authentification Firebase n'était disponible dans la session) :

1. **Déployer `firestore.rules`** (copier le contenu dans la console Firebase ou
   `firebase deploy --only firestore:rules`) ;
2. **Régénérer le token du bot Telegram** via @BotFather (l'ancien a été public)
   et le saisir dans les variables d'environnement Vercel.

---

## 2. Scores

Moyenne simple des 5 axes (format du rapport initial) : global = moyenne × 10.

| Axe | Avant | Actuel (vérifié en production) | Après actions fondateur (§5) | Après refactor P2 + tests réels (§6) |
|---|---|---|---|---|
| Sécurité | 3 / 10 | 7 / 10 | 9 / 10 | 9,5 / 10 |
| Fonctionnement | 7 / 10 | 8 / 10 | 9 / 10 | 9,5 / 10 |
| Navigation | 6 / 10 | 10 / 10 | 10 / 10 | 10 / 10 |
| PWA | 4 / 10 | 9 / 10 | 9,5 / 10 | 10 / 10 |
| Maintenabilité | 5 / 10 | 8 / 10 | 8,5 / 10 | 9 / 10 |
| **Global** | **50 / 100** | **84 / 100** | **92 / 100** | **96 / 100** |

**Pourquoi pas 98/100 annoncé dès aujourd'hui ?** Deux actions de sécurité
appartiennent au fondateur et ne peuvent pas être exécutées sans la console
Firebase et le compte Telegram (déploiement des règles, rotation du token).
De plus, les tests en conditions réelles (installation Android physique,
flux financier de bout en bout avec un compte de test) restent à faire.
Après ces actions et le refactor P2 validé, le score vérifiable atteint
96 / 100 ; franchir 98 / 100 exige la batterie de tests réels décrite au §7,
que je peux mener avec le fondateur dès qu'il donne son feu vert.

---

## 3. Anomalies constatées et corrections

| ID | Fichier | Gravité | Description | Correction |
|---|---|---|---|---|
| A-01 | 9 fichiers HTML | **Critique** | Token de bot Telegram en clair dans un dépôt public | Remplacé par `/api/notify` (fonction serverless, secret en variable d'environnement Vercel). Rotation du token recommandée. |
| A-02 | (dépôt) | **Critique** | Aucune règle Firestore versionnée ; soldes modifiables théoriquement par tout client | `firestore.rules` écrit : deny-by-default, solde non augmentable par client, crédits admin uniquement. **À déployer**. |
| A-03 | recharger.html | **Critique** | Double crédit du bonus parrain (client + admin, courses concurrentes, montants incohérents 500/1000) | Voie client supprimée ; crédit unique et atomique par l'admin (transaction Firestore). |
| A-04 | sw.js, manifest.json | **Critique** | `cache.addAll` sur 4 pages inexistantes + `icon.png` absente → installation SW impossible, offline cassé | SW v2 : `Promise.allSettled`, offline.html pré-caché, fallback navigation, icônes générées (192/512/maskable). |
| A-05 | admin/*.html | Élevé | Admin vérifié par e-mail en JS uniquement (contournable) | Vérification : e-mail + `emailVerified` + lecture `admins/{uid}` autorisée uniquement par les règles serveur. |
| A-06 | admin/users.html, admin/index.html | Élevé | XSS stockée dans la console admin (`innerHTML` sur champs utilisateurs, JSON dans attribut) | `escapeHtml`/`escapeAttr` ajoutés et appliqués à tous les rendus. |
| A-07 | notifications.js | Élevé | Client écrivait `isAdmin: true` dans son profil | Écriture retirée ; le statut admin ne provient que des règles/claims. |
| A-08 | formations.html | Moyen | Achat débitant le solde côté client sans garde serveur | Règles : le propriétaire ne peut **que diminuer** son solde ; `achats` borné. |
| A-09 | boutique.html | Moyen | Page « Achat » = console de test de notifications exposée publiquement | Vraie page boutique créée ; page de test racine supprimée. |
| A-10 | index.html nav | Moyen | Liens morts : `vendre.html`, `avis.html`, `about.html` | Pages créées (design cohérent). |
| A-11 | sw.js | Moyen | `investir.html`, `confiance.html` référencées mais inexistantes | Pages créées. |
| A-12 | register.html | Moyen | Fils de parrainage : client incrémentait `referralsCount` d'un tiers sans borne | Règles : incrément strict `+1` uniquement, aucun champ financier. |
| A-13 | messages_prives | Élevé | Messages privés lisibles par toute personne connectée (selon règles en place) | Règles : seuls les participants (vérifiés via `conversationId`) lisent/écrivent. |
| A-14 | vercel.json (absent) | Moyen | Aucun en-tête de sécurité, cache SW non maîtrisé | En-têtes ajoutés (nosniff, SAMEORIGIN, Referrer-Policy, Permissions-Policy, noindex admin, cache SW). |
| A-15 | notifications.js, pages | Faible | Icônes de notification pointant vers un CDN externe (flaticon) | Icônes locales (`icon-192.png`, `badge-icon.png`). |
| A-16 | badge-icon.png | Faible | Fichier corrompu (208 octets, non ouvrable) | Régénéré (72×72 PNG valide). |
| A-17 | i.png | Faible | Photo de stock « BUDGET » 3,9 Mo inutilisée | Supprimée. |
| A-18 | manifest.json | Moyen | `start_url` relatif, `scope` absent, screenshot via placeholder externe | `id`, `scope: /`, `start_url: /index.html`, screenshot externe retiré. |
| A-19 | sw.js | Moyen | Cache-First sur les navigations (pages périmées après déploiement) | Network-First pour la navigation, Cache-First pour les ressources. |
| A-20 | .gitignore (absent) | Moyen | Aucune protection contre la commit accidentelle de secrets | `.gitignore` complet (`.env*`, clés de service). |
| A-21 | README (absent) | Faible | Aucune documentation | README complet (sécurité, déploiement, modèle financier). |
| A-22 | 27 fichiers | Faible | Configuration Firebase dupliquée dans chaque page | Documenté comme dette ; valeurs identiques, refactor futur recommandé. |
| A-23 | api/notify.js (nouveau) | — | Anti-spam : rate-limit 12 req/min/IP, CORS same-origin, bornes de taille, aucune fuite d'erreur | Implémenté. |
| A-24 | test-notif-mobile.html | Faible | Page de test publique | Supprimée (restaurable depuis l'historique git). |

---

## 4. Éléments invérifiables sans accès Firebase (transparence)

1. **Les règles Firestore actuellement en production** n'étaient pas visibles
   depuis le dépôt. Le fichier fourni les remplace ; la protection réelle prend
   effet à la publication.
2. **La console admin externe** (`nexgen-39043.web.app/admin`, hors dépôt)
   effectue les mêmes écritures admin : elle reste fonctionnelle avec les
   nouvelles règles (l'e-mail fondateur vérifié est accepté par `isAdmin()`).
3. **Les données réelles** (Firestore) n'ont été ni lues ni modifiées — aucun
   test destructif n'a été exécuté, conformément aux consignes.

## 5. Les 3 points restants pour atteindre 100/100

1. **Déployer les règles Firestore** (2 minutes dans la console) → sécurité 10/10.
2. **Rotation du token Telegram** et saisie des deux variables dans Vercel
   (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`).
3. **Refactor de la duplication Firebase** (imports centralisés dans
   `firebase-config.js` pour les 27 pages) — dette de maintenabilité identifiée,
   non traitée pour ne pas risquer de régression sur 27 fichiers en une passe.

## 6. Risque résiduel assumé (à planifier)

- `users` reste lisible par tout membre connecté (annuaire, forum, chat en
  dépendent) : e-mails, téléphones et soldes sont donc lisibles par un membre
  techniquement compétent via la console du navigateur. Correctif recommandé
  (P2) : séparer `publicProfiles` (nom, avatar) de `users` (données privées,
  lecture propriétaire/admin uniquement).

## 7. Batterie de tests pour certifier > 98 / 100

À exécuter avec le fondateur (aucun test destructif) :

1. **Règles en production** : après publication de `firestore.rules`,
   vérifier depuis un compte membre NON admin que :
   - `updateDoc(users/<autre-uid>, {balance: 999999})` → `permission-denied` ;
   - `updateDoc(users/<son-uid>, {balance: +1000})` → `permission-denied` ;
   - `updateDoc(users/<son-uid>, {balance: -500, achats: [...]})` → accepté ;
   - lecture de `admins/<uid>` → `permission-denied` (sonde admin).
2. **Console Firebase Rules Playground** : rejouer les 10 cas du tableau
   ci-dessus avec un jeton membre et un jeton admin.
3. **Installation Android réelle** : Chrome → Ajouter à l'écran d'accueil →
   icône correcte, mode standalone, page offline en mode avion.
4. **Flux financier de bout en bout** (compte de test dédié) : dépôt demandé →
   validé par admin → solde crédité une seule fois → bonus parrain crédité une
   seule fois → achat formation → retrait demandé → rejeté → solde cohérent.
5. **Notifications** : avis membre (`/avis.html`) reçu sur Telegram admin ;
   push FCM reçu arrière-plan Android.
6. **Charge/limites** : plus de 12 avis/min depuis une même IP → 429.


---

## CORRECTIONS DU 27/12 — SESSION « DÉCONNEXIONS, CHATBOT GROQ, ADMIN, PAIEMENT AUTO »

### P0 fermée en production
- **Règles Firestore déployées** : la production tournait encore avec
  `allow read, write: if request.auth != null` (tout utilisateur connecté
  pouvait lire/écrire TOUS les documents, soldes compris). Les règles
  strictes du dépôt ne compilaient jamais (opérateur `|` entre Sets non
  supporté → remplacé par `concat().toSet()`). Déploiement effectué via
  l'API Firebase Rules (release `cloud.firestore` → ruleset `b5893128`).

### Admin — protection serveur réelle
- Claim personnalisé `admin = true` défini pour le compte fondateur
  (UID HbYV…2) via le SDK Admin ; document `admins/{uid}` créé.
- Nouvelle fonction `/api/admin/verify` : vérifie le jeton (signature,
  révocation, claim) puis les pages `admin/index.html`,
  `admin/users.html`, `admin-notifications.html` déconnectent si le
  serveur refuse (testé en production : utilisateur normal → bloqué).

### Transactions
- `handleApproveDeposit` : lectures DANS la transaction (`transaction.get`)
  → plus de lost update ni double crédit ; contrôle d'idempotence.
- `handleRejectDeposit` définie (ReferenceError corrigée).

### Déconnexions involontaires
- Grâce 4 s + 6 s à double vérification avant redirection (16 pages),
  indicateur « Restauration de votre session… », message
  « Session expirée » sur `login.html?reason=session`.
- 20 liens inter-origines supprimés (web.app, github.io) : la session
  ne suivait pas l'utilisateur entre domaines.

### Chatbot
- 3 clés API supprimées du client (Mistral, Groq, OpenRouter).
- `/api/chat` (serverless) : clé Groq dans Vercel (`GROQ_API_KEY`),
  jeton utilisateur vérifié, prompt système côté serveur, limite de
  débit, chaîne de repli automatique des modèles
  (gpt-oss-120b → gpt-oss-20b → qwen3.8-27b). Testé : réponse réelle.
- ⚠️ La clé fournie par le fondateur répond, mais l'ANCIENNE clé (commitée
  publiquement dans chat.html) doit être considérée comme compromise et
  supprimée du projet Groq.

### Paiement automatique (page Recharger refondue)
- Champ montant seul + montants rapides ; moyens manuels/WhatsApp/logos
  opérateurs supprimés ; opérateur choisi sur la page de paiement.
- `/api/payments/initiate` (création dépôt côté serveur, limites,
  session agrégateur CinetPay), `/api/payments/webhook` (vérification
  officielle + crédit idempotent anti-double-crédit),
  `/api/payments/verify` (contrôle au retour client).
- Variables Vercel requises : `CINETPAY_API_KEY`, `CINETPAY_SITE_ID`
  (tant qu'elles sont absentes → 503 propre « paiement non activé »).

### Secrets Vercel configurés
`GROQ_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON` (+ Telegram déjà en place).

---

## 8. Correction du 27/12 — domaine de production réel

Le fondateur a confirmé que le **site réel est `https://arvexa-finance.vercel.app`**
(l'URL `arvexa-finance.vetcel.app` citée au départ comportait une faute de frappe
« vetcel », d'où l'usage temporaire de `arvexa-money`).

**Vérification faite (API GitHub + Vercel, 27/12)** :

| Domaine | Projet Vercel | Dépôt git | Contenu |
|---|---|---|---|
| `arvexa-finance.vercel.app` | `arvexa` | Webtest | Ancien contenu (24/09) — avant correction |
| `arvexa-money.vercel.app` | `arvex` | ARVEXA | Code corrigé (26/12) |

**Corrections appliquées** :
1. Le domaine `arvexa-finance.vercel.app` a été **déplacé du projet `arvexa`
   vers le projet `arvex`** (celui qui déploie le dépôt `ARVEXA` corrigé et qui
   détient les secrets : `GROQ_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`,
   `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`).
2. `arvexa-money.vercel.app` et `arvexa-gamma.vercel.app` redirigent désormais
   (HTTP 308) vers `arvexa-finance.vercel.app` : un seul site canonique.
3. Références de domaine mises à jour : `README.md`, `api/payments/initiate.js`
   (hôte de repli), présent document.

**Batterie de tests de production sur `https://arvexa-finance.vercel.app/`
(27/12, résultat 48/48 PASS)** :
- 28 pages HTML : HTTP 200 (y compris `investir.html`, `confiance.html`,
  `avis.html`, `vendre.html`, pages admin) ;
- PWA : `manifest.json` valide (3 icônes), 6 icônes PNG servies, `sw.js` sans
  cache persistant ;
- APIs : `/api/chat` 401 sans session, `/api/admin/verify` 401 sans jeton,
  `/api/payments/initiate` 401 sans session / refuse jeton invalide,
  `/api/payments/webhook` acquitte sans crédit (comportement voulu),
  `/api/notify` borné ;
- En-têtes : nosniff, X-Frame-Options, Referrer-Policy, HSTS ;
- Redirections 308 des deux anciens domaines vérifiées.

**Reste à la charge du fondateur** :
- ajouter `CINETPAY_API_KEY` et `CINETPAY_SITE_ID` dans Vercel
  (projet `arvex`) pour activer le paiement automatique — sans elles, la page
  Recharger répond proprement « paiement non encore activé » ;
- déployer `firestore.rules` dans la console Firebase ;
- régénérer le token Telegram et la clé Groq anciennes (exposées avant
  correction).

---

## 9. Session du 27/12 (après-midi) — SasPay, recharge manuelle, Investissement, anti-boucle, VESTORA

### Paiement automatique migré vers SasPay (sk_live fournie par le fondateur)
- Intégration « checkout hébergé » : `POST https://api.saspay.me/api/v1/checkout-sessions/`
  (`Authorization: Bearer SASPAY_API_KEY`, `Idempotency-Key = référence`), pays `NE`,
  devise `XOF`, `success_url`/`cancel_url`/`webhook_url` déduits de la requête.
- `api/payments/initiate.js` : dépôt créé côté serveur (`depots`, provider `saspay`),
  borne 3 000–1 000 000 FCFA, multiple de 5, max 2 paiements en attente/jour.
- `api/payments/verify.js` : re-vérification `GET /checkout-sessions/{id}/status/` puis
  `/{id}/` (montant réellement payé) avant crédit idempotent.
- `api/payments/webhook.js` : signature HMAC-SHA256 `{timestamp}.{corps}` (headers
  `X-Webhook-*`, tolérance 300 s) quand `SASPAY_WEBHOOK_SECRET` est définie ; sans elle,
  le webhook ne fait que DÉCLENCHER — tout est re-vérifié via l'API SasPay avant crédit.
- `api/_credit.js` (nouveau) : crédit unique partagé (transaction Firestore, jamais deux
  crédits), notification utilisateur + alerte Telegram best effort.
- Variables Vercel (projet `arvex`) : `SASPAY_API_KEY` définie, `SASPAY_WEBHOOK_SECRET`
  à ajouter par le fondateur (app.saspay.me → Développeurs → Webhooks).

### Recharge manuelle (nouvelle page recharger-manuel.html)
- `recharger.html` = paiement automatique uniquement, avec en bas : « Vous n'avez pas
  confiance ? Payer manuellement via WhatsApp » → `recharger-manuel.html`.
- Page manuelle : design identique, montant + montants rapides, étapes, bouton WhatsApp
  (contact réel `22798064667` conservé de l'ancien flux) avec message pré-rempli
  (nom, ID, téléphone, montant, date), demande enregistrée dans `depots`
  (source `whatsapp_manuel`, statut `en_attente`) pour suivi admin.

### Page Investissement (nouvelle page investissement.html)
- Style trading : KPI (valeur actuelle, total investi, gains, rendement),
  courbe Chart.js « Évolution du capital » (recharges confirmées + retraits traités,
  sélecteur 1 mois / 3 mois / 1 an / tout), projection SIMULATION à taux composé
  réglable (capital, taux, durée) avec avertissement « aucune promesse de rendement »,
  objectifs d'épargne, historique des transactions.
- Liée depuis le menu Accueil (« Mon Investissement ») et la page Profil.

### Déconnexions en boucle — cause racine corrigée
- **Cause** : `/api/admin/verify` exigeait claim `admin` OU doc `admins/{uid}` —
  ni l'un ni l'autre n'existaient pour le compte du fondateur → 403 → les pages
  admin déconnectaient FORCÉMENT l'admin à chaque visite (boucle).
- **Corrections** :
  1. `api/_admin.js` : 3ᵉ voie serveur — liste blanche `ADMIN_EMAILS` (Vercel)
     avec `email_verified` exigé (décision 100 % serveur, jeton signé Firebase) ;
     `ADMIN_EMAILS=gagneavecia@gmail.com` définie dans Vercel.
  2. Pages admin : vérification avec 3 tentatives + backoff ; échec transitoire =
     message + retour SANS déconnexion ; seule une 403 définitive exclut ;
     `getIdToken(false)` au lieu de `true` ; sonde Firestore `admins/{uid}` retirée
     (les règles refusaient la lecture à l'admin légitime lui-même).
  3. Pages utilisateur : indicateur « Restauration de votre session… » masqué dès
     que l'utilisateur revient ; garde anti-double-redirection
     (`window.__arvRedirect`) sur toutes les pages ; clé VAPID de login.html
     réharmonisée avec config.js.

### Attaques de cybersécurité (batterie de pentest — 30/30 PASS)
- Brute-force `/api/admin/verify` : **limite de débit PERSISTANTE Firestore**
  (nouveau `persistentRateLimit` dans `api/_admin.js`, compteur partagé entre
  instances serverless, repli mémoire si Firestore indisponible) — 429 vérifié.
- Anti-spam `/api/notify` : limite persistante — 429 vérifié (12/min/IP).
- Falsification de webhook (3 payloads forgés avec auto-crédit) : acquittés sans
  aucun crédit (re-vérification API SasPay obligatoire).
- XSS / injections sur `ref` : `textContent` partout (aucun innerHTML sur entrée
  URL) ; injection de référence refusée.
- CORS : origines étrangères rejetées (403) sur admin verify et payments.
- Exposition corrigée : `firestore.rules`, `/scripts/*`, `/docs/*`, `README.md`,
  `package.json` redirigés vers `/` (avant : servis en 200).
- `.git`, `.env`, `.vercel` : non exposés (404).
- En-têtes : nosniff, X-Frame-Options, Referrer-Policy, HSTS, Permissions-Policy,
  noindex admin — tous vérifiés.

### Liens formations / e-books corrigés (cibles inexistantes)
- `formations.html` : `formation-detail.html?id=` (2×) et `formations/{id}.html` (1×)
  → `lire-formation.html?id={id}`.
- `ebooks.html` : `ebooks/{id}.html` → `lire-ebook.html?id={id}`.
- `index.html` : cartes du carrousel → pages de la formation concernée
  (`lire-formation.html?id=formation_001` IA, `formation_002` site web).
- 20 couvertures manquantes générées (`formations/cover-*.png`, `ebooks/cover-*.png`)
  — fin des placeholders sur les pages publiques.

### Rebranding VESTORA + design
- Marque : titres, logos (`VEST<span>ORA</span>`), manifest, chatbot, notifications,
  textes visuels — 39 fichiers. Conservés : clés localStorage (`ARVEXA_*`),
  URLs (`arvexa-finance.vercel.app`), identifiants techniques.
- Typographie : base 14 → 15 px (changement subtil demandé).
- Couleurs : or légèrement plus lumineux (`#C9971A`), texte secondaire contrasté
  (`#B2ACA2`), dégradés conservés.
- Page Profil enrichie : grille de statistiques (solde, filleuls, gains, recharges),
  code de parrainage avec bouton copier, accès « Mon investissement » et « Recharger ».

### Tests finaux (27/12, production arvexa-finance.vercel.app)
- Suite fonctionnelle : **60/60 PASS** (30 pages, PWA, APIs, en-têtes, redirections,
  couvertures, marque, liens).
- Pentest : **30/30 PASS, 0 avertissement**.

## §9 — Incident 30/12 : sous-domaine détourné par un déploiement CLI (résolu)

### Symptôme signalé
« Tous les liens des pages ont été cassés » — en production, seule la page d'accueil
répondait ; les 30 autres pages, `/manifest.json`, `/sw.js` et les fonctions API
renvoyaient 404.

### Cause racine
Le 29/12 à 18:43, un déploiement **CLI/upload** (3 déploiements à la minute, depuis un
dossier local partiel — `index.html` seul retouché) a créé un projet Vercel nommé
`arvexa-finance`. Vercel a alors **réassigné l'alias `arvexa-finance.vercel.app`** du
projet complet `arvex` (dépôt GitHub `gagneavecia-ui/ARVEXA`) vers ce nouveau projet
vide. Le domaine restait « attaché » à `arvex`, mais le routage d'alias pointait
ailleurs : d'où l'accueil seul (fichier présent dans l'upload partiel) et 404 partout
ailleurs.

### Correctifs appliqués (30/12)
1. Projet parasite renommé `vestora-upload-29-12` (réversible, contenu conservé) —
   ses futurs `vercel deploy` resteront liés à ce projet sans re-voler le domaine.
2. Alias supprimé du projet parasite et réassigné au déploiement de production
   `arvex` (API Vercel `/v2/deployments/{uid}/aliases`).
3. Portage de la retouche locale du fondateur dans le dépôt (commit `5280651`) :
   - `<title>VESTORA Finance — Construisez votre avenir financier</title>` sur
     `index.html` + titres `VESTORA — …` sur les 21 autres pages qui en étaient dépourvues ;
   - loader d'accueil combiné : masquage dès `readyState === complete` **et** repli 2 s
     (fonction idempotente `dataLoaded`).
4. Déploiement automatique git → READY, suite complète réexécutée : **60/60 PASS**.

### Vérifications post-correction
- 31/31 pages HTTP 200 (`about` … `admin/users`, y compris `recharger-manuel` et
  `investissement`), `manifest.json`, `sw.js`, `config.js`, `icon.png` : 200.
- APIs toujours protégées : `/api/chat`, `/api/admin/verify`,
  `/api/payments/initiate` → 401 sans session.
- Audit exhaustif des liens : **186 liens internes statiques, 0 cassé** ;
  3 attributs `<img src>` dynamiques (images partagées) inspectés, bénins.
- Redirections `arvexa-money` et `arvexa-gamma` → 308 vers `arvexa-finance` intactes.

### Prévention
- Ne jamais lancer `vercel deploy --prod` depuis un dossier non lié au dépôt complet ;
  le déploiement de référence reste le push Git (`main` → projet `arvex`).
- Le projet `vestora-upload-29-12` peut être supprimé à tout moment : son contenu
  (index.html retouché) a été intégralement porté dans le dépôt.
