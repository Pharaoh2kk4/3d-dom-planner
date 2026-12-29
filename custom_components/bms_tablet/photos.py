"""Фото комнат для детальной сборки и страница, с которой задание берёт ИИ.

Фото снимает монтажник: стены, потолок, пол. На планшет клиента они не попадают,
их видят только администратор и ИИ по временной ссылке. Ссылка живёт в памяти:
перезапуск Home Assistant её закрывает.
"""

from __future__ import annotations

import asyncio
from html import escape
import json
from pathlib import Path
import re
import time
from uuid import uuid4

from aiohttp import web
from PIL import Image, UnidentifiedImageError
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .const import BACKGROUND_EXTENSIONS, BACKGROUND_MAX_BYTES, DOMAIN, PANEL_STATIC_PATH, WEB_URL_PATH
from .http import save_image
from .photos_data import AiDesk, MAX_TASK, ROOM_ID, SIDE
from .store import NotLoaded, get_store

PHOTO_DIR = "bms_tablet_photos"
PHOTO_URL = f"/api/{DOMAIN}/photo"
AI_URL = WEB_URL_PATH + "/ai"
_FILE = re.compile(r"[0-9a-f]{32}\.(?:jpg|png|webp)")


def photo_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(PHOTO_DIR))


def desk(hass: HomeAssistant) -> AiDesk:
    return hass.data.setdefault(DOMAIN, {}).setdefault("ai_desk", AiDesk())


def _drop(directory: Path, names: list[str]) -> None:
    for name in names:
        if _FILE.fullmatch(name):
            (directory / name).unlink(missing_ok=True)


def _find(store, shot_id: str) -> str | None:
    return next((s["file"] for room in store.photos().values() for s in room.get("shots") or [] if s["id"] == shot_id), None)


async def _send(hass: HomeAssistant, name: str | None) -> web.StreamResponse:
    if not name or not _FILE.fullmatch(name):
        raise web.HTTPNotFound()
    path = photo_dir(hass) / name
    if not await hass.async_add_executor_job(path.is_file):
        raise web.HTTPNotFound()
    # Браузер снимок себе не оставляет: удалили фото, и его больше нигде нет.
    return web.FileResponse(path, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


class PhotoView(HomeAssistantView):
    """POST - новое фото комнаты, GET - само фото. Только администратор."""

    url = PHOTO_URL + "/{room}"
    name = f"api:{DOMAIN}:photo"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass
        self._busy = asyncio.Semaphore(2)

    async def get(self, request: web.Request, room: str) -> web.StreamResponse:
        user = request.get("hass_user")
        if not user or not user.is_admin:
            return self.json_message("Нужны права администратора", 403)
        try:
            return await _send(self._hass, _find(get_store(self._hass), room))
        except NotLoaded:
            return self.json_message("Интеграция не загружена", 503)

    async def post(self, request: web.Request, room: str) -> web.Response:
        user = request.get("hass_user")
        if not user or not user.is_admin:
            return self.json_message("Нужны права администратора", 403)
        side = request.query.get("side", "")
        if not ROOM_ID.fullmatch(room) or (side and not SIDE.fullmatch(side)):
            return self.json_message("Некорректная комната", 400)
        name = None
        async with self._busy:
            try:
                store = get_store(self._hass)
                async with asyncio.timeout(60):
                    field = await (await request.multipart()).next()
                    if field is None or field.name != "file":
                        return self.json_message("Ожидается поле file", 400)
                    ext = BACKGROUND_EXTENSIONS.get(field.headers.get("Content-Type", "").split(";")[0].strip())
                    if ext is None:
                        return self.json_message("Поддерживаются JPEG, PNG и WebP", 400)
                    data = bytearray()
                    while chunk := await field.read_chunk():
                        data.extend(chunk)
                        if len(data) > BACKGROUND_MAX_BYTES:
                            return self.json_message("Файл больше 12 МБ", 413)
                shot = uuid4().hex
                await self._hass.async_add_executor_job(save_image, photo_dir(self._hass), shot, ext, bytes(data))
                name = f"{shot}.{ext}"
                photos = await store.async_change_photos(
                    {"action": "add", "room": room, "shot": {"id": shot, "file": name, "side": side, "at": dt_util.utcnow().isoformat()}})
            except TimeoutError:
                return self.json_message("Истекло время загрузки", 408)
            except NotLoaded:
                return self.json_message("Интеграция не загружена", 503)
            except (ValueError, UnidentifiedImageError, Image.DecompressionBombError, OSError) as err:
                if name:  # файл записан, а место в списке не нашлось
                    await self._hass.async_add_executor_job(_drop, photo_dir(self._hass), [name])
                text = str(err) if name else "Не получилось прочитать фото: нужны JPEG, PNG или WebP до 24 Мп"
                return self.json_message(text, 400)
        return self.json({"photos": photos, "id": shot})


# ------------------------------------------------------------ страница для ИИ

_PAGE = """<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>{title}</title>
<style>
body{{margin:0;background:#1b1d21;color:#ece7dc;font:16px/1.5 system-ui,"Segoe UI",Roboto,sans-serif}}
main{{max-width:1000px;margin:0 auto;padding:24px 20px 60px}}
h1{{font-size:26px;margin:0 0 8px}}h2{{font-size:20px;margin:32px 0 8px;color:#e0c79c}}
pre{{white-space:pre-wrap;overflow-wrap:anywhere;background:#24272c;border:1px solid #3a3e45;border-radius:10px;padding:16px;font:14px/1.5 ui-monospace,Consolas,monospace}}
figure{{margin:0 0 20px}}img{{max-width:100%;border-radius:10px;display:block}}figcaption{{padding:6px 0;color:#c9c2b4}}
textarea{{width:100%;box-sizing:border-box;min-height:260px;background:#24272c;color:inherit;border:1px solid #4a4e55;border-radius:10px;padding:12px;font:14px/1.45 ui-monospace,Consolas,monospace}}
button{{margin-top:12px;font:600 16px/1 inherit;font-family:inherit;padding:14px 22px;border:0;border-radius:10px;background:#e0c79c;color:#1b1d21;cursor:pointer}}
#said{{white-space:pre-wrap;margin-top:14px}}
</style></head><body><main data-key="{key}" data-kind="{kind}">
<h1>{title}</h1>
<p>Эта страница для ИИ, который помогает монтажнику. Порядок: прочитайте задание, {look}, составьте ответ в формате JSON, вставьте его в поле «Ответ» и нажмите «Отправить ответ». Монтажник увидит ответ в редакторе и сам решит, применять ли его.</p>
<h2>Задание</h2>
<pre id="task">{text}</pre>
{photos}
<h2>Ответ</h2>
<label for="answer">Вставьте JSON целиком</label>
<textarea id="answer" name="answer" spellcheck="false" autocomplete="off"></textarea>
<button id="send" type="button">Отправить ответ</button>
<div id="said" role="status" aria-live="polite">{said}</div>
</main><script type="module" src="{script}"></script></body></html>"""


class AiPageView(HomeAssistantView):
    """Задание для ИИ. Вход не нужен: адрес длинный, случайный и временный."""

    url = AI_URL + "/{key}"
    name = f"{DOMAIN}:ai"
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass

    async def get(self, request: web.Request, key: str) -> web.Response:
        task = desk(self._hass).get(key)
        headers = {
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex, nofollow",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        }
        if task is None:
            return web.Response(status=404, text="Ссылка закрыта или устарела. Попросите монтажника открыть новую.", headers=headers)
        figures = "".join(
            f'<figure><img src="{AI_URL}/{key}/photo/{escape(p["id"])}" alt="{escape(p["title"])}" loading="lazy"><figcaption>{escape(p["title"])}</figcaption></figure>'
            for p in task["photos"])
        version = self._hass.data.get(DOMAIN, {}).get("version") or "dev"
        html = _PAGE.format(
            title=escape(task["title"]), key=escape(key), kind=escape(task["kind"]), text=escape(task["text"]),
            look="рассмотрите все фото ниже" if task["photos"] else "возьмите план или чертежи, которые монтажник приложил к вашему чату",
            photos=f"<h2>Фото комнат: {len(task['photos'])}</h2>{figures}" if figures else "",
            said="Ответ уже отправлен. Можно отправить новый, он заменит прежний." if task["answer"] else "",
            script=f"{PANEL_STATIC_PATH}/ai-page.js?v={escape(version)}")
        return web.Response(text=html, content_type="text/html", charset="utf-8", headers=headers)

    async def post(self, request: web.Request, key: str) -> web.Response:
        if desk(self._hass).get(key) is None:
            return self.json_message("Ссылка закрыта или устарела", 404)
        data = bytearray()
        async for chunk in request.content.iter_chunked(65536):
            data.extend(chunk)
            if len(data) > MAX_TASK:
                return self.json_message("Ответ слишком длинный", 413)
        try:
            text = json.loads(data.decode("utf-8")).get("answer")
            desk(self._hass).answer(key, text)
        except (ValueError, AttributeError):
            return self.json_message("Пустой или непонятный ответ", 400)
        return self.json({"ok": True})


class AiPhotoView(HomeAssistantView):
    """Фото из задания: только те, что в нём перечислены."""

    url = AI_URL + "/{key}/photo/{shot}"
    name = f"{DOMAIN}:ai:photo"
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass

    async def get(self, request: web.Request, key: str, shot: str) -> web.StreamResponse:
        task = desk(self._hass).get(key)
        if task is None or not any(p["id"] == shot for p in task["photos"]):
            raise web.HTTPNotFound()
        try:
            return await _send(self._hass, _find(get_store(self._hass), shot))
        except NotLoaded as err:
            raise web.HTTPNotFound() from err


# ------------------------------------------------------------ команды редактора

@websocket_api.require_admin
@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/photos",
    vol.Optional("change"): dict,
})
@websocket_api.async_response
async def ws_photos(hass: HomeAssistant, connection, msg) -> None:
    """Список фото и правка: сторона снимка, удаление, чего не хватает по словам ИИ."""
    try:
        store = get_store(hass)
        if change := msg.get("change"):
            if change.get("action") == "add":
                raise ValueError("Фото добавляется загрузкой файла")
            before = {s["file"] for r in store.photos().values() for s in r.get("shots") or []}
            await store.async_change_photos({**change, "now": dt_util.utcnow().isoformat()})
            left = {s["file"] for r in store.photos().values() for s in r.get("shots") or []}
            if gone := list(before - left):
                await hass.async_add_executor_job(_drop, photo_dir(hass), gone)
    except NotLoaded:
        return connection.send_error(msg["id"], "not_loaded", "Интеграция не загружена")
    except (ValueError, KeyError, TypeError) as err:
        return connection.send_error(msg["id"], "invalid_format", str(err) or "Некорректная правка")
    except OSError as err:
        return connection.send_error(msg["id"], "write_failed", f"Не удалось сохранить на диск: {err}")
    connection.send_result(msg["id"], {"photos": store.photos()})


@websocket_api.require_admin
@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/ai",
    vol.Required("action"): vol.In(["open", "state", "close"]),
    vol.Optional("task"): dict,
    vol.Optional("key"): str,
})
@callback
def ws_ai(hass: HomeAssistant, connection, msg) -> None:
    """Открыть страницу с заданием, узнать, есть ли ответ, закрыть её."""
    table = desk(hass)
    try:
        if msg["action"] == "open":
            key = table.open(msg.get("task") or {})
            return connection.send_result(msg["id"], {"key": key, "path": f"{AI_URL}/{key}", "minutes": round((table.get(key)["until"] - time.monotonic()) / 60)})
        if msg["action"] == "close":
            table.close(msg.get("key") or "")
            return connection.send_result(msg["id"], {})
        task = table.get(msg.get("key") or "")
        connection.send_result(msg["id"], {"open": task is not None, "answer": task["answer"] if task else None, "count": task["count"] if task else 0})
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_format", str(err))


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_photos)
    websocket_api.async_register_command(hass, ws_ai)
    data = hass.data.setdefault(DOMAIN, {})
    if not data.get("photo_views_registered"):
        for view in (PhotoView, AiPageView, AiPhotoView):
            hass.http.register_view(view(hass))
        data["photo_views_registered"] = True
