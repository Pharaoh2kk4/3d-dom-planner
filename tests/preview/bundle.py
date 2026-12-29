"""Собирает планшет с тестовым домом в один HTML-файл: его можно переслать и открыть двойным щелчком.

Запуск из корня проекта: python tests/preview/bundle.py [куда.html]
Внутри настоящие файлы интеграции, выдуманный Home Assistant со стенда и дом из editor.html. Сеть не нужна.
"""
import base64
import hashlib
import json
import posixpath
import re
import sys
from pathlib import Path

from serve import CODE, HERE, VIEWS, picture

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parents[1] / "examples" / "BMS-dom-3D.html"
WEB, PANEL = CODE / "web", CODE / "panel"


def data(mime, body):
    return f"data:{mime};base64,{base64.b64encode(body).decode()}"


def source(name):
    """Имя модуля внутри файла -> файл на диске. Вход и связь с Home Assistant берутся со стенда."""
    if name.startswith("js/ha/"): return HERE / posixpath.basename(name)
    if name.startswith("js/plan3d/"): return PANEL / name[len("js/plan3d/"):]
    return WEB / name


modules, queue = {}, ["js/app.js"]
IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"`])(\.{1,2}/[^'"`$]+)(?:\$\{VERSION\})?\2""")
while queue:
    name = queue.pop()
    if name in modules: continue
    modules[name] = ""

    def link(found):
        target = posixpath.normpath(posixpath.join(posixpath.dirname(name), found[3])); queue.append(target)
        return f'{found[1]}"bms/{target}"'

    code = IMPORT.sub(link, source(name).read_text(encoding="utf-8"))
    code = code.replace("const VERSION = new URL(import.meta.url).search;", 'const VERSION = "";')
    if "import.meta" in code: raise SystemExit(f"{name}: остался import.meta")
    code = code.replace("img/bms_wordmark.png", data("image/png", (WEB / "img/bms_wordmark.png").read_bytes()))
    if name == "js/ha/connection.js":  # камеры стенда рисует сервер, а здесь картинки лежат внутри; решётка съедает метку времени, которую дописывает планшет
        views = {n: data("image/svg+xml", picture("camera." + n)) + "#?t" for n in VIEWS}
        code = code.replace("`/api/camera_proxy/${e.entity_id}?token=test`", f"({json.dumps(views)}[e.entity_id.at(-1)])")
        if "/api/camera_proxy/" in code: raise SystemExit("камеры не подменились")
    modules[name] = code

css = (WEB / "css/app.css").read_text(encoding="utf-8")
css = re.sub(r"url\(\.\./(fonts/[^)]+)\)", lambda m: f"url({data('font/ttf', (WEB / m[1]).read_bytes())})", css)

# дом: та же заготовка, что у стенда, без самого редактора
stand = (HERE / "editor.html").read_text(encoding="utf-8")
seed = stand[stand.index("const e=(entity_id"):stand.index("const scenes={")]
packed = {f"bms/{n}": data("text/javascript", c.encode()) for n, c in modules.items()}
mark = hashlib.sha1((seed + "".join(modules.values())).encode()).hexdigest()[:10]

page = f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>BMS Дом</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#171A17">
<link rel="icon" href="{data('image/png', (WEB / 'icons/app-192.png').read_bytes())}">
<style>{css}</style>
<script>
// память браузера может быть закрыта: тогда всё живёт, пока открыта вкладка
try {{ localStorage.setItem("bms-test", "1"); localStorage.removeItem("bms-test"); }} catch {{
  const box = new Map(); Object.defineProperty(window, "localStorage", {{ value: {{ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) }} }});
}}
// у новой версии файла дом начинается заново
if (localStorage.getItem("bms-demo") !== "{mark}") {{ for (const k of ["fake-home", "fake-areas", "fake-cameras", "fake-tidy", "fake-curtain", "fake-blind", "fake-gate", "fake-car", "bms-plan-open"]) localStorage.removeItem(k); localStorage.setItem("bms-demo", "{mark}"); }}
(() => {{
{seed}
}})();
</script>
<script type="importmap">{json.dumps({"imports": packed})}</script>
</head>
<body>
<div id="app"></div>
<noscript>Для работы нужен JavaScript.</noscript>
<script>if (!HTMLScriptElement.supports?.("importmap")) document.getElementById("app").textContent = "Браузер слишком старый. Откройте файл в свежем Chrome или Edge.";</script>
<script type="module">import "bms/js/app.js";</script>
</body>
</html>
"""
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(page, encoding="utf-8", newline="\n")
print(f"{OUT} - {OUT.stat().st_size / 1e6:.1f} МБ, модулей {len(modules)}")
