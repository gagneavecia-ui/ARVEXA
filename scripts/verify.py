#!/usr/bin/env python3
"""Vérifications complètes ARVEXA : liens, manifest, secrets, structure."""
import json, re, pathlib, sys

ROOT = pathlib.Path('/home/z/my-project/ARVEXA')
errors = []
warnings = []

html_files = sorted(ROOT.glob('*.html')) + sorted((ROOT / 'admin').glob('*.html'))

# ── 1. Vérification des liens internes ──
href_re = re.compile(r'(?:href|src)=["\']([^"\']+)["\']')
for p in html_files:
    src = p.read_text(encoding='utf-8')
    for m in href_re.finditer(src):
        url = m.group(1).strip()
        if (url.startswith(('http://', 'https://', 'data:', 'mailto:', 'tel:', '${',
                            '#', 'javascript:')) or url == ''):
            continue
        url_clean = url.split('#')[0].split('?')[0]
        if not url_clean:
            continue
        target = (p.parent / url_clean).resolve()
        if not target.exists():
            errors.append(f'LIEN MORT {p.relative_to(ROOT)} -> {url}')

# ── 2. manifest.json valide + fichiers d'icônes ──
manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
for icon in manifest.get('icons', []):
    f = ROOT / icon['src']
    if not f.exists():
        errors.append(f"MANIFEST icône manquante: {icon['src']}")
    else:
        from PIL import Image
        im = Image.open(f)
        declared = tuple(int(x) for x in icon['sizes'].split('x'))
        if im.size != declared:
            errors.append(f"MANIFEST taille {icon['src']}: déclaré {declared} != réel {im.size}")

# ── 3. sw.js : toutes les ressources pré-cachées existent ──
sw = (ROOT / 'sw.js').read_text(encoding='utf-8')
m = re.search(r'const urlsToCache = \[(.*?)\];', sw, re.S)
if m:
    for item in re.findall(r"'([^']+)'", m.group(1)):
        if item.startswith('http'):
            continue
        if not (ROOT / item).exists():
            errors.append(f'SW.JS pré-cache inexistant: {item}')

# ── 4. Secrets ──
secret_patterns = [
    (r'TELEGRAM_BOT_TOKEN\s*=\s*"', 'token Telegram en dur'),
    (r'\d{8,10}:AA[A-Za-z0-9_-]{20,}', 'token Telegram (format brut)'),
    (r'AIzaSy[A-Za-z0-9_-]{33}', 'clé API Google (vérifier contexte)'),
]
for p in list(ROOT.glob('*.html')) + list(ROOT.glob('*.js')) + list((ROOT / 'admin').glob('*.html')) + list((ROOT / 'api').glob('*.js')):
    src = p.read_text(encoding='utf-8')
    for pat, label in secret_patterns:
        for mm in re.finditer(pat, src):
            rel = str(p.relative_to(ROOT))
            if 'AIzaSy' in pat and ('firebase' in src[max(0, mm.start()-200):mm.start()].lower()
                                    or rel in ('firebase-config.js', 'firebase-messaging-sw.js')
                                    or 'apiKey' in src[max(0, mm.start()-80):mm.start()]):
                warnings.append(f'{rel}: clé API Web Firebase publique par design ({label})')
            elif 'env.example' in rel:
                continue
            else:
                errors.append(f'SECRET {rel}: {label}')

# ── 5. firebase-config cohérent (projectId unique) ──
projects = set(re.findall(r'projectId:\s*"([^"]+)"', '\n'.join(
    p.read_text(encoding='utf-8') for p in list(ROOT.glob('*.html')) + list(ROOT.glob('*.js')) + list((ROOT / 'admin').glob('*.html'))
)))
if projects != {'nexgen-39043'}:
    warnings.append(f'projects Firebase multiples: {projects}')

# ── 6. firestore.rules : équilibre des accolades ──
rules = (ROOT / 'firestore.rules').read_text(encoding='utf-8')
if rules.count('{') != rules.count('}'):
    errors.append(f"FIRESTORE.RULES accolades déséquilibrées: {rules.count('{')} vs {rules.count('}')}")
if 'allow read, write: if false;' not in rules:
    errors.append('FIRESTORE.RULES: règle de refus par défaut absente')

# ── 7. Chaque page HTML a manifest + viewport ──
for p in html_files:
    src = p.read_text(encoding='utf-8')
    rel = p.relative_to(ROOT)
    if 'manifest.json' not in src:
        warnings.append(f'{rel}: pas de lien manifest')
    if 'name="viewport"' not in src:
        errors.append(f'{rel}: pas de meta viewport')
    if 'ARVEXA' not in src:
        warnings.append(f'{rel}: pas de mention ARVEXA')

# ── 8. vapid key restante uniquement dans config/fcm ──
for p in list(ROOT.glob('*.html')):
    src = p.read_text(encoding='utf-8')
    if re.search(r'VAPID_KEY\s*=\s*[\'"]BA8jFHMi', src):
        warnings.append(f'{p.name}: VAPID dupliquée en dur (public par design)')

print('=== ERREURS ===')
print('\n'.join(errors) if errors else '(aucune)')
print('=== AVERTISSEMENTS ===')
print('\n'.join(warnings) if warnings else '(aucun)')
print(f'\n{len(html_files)} pages HTML vérifiées')
sys.exit(1 if errors else 0)
