#!/usr/bin/env python3
"""Bundles the app into one file, appsscript/index.html, for pasting into Apps Script.
Run after any change to css/ or js/:  python3 build.py"""
import re, pathlib
root = pathlib.Path(__file__).parent
ORDER = ['schema', 'changelog', 'theme', 'nav', 'ui', 'card', 'legendinfo', 'legend', 'store', 'about', 'projects', 'report', 'history', 'canvas', 'completed', 'changes', 'calendar', 'main']  # dependencies first

# Apps Script removes "//" comments from the page before serving it, and its remover only
# understands '…' and "…" strings. A "//" inside a `template` or a /regex/ is cut off mid-line,
# which breaks the script. So: whole-line comments are dropped here, and the build fails if
# anything that remover would still treat as a comment is left.
GUARD = r'''// Safety net: if the app cannot start, say why on the page instead of leaving it blank.
(function () {
  function fail(message) {
    var app = document.getElementById('app');
    // If a screen is already up, the app handles its own errors.
    if (!app || app.querySelector('.screen')) return;
    app.textContent = '';
    var box = document.createElement('div');
    box.className = 'canvas-empty start-error';
    box.textContent = message;
    app.appendChild(box);
  }
  window.addEventListener('error', function (e) {
    fail('Project Tree could not start. Error: ' + e.message + ' (line ' + e.lineno + ')');
  });
  window.addEventListener('unhandledrejection', function (e) {
    fail('Project Tree could not start. Error: ' + ((e.reason && e.reason.message) || e.reason));
  });
  setTimeout(function () {
    var app = document.getElementById('app');
    if (app && !app.querySelector('.screen') && !app.querySelector('.start-error')) fail('Project Tree is still waiting for the server after 20 seconds. Reload the page; if this keeps happening, the server is not answering.');
  }, 20000);
})();
'''

def drop_comment_lines(src):
    return '\n'.join(l for l in src.split('\n') if not l.lstrip().startswith('//'))

def naive_comment_hits(js):
    hits, i, n, state, line = [], 0, len(js), None, 1
    while i < n:
        c = js[i]
        if c == '\n': line += 1
        if state in ('"', "'"):
            if c == '\\': i += 2; continue
            if c == state or c == '\n': state = None
        elif state == '/*':
            if js.startswith('*/', i): state = None; i += 2; continue
        elif c in ('"', "'"): state = c
        elif js.startswith('/*', i): state = '/*'; i += 2; continue
        elif js.startswith('//', i):
            end = js.find('\n', i); end = n if end < 0 else end
            start = js.rfind('\n', 0, i) + 1
            hits.append((line, js[start:end].strip()[:150]))
            i = end; continue
        i += 1
    return hits

def module(name):
    src = drop_comment_lines((root / 'js' / f'{name}.js').read_text())
    src = re.sub(r"^import\s*\{([^}]*)\}\s*from\s*'\./(\w+)\.js';\s*$",
                 lambda m: f"const {{{m.group(1)}}} = __{m.group(2)};", src, flags=re.M)
    exports = re.findall(r"^export\s+(?:async\s+)?(?:const|let|function)\s+(\w+)", src, flags=re.M)
    src = re.sub(r"^export\s+", "", src, flags=re.M)
    return f"const __{name} = (() => {{\n{src}\nreturn {{ {', '.join(exports)} }};\n}})();\n"

js = "(() => {\n'use strict';\n" + ''.join(module(n) for n in ORDER) + "})();"
assert not re.search(r"^\s*(import|export)\s", js, flags=re.M), 'unbundled import/export left over'
js = js.replace('</script', '<\\/script')
GUARD = drop_comment_lines(GUARD)
problems = naive_comment_hits(js) + naive_comment_hits(GUARD)
if problems:
    raise SystemExit('Build stopped: Apps Script would cut these lines at "//":\n' + '\n'.join(f'  line {n}: {t}' for n, t in problems))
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
{GUARD}
</script>
<script>
{js}
</script>
</body>
</html>
"""
# The legend must explain every card type, status and marker. Types and statuses come from
# js/schema.js; markers are the names passed to mark('…') in js/card.js.
import subprocess, json, shutil
if shutil.which('node'):
    probe = subprocess.run(['node', '--input-type=module', '-e',
        "import { CARD_TYPES, STATUSES } from './js/schema.js'; import { LEGEND } from './js/legendinfo.js';"
        "console.log(JSON.stringify({ types: CARD_TYPES.map(t => t.id), statuses: STATUSES.map(s => s.id), covers: LEGEND.flatMap(g => g.entries.flatMap(e => e.covers)) }))"],
        cwd=root, capture_output=True, text=True)
    if probe.returncode != 0:
        raise SystemExit('Build stopped: could not read the legend.\n' + probe.stderr[-600:])
    info = json.loads(probe.stdout)
    marks = set(re.findall(r"mark\('([\w-]+)'", (root / 'js' / 'card.js').read_text()))
    needed = [f'type:{t}' for t in info['types']] + ['kind:documentation', 'kind:phase'] + [f'status:{x}' for x in info['statuses']] + [f'mark:{m}' for m in sorted(marks)]
    missing = [n for n in needed if n not in info['covers']]
    if missing:
        raise SystemExit('Build stopped: the legend (js/legendinfo.js) has no entry for: ' + ', '.join(missing))
else:
    print('warning: node not found, legend coverage not checked')
# Every change that reaches users needs a changelog entry. If the page sources or Code.gs differ
# from the last commit, the top version in js/changelog.js must be higher than the committed one.
def top_version(text):
    m = re.search(r"\{ version: (\d+),", text)
    return int(m.group(1)) if m else 0
VERSION = top_version((root / 'js' / 'changelog.js').read_text())
if shutil.which('git'):
    last = subprocess.run(['git', 'show', 'HEAD:js/changelog.js'], cwd=root, capture_output=True, text=True)
    committed = top_version(last.stdout) if last.returncode == 0 else 0
    changed = subprocess.run(['git', 'status', '--porcelain', '--', 'css', 'js', 'index.html', 'appsscript/Code.gs'], cwd=root, capture_output=True, text=True).stdout
    changed = [l for l in changed.splitlines() if not l.endswith('js/changelog.js')]
    if changed and committed and VERSION <= committed:
        raise SystemExit(f'Build stopped: the page or server changed but js/changelog.js is still at version {VERSION}. Add an entry for this change.')
(root / 'appsscript' / 'index.html').write_text(html)
print('wrote appsscript/index.html', len(html), 'bytes, version', VERSION)
