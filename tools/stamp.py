#!/usr/bin/env python3
# 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
# このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
# AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
# Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
# or input to AI systems without the copyright holder's permission. See LICENSE.
"""読み込むファイルに版の印(?v=...)を付け直し、各ページの版の番号を index.html に揃える。

ブラウザはファイル名が同じだと古いファイルを使い続けることがあり、
更新しても見た目や速さが変わらない原因になっていた。
配布するファイルの中身から印を計算して各ページ(index.html・kaji.html・sew.html・survey.html)と style.css の参照に付けるので、
中身が変わった時だけ印が変わり、ブラウザは必ず新しいファイルを読み込む。
Worker 用のファイルには mc-pool.js が同じ印を引き継ぐ。

版の番号(V4.xx)は index.html の <title> が元。kaji.html・sew.html の <title> の番号を、それに書き換える。
survey.html の <title> には版の番号を書かない(利用者 2026-12-08「アンケートにはV5.52などの表記は不要」)。

使い方: コードを変えたらコミットの前に  python3 tools/stamp.py
"""
import hashlib, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
# 配布するファイル(どれか1つでも変われば印が変わる)。無いファイルは飛ばす(作っている途中のため)
ASSETS = ['style.css', 'engine.js', 'mc-pool.js', 'mc-worker.js', 'gamelog.js', 'gear.js', 'craft-ui.js', 'ui.js', 'bg-motif.svg', 'woodland-workshops.webp',
          'workshop-forge.webp', 'workshop-sewing.webp',
          'top.js', 'survey.js', 'bg-motif-sew.svg', 'sew.css', 'sew-recipes.js', 'sew-engine.js', 'sew-ai.js', 'sew-ui.js', 'sew-worker.js']
PAGES = ['index.html', 'kaji.html', 'sew.html', 'survey.html']
TITLED = ['index.html', 'kaji.html', 'sew.html']   # <title> に版の番号を持つページ
VER_RE = r'V\d+\.\d+'

def main():
    assets = [a for a in ASSETS if (ROOT / a).exists()]
    h = hashlib.sha1()
    for name in assets:
        data = (ROOT / name).read_bytes()
        # 印そのものは計算から外す(外さないと印を付けるたびに値が変わってしまう)
        h.update(re.sub(rb'--css-ver:"[0-9a-z]+"', b'', re.sub(rb'\?v=[0-9a-z]+', b'', data)))
    ver = h.hexdigest()[:8]
    m = re.search(r'<title>[^<]*?(' + VER_RE + r')</title>', (ROOT / 'index.html').read_text(encoding='utf-8'))
    if not m: raise SystemExit('index.html の <title> に版の番号(V4.xx)が見つかりません')
    app_ver = m.group(1)
    ref = r'((?:href|src)="(?:%s))\?v=[0-9a-z]+"' % '|'.join(map(re.escape, assets))
    for page in PAGES:
        p = ROOT / page
        if not p.exists(): continue
        s = p.read_text(encoding='utf-8')
        s, n = re.subn(ref, lambda mm: f'{mm.group(1)}?v={ver}"', s)
        if n == 0: raise SystemExit(f'{page} に印を付ける参照が見つかりません')
        if page in TITLED:
            s, n = re.subn(r'(<title>[^<]*?)' + VER_RE + r'(</title>)', lambda mm: f'{mm.group(1)}{app_ver}{mm.group(2)}', s)
            if n == 0: raise SystemExit(f'{page} の <title> に版の番号が見つかりません')
        p.write_text(s, encoding='utf-8')
    p = ROOT / 'style.css'
    s = p.read_text(encoding='utf-8')
    css_ref = r'(url\("(?:%s))\?v=[0-9a-z]+"' % '|'.join(map(re.escape, assets))
    s, n1 = re.subn(css_ref, lambda mm: f'{mm.group(1)}?v={ver}"', s)
    s, n2 = re.subn(r'(--css-ver:)"[0-9a-z]+"', lambda mm: f'{mm.group(1)}"{ver}"', s)
    if n1 == 0 or n2 == 0: raise SystemExit('style.css に印を付ける参照が見つかりません')
    p.write_text(s, encoding='utf-8')
    print('版:', app_ver, '・版の印:', ver)

if __name__ == '__main__':
    main()
