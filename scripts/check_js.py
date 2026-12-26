#!/usr/bin/env python3
"""Extrait chaque bloc <script type="module"> des pages HTML et vérifie
la syntaxe avec node --check."""
import re, subprocess, pathlib, tempfile, os, sys

ROOT = pathlib.Path('/home/z/my-project/arvexa')
files = sorted(ROOT.glob('*.html')) + sorted((ROOT / 'admin').glob('*.html'))

fails = []
checked = 0
for p in files:
    src = p.read_text(encoding='utf-8')
    for i, m in enumerate(re.finditer(r'<script type="module">(.*?)</script>', src, re.S)):
        code = m.group(1)
        # Neutraliser les imports pour node --check (syntaxe seulement)
        code_check = re.sub(r'^\s*import\s[^;]*;?\s*$', '', code, flags=re.M)
        with tempfile.NamedTemporaryFile('w', suffix='.mjs', delete=False) as f:
            f.write(code_check)
            tmp = f.name
        r = subprocess.run(['node', '--check', tmp], capture_output=True, text=True)
        checked += 1
        if r.returncode != 0:
            fails.append((p.name, i, r.stderr.strip()[:400]))
        os.unlink(tmp)

# Fichiers JS autonomes
for js in ['sw.js', 'notifications.js', 'firebase-config.js', 'firebase-messaging-sw.js', 'config.js', 'api/notify.js', 'api/chat.js', 'api/_admin.js', 'api/admin/verify.js', 'api/payments/initiate.js', 'api/payments/webhook.js', 'api/payments/verify.js']:
    r = subprocess.run(['node', '--check', str(ROOT / js)], capture_output=True, text=True)
    checked += 1
    if r.returncode != 0:
        fails.append((js, 0, r.stderr.strip()[:400]))

print(f'{checked} blocs vérifiés')
if fails:
    for name, idx, err in fails:
        print(f'ÉCHEC {name} [bloc {idx}]:\n{err}\n')
    sys.exit(1)
print('Tous les scripts sont syntaxiquement valides.')
