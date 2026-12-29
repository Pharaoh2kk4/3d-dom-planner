"""Стенд без Home Assistant: настоящие файлы интеграции и выдуманный дом.

Запуск из корня проекта: python tests/preview/serve.py [порт]
  /editor  - панель «3D Dom Planner», вкладка «План и 3D» (дом хранится в браузере)
  /tablet/ - планшет с тем же домом и теми же ограничениями безопасности, что в http.py
  /maket/home_plan.html - первый подробный макет дома, образец обстановки
"""
import json
import re
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from html import escape
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

HERE = Path(__file__).resolve().parent
CODE = HERE.parents[1] / "custom_components" / "bms_tablet"
SOURCE = (CODE / "http.py").read_text(encoding="utf-8")
# берём ограничения из самой интеграции, чтобы стенд не был добрее неё
CSP = "; ".join(re.findall(r'^            "([a-z-]+-src [^"]+|base-uri [^"]+)",$', SOURCE, re.M)) + "; connect-src 'self'"


# фото комнат и страница для ИИ: списки и ключи настоящие, снимки лежат в памяти стенда
sys.path.insert(0, str(CODE))
from copies_data import brief, change_copies, found  # noqa: E402
from photos_data import AiDesk, change_photos  # noqa: E402

PAGE = re.search(r'_PAGE = """(.*?)"""', (CODE / "photos.py").read_text(encoding="utf-8"), re.S)[1]
DESK, PHOTOS, FILES, COPIES = AiDesk(), {}, {}, []


SNOW = "".join(
    f'<circle cx="{(n * 137) % 1280}" cy="-10" r="{2 + n % 3}"><animate attributeName="cy" from="-10" to="730" dur="{4 + n % 5}s" begin="-{n * 0.37:.2f}s" repeatCount="indefinite"/></circle>'
    for n in range(60)
)
VIEWS = {  # что «видят» камеры стенда: у двери, у входа и во дворе
    "3": '<path d="M0 470h1280v250H0z" fill="#59616d"/><path d="M0 0h190v720H0z" fill="#2c3138"/><circle cx="640" cy="300" r="92" fill="#d9a988"/><path d="M548 290a92 92 0 0 1 184 0c-30-34-150-34-184 0z" fill="#33425c"/><path d="M430 720c0-190 90-300 210-300s210 110 210 300z" fill="#3d5377"/><path d="M600 440h80v280h-80z" fill="#e7e2d6" opacity=".25"/><rect x="820" y="520" width="150" height="120" rx="8" fill="#a97b4c"/>',
    "4": '<path d="M0 430h1280v290H0z" fill="#8b95a3"/><path d="M430 430h420l330 290H100z" fill="#6b7480"/><path d="M0 300h330v150H0z" fill="#3a4048"/><rect x="60" y="330" width="80" height="60" fill="#ffd58a"/><path d="M450 470l50-70h230l70 70h60v90H400v-70z" fill="#7c2f2a"/><circle cx="490" cy="562" r="34" fill="#15181d"/><circle cx="775" cy="562" r="34" fill="#15181d"/>',
    "5": '<path d="M0 400h1280v320H0z" fill="#a9b4c2"/><path d="M0 360h1280v40H0z" fill="#4b4036"/><path d="M240 420l90-260 90 260zM820 460l120-340 120 340z" fill="#2f4a3a"/><path d="M560 470h170v14H560zM575 484h10v60h-10zM705 484h10v60h-10z" fill="#5d4631"/>',
}


def picture(entity_id):
    """Рисованная картинка с камеры: снег идёт, значит, поток живой."""
    view = VIEWS.get(entity_id[-1], VIEWS["5"])
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#39465a"/>{view}<g fill="#fff" opacity=".85">{SNOW}</g></svg>'.encode()


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    def translate_path(self, path):
        path = path.split("?")[0].split("#")[0]
        if path in ("/", "/editor"):
            return str(HERE / "editor.html")
        if path.startswith("/tablet/js/ha/"):
            return str(HERE / Path(path).name)
        for prefix, folder in (("/maket/", HERE.parents[1] / "examples" / "dom-3d-primer"), ("/tablet/js/plan3d/", CODE / "panel"), ("/tablet/", CODE / "web"), ("/panel/", CODE / "panel")):
            if path.startswith(prefix):
                target = (folder / (path[len(prefix):] or "index.html")).resolve()
                return str(target if target.is_relative_to(folder) else HERE / "нет")
        return str(HERE / "нет")

    def reply(self, body, kind="application/json", status=200):
        body = body if isinstance(body, bytes) else body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url, data = urlsplit(self.path), self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            if room := re.fullmatch(r"/api/bms_tablet/photo/([\w-]+)", url.path):
                shot, side = uuid4().hex, parse_qs(url.query).get("side", [""])[0]
                mark = data.split(b"\r\n", 1)[0]  # одно поле file: заголовки, пустая строка, снимок
                PHOTOS.update(change_photos(PHOTOS, {"action": "add", "room": room[1], "shot": {"id": shot, "file": shot, "side": side}}))
                FILES[shot] = data.split(b"\r\n\r\n", 1)[1].rsplit(b"\r\n" + mark, 1)[0]
                return self.reply({"photos": PHOTOS, "id": shot})
            if url.path == "/fake/photos":
                if change := json.loads(data).get("change"):
                    new = change_photos(PHOTOS, change)
                    PHOTOS.clear()
                    PHOTOS.update(new)
                return self.reply({"photos": PHOTOS})
            if url.path == "/fake/copies":
                msg = json.loads(data)
                if msg.get("action") == "get":
                    return self.reply({"plan": found(COPIES, msg["copy"])["plan"]})
                if msg.get("action") in ("add", "delete"):
                    COPIES[:] = change_copies(COPIES, {**msg, "id": msg.get("copy") or uuid4().hex, "now": datetime.now(timezone.utc).isoformat()})
                return self.reply({"copies": brief(COPIES)})
            if url.path == "/fake/ai":
                msg = json.loads(data)
                if msg["action"] == "open":
                    key = DESK.open(msg["task"])
                    return self.reply({"key": key, "path": f"/bms-home/ai/{key}", "minutes": 180})
                if msg["action"] == "close":
                    DESK.close(msg["key"])
                    return self.reply({})
                task = DESK.get(msg["key"])
                return self.reply({"open": bool(task), "answer": task and task["answer"], "count": task["count"] if task else 0})
            if key := re.fullmatch(r"/bms-home/ai/([\w-]+)", url.path):
                DESK.answer(key[1], json.loads(data)["answer"])
                return self.reply({"ok": True})
        except (ValueError, KeyError) as err:
            return self.reply({"message": str(err)}, status=400)
        self.reply({"message": "нет"}, status=404)

    def do_GET(self):
        if shot := re.fullmatch(r"(?:/api/bms_tablet/photo|/bms-home/ai/[\w-]+/photo)/(\w+)", self.path):
            return self.reply(FILES[shot[1]], "image/jpeg") if shot[1] in FILES else self.reply({}, status=404)
        if key := re.fullmatch(r"/bms-home/ai/([\w-]+)", self.path):
            if not (task := DESK.get(key[1])):
                return self.reply("Ссылка закрыта", "text/plain; charset=utf-8", 404)
            shots = "".join(f'<figure><img src="/bms-home/ai/{key[1]}/photo/{p["id"]}" alt=""><figcaption>{escape(p["title"])}</figcaption></figure>' for p in task["photos"])
            return self.reply(PAGE.format(title=escape(task["title"]), key=key[1], kind=task["kind"], text=escape(task["text"]), look="рассмотрите фото", photos=shots, said="", script="/panel/ai-page.js?v=test"), "text/html; charset=utf-8")
        camera = re.match(r"/api/camera_proxy(?:_stream)?/([\w.]+)", self.path)
        if not camera:
            return super().do_GET()
        body = picture(camera[1])
        self.send_response(200)
        self.send_header("Content-Type", "image/svg+xml")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        if self.path.startswith("/tablet/"):
            self.send_header("Content-Security-Policy", CSP)
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8770
    print(f"http://localhost:{port}/editor  http://localhost:{port}/tablet/", flush=True)
    ThreadingHTTPServer.request_queue_size = 128  # страница тянет десятки файлов сразу
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
