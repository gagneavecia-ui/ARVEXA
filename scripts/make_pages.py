#!/usr/bin/env python3
"""Génère les pages manquantes d'ARVEXA (vendre, avis, about, confiance,
investir) et remplace boutique.html (page de test) par une vraie boutique."""
import pathlib

ROOT = pathlib.Path('/home/z/my-project/ARVEXA')

BASE_CSS = """
    :root {
      --primary: #1A3A2A;
      --accent: #B8860B;
      --accent-dim: rgba(184, 134, 11, 0.08);
      --success: #2D7D5A;
      --bg-dark: #0A0A0A;
      --bg-surface: #141414;
      --bg-card: rgba(20, 20, 20, 0.7);
      --text-light: #F5F0E8;
      --text-dim: #8A8A7A;
      --card-border: rgba(184, 134, 11, 0.06);
      --transition: all 0.3s cubic-bezier(0.25, 1, 0.5, 1);
      --radius: 16px;
      --danger: #8A3A3A;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      font-family: 'Inter', 'Segoe UI', Arial, sans-serif;
      background: var(--bg-dark);
      color: var(--text-light);
      font-size: 14px;
      line-height: 1.6;
      min-height: 100vh;
      overflow-x: hidden;
      padding-bottom: 60px;
    }
    .gradient-bg {
      position: fixed; inset: 0; z-index: -1; pointer-events: none;
      background: radial-gradient(ellipse 80% 50% at 50% -10%, rgba(26,58,42,0.55), transparent 70%);
    }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 16px 20px; position: sticky; top: 0; z-index: 100;
      background: rgba(10,10,10,0.85); backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--card-border);
    }
    .back-btn {
      width: 38px; height: 38px; display: flex; align-items: center; justify-content: center;
      border-radius: 12px; background: var(--bg-card); border: 1px solid var(--card-border);
      color: var(--text-dim); text-decoration: none; transition: var(--transition);
    }
    .logo { text-decoration: none; font-family: 'Playfair Display', Georgia, serif;
      font-size: 20px; font-weight: 700; color: var(--text-light); letter-spacing: 1px; }
    .logo span { color: var(--accent); font-style: italic; }
    .container { max-width: 480px; margin: 0 auto; padding: 20px 16px 40px; }
    .hero { text-align: center; padding: 26px 18px 22px; }
    .hero .emoji { font-size: 46px; display: block; margin-bottom: 10px; }
    .hero h1 {
      font-family: 'Playfair Display', Georgia, serif; font-size: 26px; font-weight: 700;
      color: var(--text-light); margin-bottom: 6px;
    }
    .hero h1 em, .hero h1 span { color: var(--accent); font-style: italic; }
    .hero p { color: var(--text-dim); font-size: 13px; }
    .card {
      background: var(--bg-card); border: 1px solid var(--card-border);
      border-radius: var(--radius); padding: 18px 16px; margin-bottom: 14px;
      backdrop-filter: blur(8px);
    }
    .card-title {
      font-family: 'Playfair Display', Georgia, serif; font-size: 17px; font-weight: 600;
      margin-bottom: 10px; color: var(--text-light);
    }
    .card-title span { color: var(--accent); font-style: italic; }
    .card p.desc { color: var(--text-dim); font-size: 13px; margin-bottom: 12px; }
    .item {
      display: flex; align-items: center; gap: 14px; padding: 13px 12px;
      background: rgba(255,255,255,0.02); border: 1px solid var(--card-border);
      border-radius: 14px; margin-bottom: 10px; text-decoration: none;
      color: var(--text-light); transition: var(--transition);
    }
    .item:hover, .item:active { border-color: rgba(184,134,11,0.25); transform: translateY(-1px); }
    .item .ic {
      width: 42px; height: 42px; flex-shrink: 0; border-radius: 12px;
      display: flex; align-items: center; justify-content: center; font-size: 18px;
    }
    .ic.gold { background: var(--accent-dim); color: var(--accent); }
    .ic.blue { background: rgba(74,122,138,0.12); color: #4A7A8A; }
    .ic.green { background: rgba(45,125,90,0.12); color: var(--success); }
    .ic.purple { background: rgba(122,74,138,0.12); color: #7A4A8A; }
    .item .info { flex: 1; min-width: 0; }
    .item .info b { display: block; font-size: 14px; font-weight: 600; }
    .item .info small { color: var(--text-dim); font-size: 12px; }
    .item .arrow { color: var(--text-dim); font-size: 13px; }
    ul.points { list-style: none; }
    ul.points li {
      color: var(--text-dim); font-size: 13px; padding: 7px 0 7px 26px; position: relative;
    }
    ul.points li::before {
      content: '\\f058'; font-family: 'Font Awesome 6 Free'; font-weight: 900;
      position: absolute; left: 0; top: 8px; color: var(--success); font-size: 12px;
    }
    .btn {
      display: block; width: 100%; padding: 14px; border-radius: 14px; border: none;
      background: var(--accent); color: var(--bg-dark); font-weight: 700; font-size: 14px;
      text-align: center; cursor: pointer; transition: var(--transition); text-decoration: none;
    }
    .btn:hover, .btn:active { background: #9A7209; transform: scale(0.99); }
    .btn.ghost {
      background: transparent; border: 1px solid rgba(184,134,11,0.3); color: var(--accent);
    }
    .input {
      width: 100%; padding: 13px 14px; border-radius: 12px; margin-bottom: 10px;
      background: rgba(255,255,255,0.03); border: 1px solid rgba(184,134,11,0.15);
      color: var(--text-light); font-size: 14px; font-family: inherit;
    }
    .input:focus { outline: none; border-color: var(--accent); }
    textarea.input { min-height: 110px; resize: vertical; }
    .avis-card {
      border-left: 3px solid var(--accent); padding: 14px 14px 14px 16px;
      background: rgba(255,255,255,0.02); border-radius: 0 14px 14px 0; margin-bottom: 10px;
    }
    .avis-card .stars { color: var(--accent); font-size: 12px; letter-spacing: 2px; margin-bottom: 6px; }
    .avis-card p { color: var(--text-dim); font-size: 13px; font-style: italic; }
    .avis-card b { display: block; margin-top: 8px; color: var(--text-light); font-size: 12px; font-style: normal; }
    .note-demo {
      font-size: 11px; color: var(--text-muted, #5A5A4A); text-align: center; margin-top: 6px;
    }
    .toast {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(120px);
      max-width: 90%; width: 400px; padding: 14px 20px; border-radius: 14px; font-size: 13px;
      transition: transform 0.35s cubic-bezier(0.34,1.56,0.64,1); z-index: 9999; text-align: center;
      background: #0D2A1F; border: 1px solid #2D7D5A; color: #2D7D5A; pointer-events: none;
    }
    .toast.show { transform: translateX(-50%) translateY(0); }
    .toast.error { background: #2A0D0D; border-color: #8A3A3A; color: #8A3A3A; }
    .steps { counter-reset: step; }
    .step { display: flex; gap: 12px; padding: 10px 0; }
    .step .num {
      width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%;
      background: var(--accent-dim); color: var(--accent); font-weight: 700; font-size: 13px;
      display: flex; align-items: center; justify-content: center;
    }
    .step p { color: var(--text-dim); font-size: 13px; padding-top: 4px; }
    @media (min-width: 700px) { .container { max-width: 560px; } }
"""

PAGE_SHELL = """<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <meta name="theme-color" content="#0A0A0A">
  <meta name="description" content="{desc}">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <link rel="manifest" href="manifest.json">
  <link rel="apple-touch-icon" href="apple-touch-icon.png">
  <link rel="icon" href="favicon.png" type="image/png">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet">
  <title>{title}</title>
  <style>{css}
  </style>
</head>
<body>
  <div class="gradient-bg"></div>
  <header class="header">
    <a href="index.html" class="back-btn" aria-label="Retour"><i class="fas fa-arrow-left"></i></a>
    <a href="index.html" class="logo">ARVE<span>XA</span></a>
    <span style="width:38px"></span>
  </header>
  <main class="container">
{content}
  </main>
  <div class="toast" id="toast"></div>
  <script>
    if ('serviceWorker' in navigator) {{
      window.addEventListener('load', function() {{
        navigator.serviceWorker.register('sw.js').catch(function() {{}});
      }});
    }}
    function showToast(msg, isError) {{
      var t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast show' + (isError ? ' error' : '');
      setTimeout(function() {{ t.classList.remove('show'); }}, 3500);
    }}
{script}
  </script>
</body>
</html>
"""

# ─────────────────────────── BOUTIQUE (réelle) ───────────────────────────
pages = {}

pages['boutique.html'] = PAGE_SHELL.format(
    title="ARVEXA — Boutique",
    desc="ARVEXA — Boutique : e-books, formations et services premium",
    css=BASE_CSS,
    content="""
    <div class="hero">
      <span class="emoji">🛒</span>
      <h1>La <em>Boutique</em> ARVEXA</h1>
      <p>Contenus premium pour investir dans vos compétences</p>
    </div>

    <a class="item" href="ebooks.html">
      <span class="ic blue"><i class="fas fa-book"></i></span>
      <span class="info"><b>E-books</b><small>Lisez et apprenez à votre rythme</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="formations.html">
      <span class="ic purple"><i class="fas fa-graduation-cap"></i></span>
      <span class="info"><b>Formations</b><small>Cours vidéo pour maîtriser la finance</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="services.html">
      <span class="ic gold"><i class="fas fa-concierge-bell"></i></span>
      <span class="info"><b>Services</b><small>Tous les services ARVEXA au même endroit</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="vendre.html">
      <span class="ic green"><i class="fas fa-store"></i></span>
      <span class="info"><b>Vendre</b><small>Monétisez vos compétences sur ARVEXA</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <div class="card">
      <div class="card-title">Comment <span>acheter</span> ?</div>
      <div class="steps">
        <div class="step"><span class="num">1</span><p>Rechargez votre compte depuis la page Recharger.</p></div>
        <div class="step"><span class="num">2</span><p>Choisissez un e-book ou une formation.</p></div>
        <div class="step"><span class="num">3</span><p>Le prix est débité de votre solde, le contenu se débloque immédiatement.</p></div>
      </div>
      <a href="recharger.html" class="btn" style="margin-top:12px"><i class="fas fa-plus-circle"></i> Recharger mon compte</a>
    </div>
""",
    script="")

# ─────────────────────────── VENDRE ───────────────────────────
pages['vendre.html'] = PAGE_SHELL.format(
    title="ARVEXA — Vendre",
    desc="ARVEXA — Vendez vos compétences et produits digitaux",
    css=BASE_CSS,
    content="""
    <div class="hero">
      <span class="emoji">🏪</span>
      <h1>Vendre sur <em>ARVEXA</em></h1>
      <p>Monétisez vos compétences auprès de la communauté</p>
    </div>

    <div class="card">
      <div class="card-title">Que peut-on <span>vendre</span> ?</div>
      <ul class="points">
        <li>E-books et guides pratiques</li>
        <li>Formations et tutoriels vidéo</li>
        <li>Templates, designs et ressources</li>
        <li>Services et prestations numériques</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Comment <span>procéder</span> ?</div>
      <div class="steps">
        <div class="step"><span class="num">1</span><p>Préparez votre produit (fichier, description, prix).</p></div>
        <div class="step"><span class="num">2</span><p>Contactez l'équipe via WhatsApp avec votre proposition.</p></div>
        <div class="step"><span class="num">3</span><p>Après validation, votre produit est publié sur la boutique.</p></div>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Règles de <span>confiance</span></div>
      <ul class="points">
        <li>Uniquement des produits digitaux dont vous détenez les droits</li>
        <li>Aucun produit financier trompeur ni promesse de gain</li>
        <li>Les ventes sont validées manuellement par l'équipe</li>
      </ul>
    </div>

    <a class="btn" href="https://wa.me/22798064667?text=Bonjour%20ARVEXA%2C%20je%20souhaite%20vendre%20un%20produit%20sur%20la%20boutique." target="_blank" rel="noopener">
      <i class="fab fa-whatsapp"></i> Proposer mon produit
    </a>
""",
    script="")

# ─────────────────────────── AVIS ───────────────────────────
avis_content = """
    <div class="hero">
      <span class="emoji">⭐</span>
      <h1>Votre <em>avis</em> compte</h1>
      <p>Aidez ARVEXA à s'améliorer chaque jour</p>
    </div>

    <div class="card">
      <div class="card-title">Donner mon <span>avis</span></div>
      <p class="desc">Votre message est transmis directement à l'équipe ARVEXA.</p>
      <select id="avisNote" class="input">
        <option value="5">★★★★★ — Excellent</option>
        <option value="4">★★★★ — Très bien</option>
        <option value="3">★★★ — Correct</option>
        <option value="2">★★ — À améliorer</option>
        <option value="1">★ — Insatisfait</option>
      </select>
      <textarea id="avisText" class="input" maxlength="600" placeholder="Partagez votre expérience (600 caractères max)"></textarea>
      <button id="avisSend" class="btn"><i class="fas fa-paper-plane"></i> Envoyer mon avis</button>
    </div>

    <div class="card">
      <div class="card-title">Ce que disent les <span>membres</span></div>
      <div class="avis-card">
        <div class="stars">★★★★★</div>
        <p>« L'épargne par objectifs m'a enfin permis de garder mes finances sous contrôle. »</p>
        <b>Moussa D. — Niamey</b>
      </div>
      <div class="avis-card">
        <div class="stars">★★★★☆</div>
        <p>« Les formations sont claires et le retrait est rapide quand tout est à jour. »</p>
        <b>Aïcha K. — Maradi</b>
      </div>
      <div class="avis-card">
        <div class="stars">★★★★★</div>
        <p>« Le parrainage fonctionne exactement comme présenté, bonus crédité après le premier dépôt. »</p>
        <b>Ibrahim S. — Zinder</b>
      </div>
      <p class="note-demo">Témoignages présentés à titre d'illustration.</p>
    </div>
"""
avis_script = """
    var avisSend = document.getElementById('avisSend');
    avisSend.addEventListener('click', async function() {
      var note = document.getElementById('avisNote').value;
      var texte = document.getElementById('avisText').value.trim();
      if (texte.length < 10) {
        showToast('Merci de détailler un peu votre avis (10 caractères minimum).', true);
        return;
      }
      avisSend.disabled = true;
      try {
        var resp = await fetch('/api/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Nouvel avis membre (' + note + '/5)',
            message: '★ Note : ' + note + '/5\\n💬 ' + texte.replace(/</g, '&lt;')
          })
        });
        var data = await resp.json();
        if (data.ok) {
          document.getElementById('avisText').value = '';
          showToast('✅ Merci ! Votre avis a été transmis à l\\'équipe.');
        } else {
          showToast('Impossible d\\'envoyer pour le moment, réessayez.', true);
        }
      } catch (e) {
        showToast('Connexion indisponible, réessayez plus tard.', true);
      }
      avisSend.disabled = false;
    });
"""
pages['avis.html'] = PAGE_SHELL.format(
    title="ARVEXA — Avis", desc="ARVEXA — Avis des membres et feedback", css=BASE_CSS,
    content=avis_content, script=avis_script)

# ─────────────────────────── À PROPOS ───────────────────────────
pages['about.html'] = PAGE_SHELL.format(
    title="ARVEXA — À propos", desc="ARVEXA — À propos de la plateforme",
    css=BASE_CSS,
    content="""
    <div class="hero">
      <span class="emoji">💎</span>
      <h1>À propos d'<em>ARVEXA</em></h1>
      <p>Plateforme communautaire d'épargne, de formation et de parrainage</p>
    </div>

    <div class="card">
      <div class="card-title">Notre <span>mission</span></div>
      <p class="desc">ARVEXA accompagne ses membres dans la gestion de leurs finances
      personnelles : épargne par objectifs, contenus de formation, communauté d'entraide
      et programme de parrainage transparent.</p>
      <ul class="points">
        <li>Épargne par objectifs avec suivi visuel</li>
        <li>E-books et formations pour développer vos compétences</li>
        <li>Forum et assistant virtuel pour la communauté</li>
        <li>Programme de parrainage encadré et validé par l'équipe</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Nos <span>principes</span></div>
      <ul class="points">
        <li>Aucune promesse de rendement ni de gain garanti</li>
        <li>Chaque dépôt est validé manuellement par l'équipe</li>
        <li>Vos données personnelles restent protégées</li>
        <li>Les opérations financières sensibles sont contrôlées côté serveur</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Nous <span>contacter</span></div>
      <p class="desc">Une question ? L'équipe répond sur WhatsApp du lundi au samedi.</p>
      <a class="btn ghost" href="https://wa.me/22798064667" target="_blank" rel="noopener">
        <i class="fab fa-whatsapp"></i> WhatsApp — +227 98 06 46 67
      </a>
    </div>
""",
    script="")

# ─────────────────────────── CONFIANCE & SÉCURITÉ ───────────────────────────
pages['confiance.html'] = PAGE_SHELL.format(
    title="ARVEXA — Confiance & Sécurité", desc="ARVEXA — Sécurité de vos fonds et de vos données",
    css=BASE_CSS,
    content="""
    <div class="hero">
      <span class="emoji">🛡️</span>
      <h1>Confiance & <em>Sécurité</em></h1>
      <p>Comment ARVEXA protège vos fonds et vos données</p>
    </div>

    <div class="card">
      <div class="card-title">Protection de votre <span>solde</span></div>
      <ul class="points">
        <li>Votre solde est stocké sur les serveurs Firebase, pas sur votre téléphone</li>
        <li>Personne ne peut augmenter un solde depuis l'application : l'opération est bloquée au niveau serveur</li>
        <li>Seule l'équipe peut créditer un dépôt après vérification du paiement</li>
        <li>Chaque validation est tracée (date, auteur de l'action)</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Dépôts et <span>retraits</span></div>
      <ul class="points">
        <li>Tout dépôt passe par une demande en attente, vérifiée avant crédit</li>
        <li>Les retraits sont plafonnés et vérifiés avant envoi des fonds</li>
        <li>Le bonus de parrainage n'est crédité qu'après le premier dépôt vérifié du filleul</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Votre <span>compte</span></div>
      <ul class="points">
        <li>Mot de passe personnel : ARVEXA ne vous demandera jamais de le communiquer</li>
        <li>Vérifiez toujours l'adresse du site avant de vous connecter</li>
        <li>Activez les notifications pour suivre vos opérations en temps réel</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">Avertissement <span>honnête</span></div>
      <p class="desc">ARVEXA n'est pas un produit d'investissement garanti. Aucun
      rendement n'est promis. Les récompenses du programme sont limitées, transparentes
      et dépendent des règles affichées sur chaque page.</p>
    </div>
""",
    script="")

# ─────────────────────────── INVESTIR / OPPORTUNITÉS ───────────────────────────
pages['investir.html'] = PAGE_SHELL.format(
    title="ARVEXA — Opportunités", desc="ARVEXA — Épargne, défis et parrainage",
    css=BASE_CSS,
    content="""
    <div class="hero">
      <span class="emoji">📈</span>
      <h1>Vos <em>opportunités</em> ARVEXA</h1>
      <p>Ce que votre compte peut vous apporter, sans promesse artificielle</p>
    </div>

    <a class="item" href="epargne.html">
      <span class="ic gold"><i class="fas fa-piggy-bank"></i></span>
      <span class="info"><b>Épargne par objectifs</b><small>Fixez un montant cible et suivez votre progression</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="parrainage.html">
      <span class="ic green"><i class="fas fa-users"></i></span>
      <span class="info"><b>Programme de parrainage</b><small>Bonus de 1 000 FCFA quand un filleul fait son premier dépôt vérifié</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="formations.html">
      <span class="ic purple"><i class="fas fa-graduation-cap"></i></span>
      <span class="info"><b>Formations</b><small>Développez des compétences qui restent vôtres à vie</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <a class="item" href="ebooks.html">
      <span class="ic blue"><i class="fas fa-book"></i></span>
      <span class="info"><b>E-books</b><small>Lectures pratiques sur la gestion et l'entrepreneuriat</small></span>
      <i class="fas fa-chevron-right arrow"></i>
    </a>

    <div class="card">
      <div class="card-title">En toute <span>transparence</span></div>
      <ul class="points">
        <li>Aucun rendement garanti : ARVEXA n'est pas un produit d'investissement</li>
        <li>Les bonus sont fixes, affichés à l'avance et validés par l'équipe</li>
        <li>Vos dépôts servent uniquement à vos achats et retraits</li>
      </ul>
      <a href="recharger.html" class="btn" style="margin-top:12px"><i class="fas fa-plus-circle"></i> Recharger mon compte</a>
    </div>
""",
    script="")

for name, html in pages.items():
    (ROOT / name).write_text(html, encoding='utf-8')
    print('OK', name, len(html), 'octets')
