#!/usr/bin/env python3
"""Bundles the app into one file, appsscript/index.html, for pasting into Apps Script.
Run after any change to css/ or js/:  python3 build.py"""
import re, pathlib
root = pathlib.Path(__file__).parent
ORDER = ['schema', 'nav', 'ui', 'store', 'projects', 'report', 'canvas', 'completed', 'main']  # dependencies first

def module(name):
    src = (root / 'js' / f'{name}.js').read_text()
    src = re.sub(r"^import\s*\{([^}]*)\}\s*from\s*'\./(\w+)\.js';\s*$",
                 lambda m: f"const {{{m.group(1)}}} = __{m.group(2)};", src, flags=re.M)
    exports = re.findall(r"^export\s+(?:async\s+)?(?:const|let|function)\s+(\w+)", src, flags=re.M)
    src = re.sub(r"^export\s+", "", src, flags=re.M)
    return f"const __{name} = (() => {{\n{src}\nreturn {{ {', '.join(exports)} }};\n}})();\n"

js = "(() => {\n'use strict';\n" + ''.join(module(n) for n in ORDER) + "})();"
assert not re.search(r"^\s*(import|export)\s", js, flags=re.M), 'unbundled import/export left over'
js = js.replace('</script', '<\\/script')
css = (root / 'css' / 'app.css').read_text()
html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Project Tree</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700&family=Figtree:wght@400;500;600&display=swap">
<style>
{css}</style>
</head>
<body>
<div id="app"></div>
<div id="toast" class="toast" role="status"></div>
<script>
{js}
</script>
</body>
</html>
"""
(root / 'appsscript' / 'index.html').write_text(html)
print('wrote appsscript/index.html', len(html), 'bytes')
