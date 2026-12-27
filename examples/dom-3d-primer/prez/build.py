"""Собирает презентацию: python -I -X utf8 prez/build.py (запускать из папки макета).
prez/BMS-Dom.html - один файл: и для отправки, и для ссылки."""
import base64, json, re
from pathlib import Path
from posixpath import dirname, join, normpath
R = Path("."); OUT = R / "prez"
read = lambda p: (R / p).read_text(encoding="utf-8")
b64 = lambda p: base64.b64encode((R / p).read_bytes()).decode()
STATIC = re.compile(r"""^[ \t]*import\s*\{([^}]*)\}\s*from\s*["'](\.{1,2}/[^"']+)["'];?""", re.M)
LAZY = re.compile(r"""\bimport\(\s*["'](\.{1,2}/[^"']+)["']\s*\)""")
EXPORT = re.compile(r"^export\s+((?:async\s+)?(?:const|let|function\*?|class)\s+([\w$]+))", re.M)

def modules(text, at, seen):
    """Свои модули вшиваются в страницу обычным скриптом (__m), чтобы ей не нужны были соседние файлы."""
    def ref(rel):
        path = normpath(join(at, rel))
        if path not in seen:
            seen[path] = None; code = modules(read(path), dirname(path), seen); del seen[path]
            names = [m[2] for m in EXPORT.finditer(code)]; code = EXPORT.sub(r"\1", code)
            assert not re.search(r"^\s*(export|import)\b", code, re.M) and "import.meta" not in code, path
            seen[path] = f'__m["{path}"]=(()=>{{"use strict";\n{code}\nreturn{{{",".join(names)}}}}})();'
        return f'__m["{path}"]'
    text = STATIC.sub(lambda m: f'const {{{re.sub(chr(92)+"s+as"+chr(92)+"s+", ":", m[1])}}}={ref(m[2])};', text)
    return LAZY.sub(lambda m: ref(m[1]), text)

def assets(html):
    html = re.sub(r'<link rel="stylesheet" href="([^":]+)">', lambda m: f"<style>{read(m[1])}</style>", html)
    html = re.sub(r'url\((bms/[^)]+\.ttf)\)', lambda m: f"url(data:font/ttf;base64,{b64(m[1])})", html)
    return re.sub(r'src="(bms/[^"]+\.png)"', lambda m: f'src="data:image/png;base64,{b64(m[1])}"', html)

def pack(name):
    seen = {}; html = modules(assets(read(name)), "", seen)
    own = "\n".join(v for v in seen.values()).replace("</script", "<\\/script")
    return html.replace("<head>", "<head>\n<script>const __m={};\n" + own + "</script>", 1)

safe = lambda o: json.dumps(o, ensure_ascii=False).replace("<", "\\u003c")
wall = pack("wall.html").replace("<head>", "<head>\n<script>window.HOME_DOC=__HOME__</script>", 1)
pages = f'<script type="application/json" id="pages">{safe({"home": pack("home_plan.html"), "wall": wall})}</script>'
story = read("prez/story.html")
(OUT / "BMS-Dom.html").write_text(assets(story).replace("<!--PAGES-->", pages), encoding="utf-8", newline="\n")
print((OUT / "BMS-Dom.html").stat().st_size // 1024, "КБ")
