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
// Safety net: if the app cannot start, say why on the page instead of leaving it blank.
(function () {{
  function fail(message) {{
    var app = document.getElementById('app');
    if (!app || app.querySelector('.screen')) return; // a screen is up; the app handles its own errors
    app.textContent = '';
    var box = document.createElement('div');
    box.className = 'canvas-empty start-error';
    box.textContent = message;
    app.appendChild(box);
  }}
  window.addEventListener('error', function (e) {{
    fail('Project Tree could not start. Error: ' + e.message + ' (line ' + e.lineno + ')');
  }});
  window.addEventListener('unhandledrejection', function (e) {{
    fail('Project Tree could not start. Error: ' + ((e.reason && e.reason.message) || e.reason));
  }});
  setTimeout(function () {{
    var app = document.getElementById('app');
    if (app && !app.querySelector('.screen') && !app.querySelector('.start-error')) fail('Project Tree is still waiting for the server after 20 seconds. Reload the page; if this keeps happening, the server is not answering.');
  }}, 20000);
}})();
</script>
<script>
{js}
</script>
</body>
</html>
"""
(root / 'appsscript' / 'index.html').write_text(html)
print('wrote appsscript/index.html', len(html), 'bytes')
