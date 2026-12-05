"""Inline the cover photos and brand marks so the prototype is one self-contained file.
Usage: python3 build.py [out.html] [start-hash]   (start-hash opens that screen first, for Superdesign drafts)"""
import base64, json, pathlib, sys

here = pathlib.Path(__file__).parent
src = (here / 'index.html').read_text()
uri = lambda p, t: f'data:{t};base64,' + base64.b64encode(p.read_bytes()).decode()
for p in (here / '../../app/icons/pillars').glob('*.jpg'):
    src = src.replace(f"'../../app/icons/pillars/{p.name}'", f"'{uri(p, 'image/jpeg')}'")
logos = {p.stem: uri(p, 'image/svg+xml') for p in sorted((here / 'logos').glob('*.svg'))}
start = f"if(!location.hash)location.hash={json.dumps('#' + sys.argv[2])};" if len(sys.argv) > 2 else ''
src = src.replace("<script>\n(()=>{'use strict';", f"<script>window.LOGOS={json.dumps(logos)};{start}</script>\n<script>\n(()=>{{'use strict';", 1)
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else here / 'dist.html')
out.write_text(src)
print(out, len(src) // 1024, 'KB')
