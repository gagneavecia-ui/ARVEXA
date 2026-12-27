# ARVEXA — Premium Commercial Opportunities Platform

Application web progressive (PWA) mobile-first : épargne par objectifs, e-books,
formations, forum, chat IA, programme de parrainage, dépôts et retraits validés
par l'équipe.

**Stack** : HTML/CSS/JavaScript vanilla · Firebase (Auth, Firestore, Cloud
Messaging) · PWA (manifest + service worker) · hébergement Vercel.

---

## 🔐 Sécurité — lecture obligatoire

### 1. Secrets

- **Aucun secret dans le dépôt.** Le token du bot Telegram est stocké dans les
  variables d'environnement **Vercel** (`TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_CHAT_ID`) et utilisé uniquement par la fonction serverless
  [`api/notify.js`](api/notify.js). Le navigateur ne connaît jamais le secret.
- La configuration Web Firebase (`firebase-config.js`) est **publique par
  conception** : la clé API Web n'est pas un secret, elle identifie le projet.
  La protection réelle repose sur les **règles Firestore** et sur la liste des
  **domaines autorisés** (Firebase Console → Authentication → Settings →
  Authorized domains : ajouter le domaine de production).

### 2. Règles Firestore ([firestore.rules](firestore.rules))

Le fichier `firestore.rules` est la **réelle barrière de sécurité serveur** :

- un utilisateur ne peut modifier **que ses propres documents** ;
- le champ `balance` (et les champs financiers) ne peut **jamais être augmenté
  par le client** — un client ne peut que *dépenser* (achat) ;
- les crédits (dépôts, bonus de parrainage) sont effectués **uniquement par le
  compte admin**, avec traçabilité (`validatedAt`, `validatedBy`) ;
- l'admin est reconnu **côté serveur** : e-mail fondateur **vérifié** OU
  document `admins/{uid}`. Une vérification d'e-mail en JavaScript seule n'est
  **pas** une sécurité : elle n'est conservée que pour l'ergonomie (affichage
  du menu admin).

**Déploiement des règles** (à faire après toute modification) :

```bash
# Option A — Firebase CLI
firebase deploy --only firestore:rules

# Option B — Console Firebase
# Firestore Database → Règles → coller le contenu de firestore.rules → Publier
```

**Créer le document admin** (une fois, Console → Firestore) :

- Collection : `admins`
- ID du document : l'UID Firebase du compte fondateur
- Contenu : `{ "createdAt": "<date ISO>" }`

### 3. Modèle financier

| Opération | Qui l'exécute | Où est-ce contrôlé |
|---|---|---|
| Demande de dépôt | client (statut `en_attente`) | `depots` : création validée par règles |
| Crédit du dépôt + bonus parrain | **admin** (transaction) | `admin/index.html` + règles `isAdmin()` |
| Demande de retrait | client (statut `en_attente`) | `retraits` : montants bornés par règles |
| Achat formation/e-book | client (débit de **son** solde) | règles : le solde ne peut que diminuer |
| Recharge/débit manuel admin | **admin** | règles `isAdmin()` |

---

## 🚀 Développement

Aucune étape de build : ouvrir `index.html` via un petit serveur statique.

```bash
# Exemple
npx serve .
# ou
python3 -m http.server 8080
```

Copier `.env.example` vers `.env.local` pour le développement de la fonction
`api/notify.js` (via `vercel dev`).

## 📦 Déploiement (Vercel)

1. Le dépôt est connecté à Vercel — chaque push sur `main` déclenche le
   déploiement.
2. Variables d'environnement à définir dans Vercel (Settings → Environment
   Variables) : `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (Production +
   Preview).
3. Vérifier après déploiement :
   - `https://arvexa-finance.vercel.app/manifest.json` accessible et valide ;
   - `https://arvexa-finance.vercel.app/sw.js` servie sans cache persistant ;
   - installation PWA sur Android (icônes 192/512 + maskable présentes) ;
   - notification test via `/api/notify` (POST JSON `{title, message}`).

## 🗂️ Structure

```
├── index.html            # Accueil (dashboard)
├── login.html / register.html / reset-password.html
├── recharger.html        # Demandes de dépôt
├── retrait.html          # Demandes de retrait
├── parrainage.html       # Programme de parrainage
├── epargne.html          # Épargne par objectifs
├── formations.html / ebooks.html / lire-*.html
├── boutique.html         # Catalogue
├── vendre.html / avis.html / about.html / confiance.html / investir.html
├── forum.html / discussion.html / chat.html / membres.html
├── activite.html / profil.html
├── admin/
│   ├── index.html        # Dashboard admin (validation dépôts)
│   └── users.html        # Gestion des utilisateurs
├── admin-notifications.html
├── api/
│   └── notify.js         # Fonction serverless (secret Telegram)
├── sw.js                 # Service worker (offline + push)
├── firebase-messaging-sw.js
├── manifest.json
├── firestore.rules       # ⚠️ Sécurité serveur — à déployer
├── vercel.json           # En-têtes de sécurité + cache
├── docs/
│   └── AUDIT-SECURITE.md # Rapport d'audit et correctifs
└── icons (icon.png, icon-192.png, icon-maskable.png, …)
```
