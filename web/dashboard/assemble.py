#!/usr/bin/env python3
"""Assemble web/dashboard.html from its parts.

The Python twin of crates/nzbfast-api/src/dashinclude.rs, which documents
the format and the three rules. Held byte-for-byte to the Rust one by
`assembled_page_is_identical_in_every_language` (assets.rs).

    from assemble import assemble     # with web/dashboard on sys.path
    page = assemble()                 # web/ beside this file

    python3 web/dashboard/assemble.py > page.html   # for external tools
"""
import os
import re
import sys

WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OPEN = '<!--#include '
CLOSE = '-->'
PART = re.compile(r'dashboard(/[a-z0-9_-]+)+\.(css|js)')


def _target(line):
    if not line.startswith(OPEN):
        return None
    if not line.endswith(CLOSE):
        raise ValueError('malformed include marker: %r' % line)
    rel = line[len(OPEN):-len(CLOSE)]
    if not PART.fullmatch(rel):
        raise ValueError('include path not allowed: %r' % rel)
    return rel


def assemble(web=WEB):
    with open(os.path.join(web, 'dashboard.html'), encoding='utf-8', newline='') as f:
        shell = f.read()
    out = []
    for line in shell.splitlines(keepends=True):
        rel = _target(line.rstrip('\n').rstrip('\r'))
        if rel is None:
            out.append(line)
            continue
        with open(os.path.join(web, rel), encoding='utf-8', newline='') as f:
            part = f.read()
        if not part.endswith('\n'):
            raise ValueError(rel + ': a part must be non-empty and end in a newline')
        if any(l.startswith(OPEN) for l in part.split('\n')):
            raise ValueError(rel + ': a part may not include another part')
        out.append(part)
    return ''.join(out)


if __name__ == '__main__':
    sys.stdout.write(assemble(sys.argv[1] if len(sys.argv) > 1 else WEB))
