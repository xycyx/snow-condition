"""Offline English→Chinese for the NWAC text on GitHub Actions (Argos Translate, open source, no key).
stdin: {"<id>": "<English>"}  stdout: {"<id>": "<Chinese>"}
Snow-science terms, danger levels and place names stay English: each is swapped for a placeholder token before
translation and put back after, since the model would otherwise translate them."""
import json, re, sys
import argostranslate.package as pkg, argostranslate.translate as tr

TERMS = sys.argv[1:] and json.load(open(sys.argv[1])) or []

def ensure_model():
    if any(l.code == 'zh' for l in tr.get_installed_languages()):
        return
    pkg.update_package_index()
    p = next(x for x in pkg.get_available_packages() if x.from_code == 'en' and x.to_code == 'zh')
    pkg.install_from_path(p.download())

def main():
    ensure_model()
    src = json.load(sys.stdin)
    terms = sorted(set(TERMS), key=len, reverse=True)
    rx = re.compile(r'\b(' + '|'.join(re.escape(t) for t in terms) + r')\b', re.I) if terms else None
    out = {}
    for k, text in src.items():
        found = []
        def sub(m):
            found.append(m.group(0))
            return f'X{len(found) - 1}Q'
        t = rx.sub(sub, text) if rx else text
        zh = tr.translate(t, 'en', 'zh')
        def back(m):
            i = int(m.group(1))
            return f' {found[i]} ' if i < len(found) else m.group(0)
        zh = re.sub(r'[Xx]\s*(\d+)\s*[Qq]', back, zh)
        zh = re.sub(r' +([，。；：、）])', r'\1', re.sub(r'([（]) +', r'\1', zh)).strip()
        if all(f'X{i}Q' not in zh for i in range(len(found))):
            out[k] = re.sub(r'  +', ' ', zh)
    json.dump(out, sys.stdout, ensure_ascii=False)

main()
