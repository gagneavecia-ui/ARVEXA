#!/usr/bin/env python3
"""Durcissement des pages admin ARVEXA :
1. Vérification admin serveur (e-mail vérifié + lecture admins/{uid} via règles)
2. Échappement HTML (XSS) dans les rendus et modals
3. Attributs data-* échappés
"""
import re, pathlib

ROOT = pathlib.Path('/home/z/my-project/ARVEXA')

HELPERS = '''
  // ================================================================
  // SÉCURITÉ — Échappement HTML (anti-XSS)
  // ================================================================
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function escapeAttr(str) {
    return escapeHtml(str);
  }

  // ================================================================
  // SÉCURITÉ — Vérification admin côté serveur
  // Une simple vérification d'e-mail en JS n'est pas suffisante :
  //  1. l'e-mail doit être VÉRIFIÉ dans Firebase Auth ;
  //  2. la lecture de admins/{uid} doit être permise par les règles
  //     Firestore (un non-admin reçoit permission-denied) ;
  //  3. les données sensibles restent protégées par les règles même
  //     si cette page était contournée.
  // ================================================================
'''

def harden_auth(src, admin_email_decl):
    assert admin_email_decl in src, 'déclaration ADMIN_EMAIL introuvable'
    src = src.replace(admin_email_decl,
                      admin_email_decl + HELPERS + '''
  async function verifyAdminAccount(user) {
    if (!user || user.email !== ADMIN_EMAIL || user.emailVerified !== true) return false;
    try {
      await getDoc(doc(db, 'admins', user.uid));
      return true;
    } catch (e) {
      return false;
    }
  }
''')
    return src

# ================================================================
# admin/index.html
# ================================================================
p = ROOT / 'admin/index.html'
src = p.read_text(encoding='utf-8')

old_decl = """  const ADMIN_EMAIL = 'gagneavecia@gmail.com';

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = '../login.html';
      return;
    }

    if (user.email !== ADMIN_EMAIL) {
      alert('⛔ Accès non autorisé. Cette page est réservée à l\\'administrateur.');
      await signOut(auth);
      window.location.href = '../index.html';
      return;
    }
"""
new_decl = """  const ADMIN_EMAIL = 'gagneavecia@gmail.com';

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = '../login.html';
      return;
    }

    const adminOk = await verifyAdminAccount(user);
    if (!adminOk) {
      alert('⛔ Accès non autorisé. Cette page est réservée à l\\'administrateur.');
      await signOut(auth);
      window.location.href = '../index.html';
      return;
    }
"""
src = harden_auth(src, old_decl)

# XSS : échappement des dépôts
old_dep = """      <div class="pending-item" data-id="${dep.id}" data-deposit='${JSON.stringify(dep)}'>
        <div class="user-info">
          <span class="user-name">👤 ${dep.userName || 'Utilisateur'}</span>
          <span class="user-id"><i class="fas fa-id-card"></i> ${dep.userId || 'ID inconnu'}</span>
"""
new_dep = """      <div class="pending-item" data-id="${escapeAttr(dep.id)}" data-deposit='${escapeAttr(JSON.stringify(dep))}'>
        <div class="user-info">
          <span class="user-name">👤 ${escapeHtml(dep.userName || 'Utilisateur')}</span>
          <span class="user-id"><i class="fas fa-id-card"></i> ${escapeHtml(dep.userId || 'ID inconnu')}</span>
"""
assert old_dep in src
src = src.replace(old_dep, new_dep)

# XSS : activités
src = src.replace("        desc: `${d.userName || 'Utilisateur'}`,",
                  "        desc: escapeHtml(d.userName || 'Utilisateur'),")
src = src.replace("        desc: `${r.userName || 'Utilisateur'}`,",
                  "        desc: escapeHtml(r.userName || 'Utilisateur'),")
src = src.replace("        desc: `${u.nom || u.prenom || 'Inconnu'}`,",
                  "        desc: escapeHtml(u.nom || u.prenom || 'Inconnu'),")

# Modal dépôt : échapper le contenu affiché
old_modal = "        <span class=\"field-value\">${(deposit.userName || 'Utilisateur')}</span>"
if old_modal in src:
    src = src.replace(old_modal, "        <span class=\"field-value\">${escapeHtml(deposit.userName || 'Utilisateur')}</span>")
src = src.replace("          ${deposit.userId || 'ID inconnu'}", "          ${escapeHtml(deposit.userId || 'ID inconnu')}")

p.write_text(src, encoding='utf-8')
print('admin/index.html: durci (auth + XSS)')

# ================================================================
# admin/users.html
# ================================================================
p = ROOT / 'admin/users.html'
src = p.read_text(encoding='utf-8')

old_decl = """  const ADMIN_EMAIL = 'gagneavecia@gmail.com';

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = '../login.html';
      return;
    }

    if (user.email !== ADMIN_EMAIL) {
      alert('⛔ Accès non autorisé. Cette page est réservée à l\\'administrateur.');
      await signOut(auth);
      window.location.href = '../index.html';
      return;
    }
"""
new_decl = """  const ADMIN_EMAIL = 'gagneavecia@gmail.com';

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = '../login.html';
      return;
    }

    const adminOk = await verifyAdminAccount(user);
    if (!adminOk) {
      alert('⛔ Accès non autorisé. Cette page est réservée à l\\'administrateur.');
      await signOut(auth);
      window.location.href = '../index.html';
      return;
    }
"""
src = harden_auth(src, old_decl)

# XSS : carte utilisateur
old_card = """          <div class="user-card" data-user='${JSON.stringify(user)}'>
            <div class="user-info">
              <div class="user-name">
                <i class="fas fa-user-circle"></i>
                ${user.fullName || user.prenom + ' ' + user.nom || 'Inconnu'}
              </div>
              <div class="user-email">${user.email || 'Email non renseigné'}</div>
              <div class="user-id">🆔 ${user.uid || user.id || 'ID inconnu'}</div>
"""
new_card = """          <div class="user-card" data-user='${escapeAttr(JSON.stringify(user))}'>
            <div class="user-info">
              <div class="user-name">
                <i class="fas fa-user-circle"></i>
                ${escapeHtml(user.fullName || user.prenom + ' ' + user.nom || 'Inconnu')}
              </div>
              <div class="user-email">${escapeHtml(user.email || 'Email non renseigné')}</div>
              <div class="user-id">🆔 ${escapeHtml(user.uid || user.id || 'ID inconnu')}</div>
"""
assert old_card in src
src = src.replace(old_card, new_card)

# XSS : modal utilisateur
src = src.replace("        <span class=\"field-value\">${user.fullName || user.prenom + ' ' + user.nom || 'Inconnu'}</span>",
                  "        <span class=\"field-value\">${escapeHtml(user.fullName || user.prenom + ' ' + user.nom || 'Inconnu')}</span>")
src = src.replace("        <span class=\"field-value\">${user.email || 'Non renseigné'}</span>",
                  "        <span class=\"field-value\">${escapeHtml(user.email || 'Non renseigné')}</span>")
src = src.replace("          ${user.uid || user.id || 'ID inconnu'}",
                  "          ${escapeHtml(user.uid || user.id || 'ID inconnu')}")

p.write_text(src, encoding='utf-8')
print('admin/users.html: durci (auth + XSS)')

# ================================================================
# admin-notifications.html
# ================================================================
p = ROOT / 'admin-notifications.html'
src = p.read_text(encoding='utf-8')

# import de doc/getDoc pour la vérification admins/{uid}
old_imp = 'import { getFirestore } from "firebase/firestore";'
new_imp = 'import { getFirestore, doc, getDoc } from "firebase/firestore";'
assert old_imp in src
src = src.replace(old_imp, new_imp)

old_auth = """let isAdmin = false;

// Vérifier l'admin
onAuthStateChanged(auth, async (user) => {
  if (user && user.email === 'gagneavecia@gmail.com') {
    isAdmin = true;
    console.log('✅ Admin connecté');
    await setupNotifications();
    listenForMessages();
    showToast('🔔 Notifications activées', 'success');
  } else if (user) {
"""
new_auth = """
// ================================================================
// SÉCURITÉ — Vérification admin côté serveur (règles Firestore)
// L'e-mail seul n'est pas suffisant : e-mail VÉRIFIÉ + lecture
// du document admins/{uid} autorisée uniquement pour l'admin.
// ================================================================
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function verifyAdminAccount(user) {
  const ADMIN_EMAIL = 'gagneavecia@gmail.com';
  if (!user || user.email !== ADMIN_EMAIL || user.emailVerified !== true) return false;
  try {
    await getDoc(doc(db, 'admins', user.uid));
    return true;
  } catch (e) {
    return false;
  }
}

let isAdmin = false;

// Vérifier l'admin
onAuthStateChanged(auth, async (user) => {
  if (user && await verifyAdminAccount(user)) {
    isAdmin = true;
    console.log('✅ Admin connecté');
    await setupNotifications();
    listenForMessages();
    showToast('🔔 Notifications activées', 'success');
  } else if (user) {
"""
assert old_auth in src
src = src.replace(old_auth, new_auth)
p.write_text(src, encoding='utf-8')
print('admin-notifications.html: durci (auth)')

print('\\nTerminé.')
