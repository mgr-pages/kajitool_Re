#!/usr/bin/env python3
# 職人アドバイザー  Copyright (c) 2026 mgr-pages. All rights reserved.
# このファイルは著作物です。権利者の許可なく、複製・コピー・改変・編集・転用・再配布すること、
# AI・機械学習の学習やデータセットに使うこと、AI に入力して解析・要約・書き換えに使うことを禁じます(LICENSE)。
# Copyrighted work. No copying, modification, reuse, redistribution, AI/ML training, datasets,
# or input to AI systems without the copyright holder's permission. See LICENSE.
"""対局の記録のスプレッドシート(xlsx で保存したもの)の「記録」シートを JSON に書き出す。
tools/log-rates.js(商材ごとの実戦の大成功率)と tools/crit-fit.js(会心率の推定)が読む。

使い方: python3 tools/log-xlsx.py 記録.xlsx 記録.json
openpyxl が要る(pip install openpyxl)。
"""
import datetime
import json
import sys

import openpyxl


def main():
    if len(sys.argv) < 3:
        print('使い方: python3 tools/log-xlsx.py 記録.xlsx 記録.json')
        sys.exit(2)
    wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)
    rows = wb['記録'].iter_rows(values_only=True)
    head = next(rows)
    out = []
    for r in rows:
        if r[0] is None:
            continue
        d = dict(zip(head, r))
        for k, v in d.items():
            if isinstance(v, datetime.datetime):
                d[k] = v.isoformat()
        out.append(d)
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print(f'{len(out)} 行を書き出した')


if __name__ == '__main__':
    main()
