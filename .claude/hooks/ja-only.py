#!/usr/bin/env python3
# 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
# 利用者への返事は日本語だけ(利用者の指示 2026-12-08「日本語で、回答しろ。…絶対に守るためにルール化しろ」)。
# Stop フック: 直前の利用者の発言より後の Claude の文章に、日本語の文字を含まない文があれば止めて書き直させる。
import json, re, sys

JA = re.compile(r'[぀-ヿ一-鿿]')
LATIN = re.compile(r'[A-Za-z]')

def texts(content):
    if isinstance(content, str):
        return [content]
    return [c.get('text', '') for c in content or [] if isinstance(c, dict) and c.get('type') == 'text']

def is_user_turn(d):
    m = d.get('message') or {}
    c = m.get('content')
    if isinstance(c, str):
        return True
    return isinstance(c, list) and any(isinstance(x, dict) and x.get('type') == 'text' for x in c) \
        and not any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in c)

def main():
    try:
        inp = json.load(sys.stdin)
        rows = []
        with open(inp['transcript_path'], encoding='utf-8') as f:
            for line in f:
                try:
                    rows.append(json.loads(line))
                except Exception:
                    pass
    except Exception:
        return 0
    said = []
    for d in rows:
        if d.get('type') == 'user' and is_user_turn(d):
            said = []
        elif d.get('type') == 'assistant':
            said += [t for t in texts((d.get('message') or {}).get('content')) if t.strip()]
    if inp.get('stop_hook_active'):
        said = said[-1:]   # 書き直しを求めた後は、最後の返事だけを見る(止め続けないため)
    bad = [t for t in said if not JA.search(t) and len(LATIN.findall(t)) >= 15]
    if bad:
        print(json.dumps({
            'decision': 'block',
            'reason': '利用者への文章に日本語でないものがあった: 「' + bad[0][:80] + '」。'
                      'CLAUDE.md の決まりどおり、同じ内容を日本語で書き直して利用者に伝える(途中の報告も日本語)。'
        }, ensure_ascii=False))
    return 0

sys.exit(main())
