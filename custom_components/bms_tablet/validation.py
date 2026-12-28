"""Small, explicit configuration contract shared by storage and API tests."""
from __future__ import annotations
import math
import re
from .icon_catalog import ICON_IDS
from .const import DEVICE_ROLES, DOORSTATION_ENTITY_KEYS, SCENE_DOMAINS
from .tariff import CHOICES as TARIFFS
from .tones import valid as valid_tones

# Ключ фона: area_id комнаты, «__home__» (общий фон) или «__home__N» — фон планшета N (1..99).
BACKGROUND_KEY = re.compile(r"^(?:(?!__home__)[\w-]{1,128}|__home__(?:[1-9]\d?)?)\Z")


def background_key(value):
    if not isinstance(value, str) or not BACKGROUND_KEY.match(value): raise ValueError("Некорректный ключ фона")
    return value


def number(value, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError("Число вне допустимого диапазона")
    return value


def text(value, limit=100, nullable=False):
    if nullable and value is None:
        return value
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError("Некорректная строка")
    return value


# `domain.object_id` — ровно то, что Home Assistant считает entity_id.
ENTITY_ID = re.compile(r"^[a-z][a-z0-9_]*\.[a-z0-9_]+\Z")


def entity_id(value, domains):
    """Ссылка на сущность нужного домена; пустая строка и None — «не выбрано»."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or len(value) > 255 or not ENTITY_ID.match(value):
        raise ValueError("Некорректная сущность")
    if value.split(".", 1)[0] not in domains:
        raise ValueError("Сущность не того типа: ожидается " + ", ".join(d + ".*" for d in domains))
    return value


def validate_doorstation(value):
    """Домофон: ссылки на камеру, датчик вызова и кнопки.

    None стирает домофон целиком. Пустой словарь — тоже: домофон без единой
    сущности планшету нечего показывать, и хранить такую запись незачем.
    """
    if value is None:
        return None
    if not isinstance(value, dict) or set(value) - set(DOORSTATION_ENTITY_KEYS) - {"name"}:
        raise ValueError("Неизвестные настройки домофона")
    result = {}
    for key, domains in DOORSTATION_ENTITY_KEYS.items():
        if key not in value:
            continue
        chosen = entity_id(value[key], domains)
        if chosen is not None:
            result[key] = chosen
    if "name" in value:
        name = text(value["name"], 100, True)
        if isinstance(name, str) and name.strip():
            result["name"] = name.strip()
    return result or None


# Что можно поставить на план: проёмы, лестница и мебель из panel/catalog.js.
PLAN_FIXED = ("door", "window", "stairs")
# Виды проёмов: KINDS в plan-geo.js. Без kind это обычная распашная дверь или окно.
PLAN_KINDS = {"door": ("open", "slide"), "window": ("balcony",)}
PLAN_ITEMS = PLAN_FIXED + (
    "bed", "nightstand", "sofa", "armchair", "chair", "coffee", "dining", "desk", "wardrobe", "shelf", "dresser",
    "tvstand", "kitchen", "bath", "shower", "toilet", "sink", "hanger", "rug", "plant",
    "fridge", "stove", "washer", "dishwasher", "dryer", "boiler", "tv", "ac", "radiator",
    "picture", "mirror", "towel", "basket", "furnace", "microwave", "panel", "car", "custom")
# Мебель, которая может быть прибором Home Assistant, и выбранный вручную вид прибора: LINKED в catalog.js, MODELS в furniture.js.
PLAN_LINKED = ("fridge", "stove", "washer", "dishwasher", "dryer", "boiler", "tv", "ac", "radiator", "furnace", "microwave", "panel", "car", "custom")
LINK_DOMAINS = ("switch", "valve", "fan", "media_player", "climate")
PLAN_MODELS = (
    "lamp", "spots", "track", "strip", "sconce", "floorlamp", "stairlight", "flood", "curtain", "roller", "gate", "camera", "doorbell",
    "tv", "speaker", "radiator", "convector", "thermostat", "fridge", "stove", "washer", "dryer", "dishwasher", "microwave", "boiler",
    "furnace", "robot", "box")
# Инженерия на плане: FIXTURES в panel/fixtures.js.
PLAN_LIGHTS = ("spots", "track", "strip", "lamp", "linear", "lightbox", "sconce", "floorlamp")
PLAN_COVERS = ("curtain", "tulle", "roller")
PLAN_SENSORS = ("leak", "smoke", "motion", "contact", "climate")
PLAN_FIXTURES = PLAN_LIGHTS + PLAN_COVERS + PLAN_SENSORS + (
    "cassette", "trench", "thermostat", "fan", "towelrail", "hood", "socket", "switch", "intercom", "router", "valve")
SWITCH_KINDS = ("pass", "dimmer", "master", "touch")
FLOOR_FINISH = ("parquet", "plank", "tile", "stone", "terrazzo", "carpet", "concrete")
WALL_FINISH = ("paint", "wallpaper", "wood", "slat", "tile", "stone", "brick", "concrete")
LOOK_SHAPES = ("straight", "left", "right", "rect", "round", "doors", "sliding", "mirror", "sink", "plain")
LOOK_MATERIALS = ("matte", "gloss", "wood", "cloth", "leather", "metal", "glass")
MAX_LOOK_PARTS = 60
COLOR = re.compile(r"#[0-9a-f]{6}")


def validate_look(look):
    """Вид мебели с фото: цвет, материал, форма, высота и детали в долях её размера."""
    bad = ValueError("Некорректный вид предмета")
    if not isinstance(look, dict) or set(look) - {"h", "shape", "color", "color2", "material", "parts"}: raise bad
    if "h" in look: number(look["h"], 0.001, 5)
    if "shape" in look and look["shape"] not in LOOK_SHAPES: raise bad
    if "material" in look and look["material"] not in LOOK_MATERIALS: raise bad
    for key in ("color", "color2"):
        if key in look and (not isinstance(look[key], str) or not COLOR.fullmatch(look[key])): raise bad
    parts = look.get("parts", [])
    if not isinstance(parts, list) or len(parts) > MAX_LOOK_PARTS: raise bad
    for part in parts:
        if not isinstance(part, dict) or set(part) - {"a"} != {"s", "x", "y", "z", "w", "h", "d", "c", "m"}: raise bad
        if part["s"] not in ("box", "cyl", "ball") or part["m"] not in LOOK_MATERIALS or part.get("a", "x") not in ("x", "z"): raise bad
        if not isinstance(part["c"], str) or not COLOR.fullmatch(part["c"]): raise bad
        for key in ("x", "z"): number(part[key], -1, 1)
        number(part["y"], 0, 1)
        for key in ("w", "h", "d"): number(part[key], 0.001, 1.01)


def fixture_domains(kind):
    """Чем вещь с чертежа бывает в Home Assistant."""
    if kind in PLAN_LIGHTS: return ("light", "switch")
    if kind in PLAN_COVERS: return ("cover",)
    if kind in PLAN_SENSORS: return ("binary_sensor", "sensor")
    if kind == "intercom": return ("camera",)
    return LINK_DOMAINS


def validate_fixture(fix):
    """Розетка, выключатель, свет, шторы, климат или датчик из проекта."""
    bad = ValueError("Некорректная инженерия на плане")
    if not isinstance(fix, dict) or set(fix) - {"type", "x", "y", "rot", "w", "d", "h", "name", "entity", "group", "smart", "more", "ports", "keys", "kind", "ip"}: raise bad
    if fix.get("type") not in PLAN_FIXTURES: raise bad
    more = fix.get("more", [])
    if not isinstance(more, list) or len(more) > 100: raise bad
    for body in [fix, *more]:
        if not isinstance(body, dict) or (body is not fix and set(body) - {"x", "y", "rot", "w"}): raise bad
        for key in ("x", "y"): number(body.get(key), 0, 200)
        number(body.get("rot", 0), 0, 360)
        if "w" in body: number(body["w"], 0.1, 20)
    if "d" in fix: number(fix["d"], 0.1, 6)
    if "h" in fix: number(fix["h"], 0, 6)
    if "name" in fix: text(fix["name"], 60)
    if "group" in fix: text(fix["group"], 12)
    for key in ("smart", "ip"):
        if key in fix and not isinstance(fix[key], bool): raise bad
    if "ports" in fix and (fix["type"] != "socket" or not isinstance(fix["ports"], str) or not re.fullmatch(r"[pult]{1,10}", fix["ports"])): raise bad
    if "kind" in fix and (fix["type"] != "switch" or fix["kind"] not in SWITCH_KINDS): raise bad
    if "keys" in fix:
        keys = fix["keys"]
        if fix["type"] != "switch" or not isinstance(keys, list) or not 1 <= len(keys) <= 6: raise bad
        for key in keys:
            if not isinstance(key, list) or len(key) > 20: raise bad
            for group in key: text(group, 12)
    if "entity" in fix and entity_id(fix["entity"], fixture_domains(fix["type"])) is None: raise bad


def validate_finish(finish):
    """Отделка комнаты с фото: пол, стены, потолок и отдельные стены по номерам."""
    bad = ValueError("Некорректная отделка комнаты")
    if not isinstance(finish, dict) or set(finish) - {"floor", "walls", "ceiling", "accents"}: raise bad

    def skin(value, kinds):
        if not isinstance(value, dict) or set(value) - {"m", "c"}: raise bad
        if "m" in value and value["m"] not in kinds: raise bad
        if "c" in value and (not isinstance(value["c"], str) or not COLOR.fullmatch(value["c"])): raise bad

    if "floor" in finish: skin(finish["floor"], FLOOR_FINISH)
    if "walls" in finish: skin(finish["walls"], WALL_FINISH)
    if "ceiling" in finish: skin(finish["ceiling"], ())
    accents = finish.get("accents", {})
    if not isinstance(accents, dict) or len(accents) > 60: raise bad
    for wall, value in accents.items():
        if not re.fullmatch(r"[1-9]\d?", str(wall)): raise bad
        skin(value, WALL_FINISH)


def validate_plan(plan):
    """Нарисованный план: этажи, комнаты в метрах, двери, окна, места устройств."""
    if plan is None:
        return
    bad = ValueError("Некорректный план")
    if not isinstance(plan, dict) or set(plan) - {"floors", "yard", "names"} or not isinstance(plan.get("yard", True), bool): raise bad
    names = plan.get("names", {})  # как устройства звались при сохранении: по имени узнают пропавшее
    if not isinstance(names, dict) or len(names) > 4000: raise bad
    for entity, name in names.items():
        text(entity, 255)
        text(name, 255)
    floors = plan.get("floors")
    if not isinstance(floors, list) or len(floors) > 10: raise bad
    for floor in floors:
        if not isinstance(floor, dict) or set(floor) - {"name", "rooms", "items", "devices", "fixtures"}: raise bad
        text(floor.get("name"), 100)
        rooms, items, devices = floor.get("rooms"), floor.get("items"), floor.get("devices")
        if not isinstance(rooms, list) or not isinstance(items, list) or not isinstance(devices, dict): raise bad
        if len(rooms) > 200 or len(items) > 500 or len(devices) > 2000: raise bad
        fixtures = floor.get("fixtures", [])
        if not isinstance(fixtures, list) or len(fixtures) > 1500: raise bad
        for fix in fixtures: validate_fixture(fix)
        for room in rooms:
            if not isinstance(room, dict) or set(room) - {"area_id", "name", "x", "y", "w", "h", "points", "kind", "id", "finish", "real"}: raise bad
            if "kind" in room and room["kind"] != "balcony": raise bad
            if "id" in room and (not isinstance(room["id"], str) or not re.fullmatch(r"[\w-]{4,40}", room["id"])): raise bad
            if "finish" in room: validate_finish(room["finish"])
            if "real" in room and room["real"] is not True: raise bad
            text(room.get("area_id"), 128, True)
            text(room.get("name", ""), 100, True)
            for key in ("x", "y", "w", "h"): number(room.get(key), 0, 200)
            if "points" in room:  # углы непрямоугольной комнаты
                points = room["points"]
                if not isinstance(points, list) or not 3 <= len(points) <= 60: raise bad
                for point in points:
                    if not isinstance(point, dict) or set(point) != {"x", "y"}: raise bad
                    for key in ("x", "y"): number(point[key], 0, 200)
        for item in items:
            if not isinstance(item, dict) or set(item) - {"type", "x", "y", "rot", "w", "d", "flip", "motor", "entity", "name", "look", "kind"}: raise bad
            if item.get("type") not in PLAN_ITEMS: raise bad
            for key in ("x", "y"): number(item.get(key), 0, 200)
            number(item.get("rot", 0), 0, 360)
            for key in ("w", "d"):
                if key in item: number(item[key], 0.1, 20)
            if item.get("flip", 0) not in (0, 1, 2, 3): raise bad
            if item["type"] in PLAN_FIXED and ("name" in item or "look" in item): raise bad
            if "kind" in item and item["kind"] not in PLAN_KINDS.get(item["type"], ()): raise bad
            if "name" in item: text(item["name"], 60)
            if "look" in item: validate_look(item["look"])
            if "motor" in item:  # привод есть только у дверей и окон
                if item["type"] not in ("door", "window") or item.get("kind") == "open" or entity_id(item["motor"], ("cover",)) is None: raise bad
            if "entity" in item:  # нарисованная техника, связанная с прибором
                if item["type"] not in PLAN_LINKED or entity_id(item["entity"], LINK_DOMAINS) is None: raise bad
        for entity, place in devices.items():
            text(entity, 255)
            if not isinstance(place, dict) or set(place) - {"x", "y", "rot", "model"}: raise bad
            if "model" in place and place["model"] not in PLAN_MODELS: raise bad
            number(place.get("rot", 0), 0, 360)
            for key in ("x", "y"): number(place.get(key), 0, 200)


def validate_scenes(value):
    """Сценарии планшета: list - выбранные (None - все scene.*), leave - «Я ухожу» и выключение по таймеру."""
    if not isinstance(value, dict) or set(value) - {"list", "leave"}: raise ValueError("Некорректные сценарии")
    if "leave" in value and not isinstance(value["leave"], bool): raise ValueError("Некорректные сценарии")
    chosen = value.get("list")
    if chosen is None: return
    if not isinstance(chosen, list) or len(chosen) > 60: raise ValueError("Слишком много сценариев")
    for item in chosen:
        if entity_id(item, SCENE_DOMAINS) is None: raise ValueError("Некорректный сценарий")


def validate_home_patch(patch, merge=False):
    if not isinstance(patch, dict) or set(patch) - {"name", "start_area", "ambient", "rooms", "doorstation", "plan", "scenes", "tariff"}:
        raise ValueError("Неизвестные настройки дома")
    if "name" in patch: text(patch["name"])
    if "start_area" in patch: text(patch["start_area"],128,True)
    if "doorstation" in patch: validate_doorstation(patch["doorstation"])
    if "plan" in patch: validate_plan(patch["plan"])
    if "scenes" in patch: validate_scenes(patch["scenes"])
    if "tariff" in patch and patch["tariff"] not in TARIFFS: raise ValueError("Неизвестный тариф")
    if "ambient" in patch:
        ambient=patch["ambient"]
        if not isinstance(ambient,dict) or set(ambient)-{"mode","timeout_sec","motion_entity","brightness_active","brightness_ambient"}: raise ValueError("Некорректный спящий режим")
        for key,value in ambient.items():
            if key=="mode" and value not in ("never","timeout","motion"): raise ValueError("Неизвестный режим")
            if key=="timeout_sec": number(value,15,3600)
            if key.startswith("brightness_"): number(value,1,100)
            if key=="motion_entity": text(value,255,True)
    if "rooms" not in patch: return
    rooms=patch["rooms"]
    if not isinstance(rooms,dict) or len(rooms)>2000: raise ValueError("Слишком много комнат")
    for area, room in rooms.items():
        text(area,128)
        if room is None: continue
        if not isinstance(room,dict) or set(room)-{"visible","order","exclude","include","roles","name","floor_name","group","entity_names","cover_directions","entity_icons","entity_zones","entity_tones","via","drives"}: raise ValueError("Некорректная комната")
        for key,value in room.items():
            if key in ("name","floor_name"): text(value,100,True)
            elif key=="group": text(value,60,True)
            elif key=="visible" and not isinstance(value,bool): raise ValueError("visible должен быть boolean")
            elif key=="order": number(value,0,100000)
            elif key in ("exclude","include"):
                # merge: {"add": [...], "remove": [...]} вместо всего списка
                if merge and isinstance(value,dict):
                    if set(value)-{"add","remove"}: raise ValueError("Некорректный список устройств")
                    parts=[value.get("add") or [],value.get("remove") or []]
                else: parts=[value]
                for part in parts:
                    if not isinstance(part,list) or len(part)>2000: raise ValueError("Некорректный список устройств")
                    for entity in part: text(entity,255)
            elif key in ("via","drives"):  # прибор -> ИК-пульт, датчик -> лампы, которые он включает
                if not isinstance(value,dict) or len(value)>2000: raise ValueError("Некорректные связи устройств")
                for entity,other in value.items():
                    text(entity,255)
                    if merge and other is None: continue
                    many=other if key=="drives" else [other]
                    if not isinstance(many,list) or not 1<=len(many)<=50: raise ValueError("Некорректные связи устройств")
                    for one in many:
                        if not isinstance(one,str) or len(one)>255 or not ENTITY_ID.match(one): raise ValueError("Некорректные связи устройств")
            elif key in ("roles","entity_names","cover_directions","entity_icons","entity_zones","entity_tones"):
                if not isinstance(value,dict) or len(value)>2000: raise ValueError("Некорректные параметры устройств")
                for entity,label in value.items():
                    text(entity,255)
                    if merge and label is None: continue  # merge: None удаляет ключ
                    text(label)
                    # зона: подпись карточки внутри комнаты, без пробелов по краям
                    if key=="entity_zones" and (len(label)>60 or not label.strip() or label!=label.strip()): raise ValueError("Некорректная зона")
                    if key=="entity_icons" and label not in ICON_IDS: raise ValueError("Неизвестная иконка")
                    if key=="cover_directions" and label not in ("center","left_to_right","right_to_left"): raise ValueError("Неизвестное направление шторы")
                    if key=="entity_tones" and not valid_tones(label): raise ValueError("Некорректный порядок цветов")
                    if key=="roles" and label not in DEVICE_ROLES: raise ValueError("Неизвестная роль устройства")
