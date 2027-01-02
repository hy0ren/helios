#!/usr/bin/env python3
"""Assemble Helios and its cacheable, on-demand assets.

    python3 assemble.py [--out path]

shell.html is the document skeleton plus the design-system CSS. Into it go:
  <!--@@SHELL_BODY@@-->  <- shell/body.html
  /*@@SHELL_CSS@@*/      <- shell/*.css (alphabetical)
  <!--@@SHELL_JS@@-->    <- shell/*.js (alphabetical, one <script> each)
  /*@@SECTION_CSS@@*/    <- sections/<unit>.css
  <!--@@SECTION_JS@@-->  <- shared scripts, plus the on-demand route map
Sections: every unit (files starting with "_" are skipped). Missing files are
skipped, so a unit may ship CSS only or JS only.
Default output: dist/helios.html.
"""
import base64
import subprocess
import hashlib
import json
import tempfile
import re
import shutil
import argparse
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
MARKS = ("<!--@@SHELL_BODY@@-->", "/*@@SHELL_CSS@@*/", "<!--@@SHELL_JS@@-->", "/*@@SECTION_CSS@@*/", "<!--@@SECTION_JS@@-->")
SCRIPT_CLOSE = re.compile(r"</script", re.IGNORECASE)
STYLE_CLOSE = re.compile(r"</style", re.IGNORECASE)


# Keep shared data providers, cross-section actions and startup hooks in the shell.
# Each entry maps one or more page roots (or a whole section) to its view scripts.
BUNDLES = {
    "missions": (["command/missions"], ["missions"]),
    "agent-control": (["agents/control"], ["agent-control"]),
    "releases": (["command/about"], ["releases"]),
    "chats": (["chats"], ["chats-workspace-" + name for name in (
        "attachments", "chat", "context", "file-preview", "graph", "invisible",
        "project-diff", "project-files", "project-history", "project-review",
        "project-review-hosted", "project-window-preview", "project-window", "source")]),
    "pillars": (["pillars"], ["pillars", "pillars-plot", "wellness", "workmoney"]),
    "priorities": (["briefing/today"], ["briefing-priorities"]),
    "overnight": (["briefing/overnight"], ["overnight"]),
    "watches": (["briefing/watches"], ["watches"]),
    "alerts": (["briefing/alerts"], ["alerts"]),
    "planning": (["briefing/meetings", "briefing/scenarios"], ["meeting-audio", "meetings", "scenarios"]),
    "weather": (["briefing/weather"], ["weather-map"]),
    "markets": (["briefing/" + page for page in (
        "markets", "heatmap", "real-estate", "domestic", "international", "oil", "materials", "metals", "crypto", "quote")],
        ["markets-boards", "markets-mood", "markets-quote", "markets-real-estate", "markets-search"]),
    "connectors": (["connectors"], ["connectors"]),
    "plugins": (["plugins"], ["plugins"]),
    "map": (["map"], ["map", "map-graph"]),
    "history": (["command/inbox", "command/trash", "command/usage", "command/log", "command/timeline"], ["inbox", "trash", "usage", "log", "history-details", "timeline"]),
}
# npm browser scripts a bundle starts with, in the order they need each other.
VENDOR = {"map": ["d3-dispatch", "d3-quadtree", "d3-timer", "d3-force"]}
WEBP = re.compile(r"data:image/webp;base64,([A-Za-z0-9+/=]+)")


def asset(directory, name, extension, data):
    digest = hashlib.sha256(data).hexdigest()[:20]
    path = directory / f"{name}-{digest}.{extension}"
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as f:
            f.write(data)
        pathlib.Path(f.name).replace(path)
    return "assets/" + path.name


def script(path: pathlib.Path, label: str) -> str:
    # A literal </script inside a string would end the tag early.
    body = SCRIPT_CLOSE.sub(lambda m: "<\\/" + m.group(0)[2:], path.read_text(encoding="utf-8"))
    return f"<script>/* ---- {label} ---- */\n{body}\n</script>"


def style(path: pathlib.Path, label: str) -> str:
    # A literal </style inside a comment or string would end the tag early.
    body = STYLE_CLOSE.sub(lambda m: "<\\/" + m.group(0)[2:], path.read_text(encoding="utf-8"))
    return f"/* ---- {label} ---- */\n{body}"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", default=str(HERE / "dist" / "helios.html"))
    args = ap.parse_args()

    shell = (HERE / "shell.html").read_text(encoding="utf-8")
    for mark in MARKS:
        if shell.count(mark) != 1:
            print(f"shell.html must contain {mark} exactly once", file=sys.stderr)
            return 1

    parts = HERE / "shell"
    body = parts / "body.html"
    shell_css = [style(p, f"shell/{p.name}") for p in sorted(parts.glob("*.css"))]
    shell_js = [script(p, f"shell/{p.name}") for p in sorted(parts.glob("*.js"))]
    terminal = HERE.parent / "desktop" / "terminal"
    node = pathlib.Path("/opt/homebrew/opt/node@24/bin/node")
    build = json.loads(subprocess.check_output([str(node) if node.is_file() else "node", str(HERE.parent / "tools/release/build.mjs")]))
    shell_js.append("<script>Helios.build = " + json.dumps(build).replace("<", r"\u003c") + ";</script>")
    shell_js.append(script(terminal / "pane.js", "desktop/terminal/pane.js"))
    shell_js.append(script(terminal / "find.js", "desktop/terminal/find.js"))
    terminal_html = (terminal / "index.html").read_text(encoding="utf-8")
    terminal_pane = terminal_html.split("<!--@@TERMINAL_PANE_START@@-->", 1)[1].split("<!--@@TERMINAL_PANE_END@@-->", 1)[0]

    sec = HERE / "sections"
    units = sorted({p.stem for p in sec.glob("*") if p.suffix in (".css", ".js") and not p.stem.startswith("_")})
    dest = pathlib.Path(args.out)
    assets = dest.parent / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    groups = {unit: group for group, (_, names) in BUNDLES.items() for unit in names}
    bundles, routes = {}, {}
    css, js, used = [], [], []
    # Leave the insertion point in the cascade. Deliver page-only styles in
    # the same content-addressed request as the matching view.
    deferred = {**groups, "chats-workspace": "chats"}
    for u in units:
        c, j = sec / f"{u}.css", sec / f"{u}.js"
        if c.exists():
            if u in deferred and u not in {"overnight", "inbox", "log"}:
                css.append(f'</style><style id="lazy-{u}"></style><style>')
                content = json.dumps(c.read_text(encoding="utf-8"), ensure_ascii=False)
                bundles.setdefault(deferred[u], []).append(f'document.getElementById("lazy-{u}").textContent = {content};')
            else:
                css.append(style(c, f"sections/{u}.css"))
        if j.exists():
            if u in groups:
                bundles.setdefault(groups[u], []).append(j.read_text(encoding="utf-8"))
            else:
                text = script(j, f"sections/{u}.js")
                if u.startswith("agents-art"):
                    text = WEBP.sub(lambda m: asset(assets, "city", "webp", base64.b64decode(m[1], validate=True)), text)
                js.append(text)
        if c.exists() or j.exists():
            used.append(u)

    for name, sources in bundles.items():
        for lib in reversed(VENDOR.get(name, [])):
            built = HERE.parent / "node_modules" / lib / "dist" / f"{lib}.min.js"
            if not built.is_file():
                sys.exit(f"{lib} is not installed: run npm install")
            sources.insert(0, built.read_text(encoding="utf-8"))
        url = asset(assets, name, "js", "\n;\n".join(sources).encode("utf-8"))
        routes.update(dict.fromkeys(BUNDLES[name][0], url))
    js.append(f"<script>Helios.sectionScripts = {json.dumps(routes)};</script>")

    mark = (HERE / "brand" / "helios-mark.svg").read_text(encoding="utf-8")
    body_text = body.read_text(encoding="utf-8").replace("<!--@@HELIOS_MARK@@-->", mark.replace("<svg ", '<svg class="tb-mark" aria-hidden="true" focusable="false" ', 1))
    favicon = base64.b64encode((HERE / "brand" / "helios-app-icon.svg").read_bytes()).decode()
    shell = shell.replace("<!--@@HELIOS_FAVICON@@-->", f'<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,{favicon}">')
    replacements = {
        MARKS[0]: body_text + '<template id="helios-terminal-pane">' + terminal_pane + '</template>',
        MARKS[1]: "\n".join(shell_css),
        MARKS[2]: "\n".join(shell_js),
        MARKS[3]: "\n".join(css),
        MARKS[4]: "\n".join(js),
    }
    mark_re = re.compile("|".join(re.escape(m) for m in MARKS))
    out = mark_re.sub(lambda m: replacements[m.group(0)], shell)
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False, mode="w", encoding="utf-8") as tmp:
        tmp.write(out)
    pathlib.Path(tmp.name).replace(dest)
    (dest.parent / "build.json").write_text(json.dumps(build), encoding="utf-8")
    # The phone's home-screen app: manifest, icons and service worker sit next to the page the brain serves.
    for name in ("manifest.webmanifest", "sw.js"):
        shutil.copyfile(HERE / name, dest.parent / name)
    shutil.copytree(HERE / "icons", dest.parent / "icons", dirs_exist_ok=True)
    # ui-sdk's browser build (npm @ui-sdk/web): its loader imports each component's module from beside it the first time a ui-* tag appears.
    sdk = HERE.parent / "node_modules" / "@ui-sdk" / "web" / "browser"
    if not sdk.is_dir():
        sys.exit("ui-sdk is not installed: run npm install")
    shutil.copytree(sdk, dest.parent / "ui-sdk", dirs_exist_ok=True)
    print(f"{dest}  (sections: {', '.join(used) if used else 'none'})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
