/** 3D-вид по нарисованному плану: комнаты, проёмы, мебель, живые устройства и двор. */
import { kit, build, modelFor } from "./furniture.js";

const CDN = "https://cdn.jsdelivr.net/npm/three@0.160.0";

/** Библиотека из самой интеграции (планшету чужие адреса запрещены), иначе из CDN. */
async function loadThree() {
  try {
    const [t, o] = await Promise.all([import("./vendor/three.module.min.js"), import("./vendor/OrbitControls.js")]);
    return [t, o.OrbitControls];
  } catch {
    const [t, o] = await Promise.all([import(`${CDN}/+esm`), import(`${CDN}/examples/jsm/controls/OrbitControls.js/+esm`)]);
    return [t, o.OrbitControls];
  }
}
const CUT = 1.6;    // стены подрезаны, чтобы видеть комнаты сверху
const T = 0.12;     // толщина стены
const ON = ["on", "open", "playing", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"];
const OPENING = { door: 0.9, window: 1.2 };
const TOGGLE = ["light", "switch", "fan", "media_player", "cover", "valve", "climate"];

export async function mount3D(host, plan, floorIndex, api) {
  const [THREE, OrbitControls] = await loadThree();
  const tools = kit(THREE);
  const { mat, box, cyl, ball } = tools;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.style.display = "block";
  host.append(renderer.domElement);

  const floor = plan.floors[floorIndex];
  const basement = floor.name === "Подвал";
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161a26);
  scene.add(new THREE.HemisphereLight(0xcfdcff, 0x4a3c2e, 1.3));
  const sun = new THREE.DirectionalLight(0xffe9cc, 1.6);
  sun.position.set(-4, 14, 9); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18 });
  scene.add(sun, sun.target);
  const house = new THREE.Group();
  scene.add(house);

  // полы и свечение рисуются на лету: внешние картинки не нужны
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const canvas = (w, h, paint) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h; paint(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const shade = (hex, k) => "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();
  const floorTexture = (name, w, d) => {
    const n = name.toLowerCase();
    const wet = /сануз|ванн|туалет|душ|кухн|прихож|холл|корид|прачеч|bath|kitchen|hall/.test(n);
    const raw = /котельн|гараж|техн|склад|boiler|garage/.test(n);
    const t = canvas(512, 512, (g, s) => {
      if (raw) {
        g.fillStyle = "#8b8a88"; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 5000; i++) { g.fillStyle = shade(0x8b8a88, 0.75 + rnd() * 0.5); g.fillRect(rnd() * s, rnd() * s, 2, 2); }
      } else if (wet) {
        const base = /сануз|ванн|туалет|bath/.test(n) ? 0xb9cbd4 : 0xc6bfb3;
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = shade(base, 0.92 + rnd() * 0.14); g.fillRect(x * 128, y * 128, 128, 128); }
        g.fillStyle = shade(base, 0.62);
        for (let i = 0; i <= 4; i++) { g.fillRect(i * 128 - 2, 0, 4, s); g.fillRect(0, i * 128 - 2, s, 4); }
      } else {
        for (let row = 0; row < 12; row++) {
          let x = -rnd() * 200;
          while (x < s) {
            const len = 150 + rnd() * 190;
            g.fillStyle = shade(0xa9764a, 0.82 + rnd() * 0.3); g.fillRect(x, row * s / 12, len - 2, s / 12 - 2);
            x += len;
          }
        }
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // у скруглённой коробки координаты текстуры уже в метрах
    t.repeat.set(w > 0 ? 1 / 2.4 : 1, d > 0 ? 1 / 2.4 : 1); t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return new THREE.MeshStandardMaterial({ map: t, roughness: wet ? 0.35 : 0.65 });
  };

  const wallMat = mat(0xece7de, 0.9), cap = mat(0x2f3550, 0.8), frame = mat(0xf7f6f2, 0.4), steel = mat(0xb9bec6, 0.3, 0.8);
  const pane = new THREE.MeshStandardMaterial({ color: 0x9fd0ee, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3 });
  const doors = [], done = new Set();
  /** Участок стены вдоль оси от from до to, по высоте от y0 до y1. */
  const piece = (horizontal, at, from, to, y0, y1, material = wallMat, thick = T) => {
    if (to - from < 0.02) return null;
    const mid = (from + to) / 2, len = to - from;
    return box(house, horizontal ? len : thick, y1 - y0, horizontal ? thick : len, material,
      horizontal ? mid : at, y0, horizontal ? at : mid, 0);
  };
  const windowAt = (horizontal, at, from, to) => {
    piece(horizontal, at, from, to, 0, 0.7);
    piece(horizontal, at, from, to, 0.7, 0.74, frame, T + 0.08); // подоконник
    piece(horizontal, at, from, to, 1.44, 1.5, frame, 0.07);
    [from, (from + to) / 2 - 0.02, to - 0.04].forEach((p) => piece(horizontal, at, p, p + 0.04, 0.74, 1.44, frame, 0.07));
    piece(horizontal, at, from, to, 0.74, 1.44, pane, 0.015);
  };
  const bounds = new THREE.Box3();
  floor.rooms.forEach((r) => { bounds.expandByPoint(new THREE.Vector3(r.x, 0, r.y)); bounds.expandByPoint(new THREE.Vector3(r.x + r.w, CUT, r.y + r.h)); });
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, CUT, 6));
  const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());

  const doorAt = (horizontal, at, from, to) => {
    const width = to - from;
    [from - 0.04, to].forEach((p) => piece(horizontal, at, p, p + 0.04, 0, CUT, frame, T + 0.04));
    const pivot = new THREE.Group();
    pivot.position.set(horizontal ? from : at, 0, horizontal ? at : from);
    const closed = horizontal ? 0 : -Math.PI / 2;
    // створка открывается в сторону середины дома
    const inward = horizontal ? (center.z > at ? -1 : 1) : (center.x > at ? 1 : -1);
    const leaf = box(pivot, width, CUT - 0.05, 0.045, mat(0xf4f3ef, 0.45), width / 2, 0, 0, 0);
    [0.4, 0.85, 1.3].forEach((y) => box(pivot, width - 0.12, 0.012, 0.052, steel, width / 2, y, 0, 0));
    box(pivot, 0.13, 0.025, 0.1, steel, width - 0.14, 0.95, 0, 0.006);
    const door = { pivot, leaf, closed, opened: closed + inward * 1.6, open: false };
    pivot.rotation.y = closed;
    house.add(pivot); doors.push(door);
  };

  /** Стена комнаты: двери и окна вырезают в ней проёмы. */
  const wall = (horizontal, at, a, b) => {
    const holes = floor.items
      .filter((it) => OPENING[it.type] && ((it.rot || 0) % 180 === 0) === horizontal && Math.abs((horizontal ? it.y : it.x) - at) < 0.15)
      .map((it) => ({ it, c: horizontal ? it.x : it.y, w: OPENING[it.type] }))
      .filter((o) => o.c + o.w / 2 > a && o.c - o.w / 2 < b)
      .sort((p, q) => p.c - q.c);
    const solid = (from, to) => {
      piece(horizontal, at, from, to, 0, CUT);
      piece(horizontal, at, from, to, CUT, CUT + 0.02, cap, T + 0.005);
    };
    let pos = a - T / 2;
    for (const o of holes) {
      const from = Math.max(a, o.c - o.w / 2), to = Math.min(b, o.c + o.w / 2);
      solid(pos, from);
      // общая стена двух комнат проходится дважды: проём строим один раз
      if (!done.has(o.it)) { done.add(o.it); (o.it.type === "window" ? windowAt : doorAt)(horizontal, at, from, to); }
      pos = Math.max(pos, to);
    }
    solid(pos, b + T / 2);
  };

  for (const r of floor.rooms) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.1, r.h), floorTexture(api.roomName(r), 0, 0));
    slab.material.map.repeat.set(r.w / 2.4, r.h / 2.4);
    slab.position.set(r.x + r.w / 2, -0.05, r.y + r.h / 2); slab.receiveShadow = true;
    slab.userData.area = r.area_id;
    house.add(slab);
    wall(true, r.y, r.x, r.x + r.w); wall(true, r.y + r.h, r.x, r.x + r.w);
    wall(false, r.x, r.y, r.y + r.h); wall(false, r.x + r.w, r.y, r.y + r.h);
  }

  for (const it of floor.items) {
    if (OPENING[it.type]) continue;
    const group = new THREE.Group();
    group.position.set(it.x, 0, it.y);
    group.rotation.y = -THREE.MathUtils.degToRad(it.rot || 0);
    if (it.type === "stairs") {
      for (let i = 0; i < 9; i++) {
        const z = 1.2 - (i + 0.5) * 2.4 / 9;
        box(group, 1, (i + 1) * 0.16, 2.4 / 9, mat(0x5a4330, 0.7), 0, 0, z, 0);
        box(group, 1.04, 0.035, 2.4 / 9 + 0.03, mat(0xa9764a, 0.5), 0, (i + 1) * 0.16, z, 0);
        if (i % 2 === 0) cyl(group, 0.02, 0.02, 0.7, steel, -0.48, (i + 1) * 0.16, z);
      }
    } else group.add(build(THREE, tools, it.type).group);
    house.add(group);
  }

  /** Поворот прибора без заданного угла: спиной к ближайшей стене. */
  const roomAt = (p) => floor.rooms.find((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
  const faceIn = (p) => {
    const r = roomAt(p);
    if (!r) return 0;
    return [[p.y - r.y, 0], [r.y + r.h - p.y, 180], [p.x - r.x, 270], [r.x + r.w - p.x, 90]].sort((a, b) => a[0] - b[0])[0][1];
  };

  const label = (text) => {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 96;
    const g = c.getContext("2d");
    g.font = "500 40px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const w = Math.min(500, g.measureText(text).width + 36);
    g.fillStyle = "rgba(28,29,31,.85)"; g.beginPath();
    if (g.roundRect) g.roundRect(256 - w / 2, 18, w, 60, 30); else g.rect(256 - w / 2, 18, w, 60); // старые iPad
    g.fill();
    g.fillStyle = "#f4f3ed"; g.fillText(text, 256, 49, 480);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false }));
    sprite.scale.set(1.33, 0.25, 1); sprite.renderOrder = 2;
    return sprite;
  };
  const HEIGHT = { lamp: 1.95, ac: 1.75, tv: 1.55, fridge: 1.8, boiler: 1.75, curtain: 1.75, washer: 1.1, dryer: 1.1, dishwasher: 1.1, stove: 1.15, robot: 0.45 };

  const devices = Object.entries(floor.devices).map(([id, p]) => {
    const role = api.role(id);
    const model = modelFor(api.name(id), role);
    const { group, glow } = build(THREE, tools, model);
    group.position.set(p.x, 0, p.y);
    group.rotation.y = -THREE.MathUtils.degToRad(p.rot ?? faceIn(p));
    house.add(group);
    // свет лежит пятном на полу своей комнаты и поэтому не проходит сквозь стены
    let pool = null;
    const r = model === "lamp" && roomAt(p);
    if (r) {
      const k = 64;
      const map = canvas(Math.round(r.w * k), Math.round(r.h * k), (g, w, h) => {
        const x = (p.x - r.x) * k, y = (p.y - r.y) * k;
        const grad = g.createRadialGradient(x, y, 0, x, y, 3 * k);
        grad.addColorStop(0, "rgba(255,196,110,.7)"); grad.addColorStop(0.5, "rgba(255,180,90,.25)"); grad.addColorStop(1, "rgba(255,170,80,0)");
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
      });
      pool = new THREE.Mesh(new THREE.PlaneGeometry(r.w - T, r.h - T),
        new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(r.x + r.w / 2, 0.02, r.y + r.h / 2);
      house.add(pool);
    }
    const y = HEIGHT[model] ?? 0.85;
    return { id, role, model, group, glow, pool, y, x: p.x, z: p.y, tag: null, text: "" };
  });

  // двор у этажа, земля вокруг подвала
  const ground = new THREE.Mesh(new THREE.CircleGeometry(Math.max(size.x, size.z) * 1.6 + 4, 64), mat(basement ? 0x1d2030 : 0x35553a, 1));
  ground.rotation.x = -Math.PI / 2; ground.position.set(center.x, -0.11, center.z); ground.receiveShadow = true;
  house.add(ground);
  if (!basement) {
    const rx = size.x / 2 + 2.2, rz = size.z / 2 + 2.2;
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2 + rnd() * 0.2;
      const x = center.x + Math.cos(a) * rx * (1.1 + rnd() * 0.25), z = center.z + Math.sin(a) * rz * (1.1 + rnd() * 0.25);
      cyl(house, 0.07, 0.09, 0.5, mat(0x5a4330, 1), x, -0.1, z);
      const green = mat([0x2f6b42, 0x3b7a48, 0x28593a][i % 3], 1), s = 0.35 + rnd() * 0.25;
      ball(house, s, green, x, 0.4 + s * 0.6, z); ball(house, s * 0.7, green, x + s * 0.3, 0.4 + s * 1.3, z);
    }
  }

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center).setY(0); controls.maxPolarAngle = 1.4; controls.enableDamping = true;
  sun.target.position.copy(center); sun.position.add(center);

  // состояния берём из HA и обновляем по таймеру
  const refresh = () => {
    const states = api.hass()?.states || {};
    for (const d of devices) {
      const state = states[d.id]?.state;
      const on = ON.includes(state);
      d.glow.forEach((m) => { m.emissiveIntensity = on ? (d.model === "tv" ? 0.9 : 2.2) : 0; });
      if (d.pool) d.pool.visible = on;
      const sensor = d.role.startsWith("sensor_");
      const value = sensor && state ? `: ${state} ${states[d.id].attributes?.unit_of_measurement || ""}` : "";
      const text = api.name(d.id) + value + (state === "unavailable" ? " · нет связи" : "");
      const key = text + on;
      if (key !== d.text) {
        if (d.tag) { house.remove(d.tag); d.tag.material.map.dispose(); d.tag.material.dispose(); }
        d.tag = label(text); d.tag.position.set(d.x, d.y, d.z); d.tag.material.color.set(on ? 0xffe2ab : 0xffffff);
        house.add(d.tag); d.text = key;
      }
    }
  };
  refresh();
  const timer = setInterval(refresh, 500);

  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let start = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { start = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 6) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects([...devices.flatMap((d) => [d.group, d.tag]), ...doors.map((d) => d.leaf)].filter(Boolean), true)[0];
    if (!hit) { // мимо приборов и дверей: нажали на пол комнаты
      const floorHit = api.onRoom && ray.intersectObjects(house.children.filter((o) => o.userData.area))[0];
      if (floorHit) api.onRoom(floorHit.object.userData.area);
      return;
    }
    const door = doors.find((d) => d.leaf === hit.object);
    if (door) { door.open = !door.open; return; }
    let o = hit.object;
    let device = devices.find((d) => d.tag === o);
    for (; !device && o; o = o.parent) device = devices.find((d) => d.group === o);
    const domain = device?.id.split(".")[0];
    if (device && TOGGLE.includes(domain)) api.hass().callService(domain, "toggle", { entity_id: device.id });
  });

  let framed = false;
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    if (!framed) { // дом целиком в кадре при любых пропорциях окна
      framed = true;
      const radius = Math.hypot(size.x, size.z) / 2 + 0.6;
      const half = THREE.MathUtils.degToRad(camera.fov / 2);
      const dist = radius / Math.tan(Math.min(half, Math.atan(Math.tan(half) * camera.aspect))) * 0.95;
      camera.position.set(center.x + dist * 0.18, dist * 0.8, center.z + dist * 0.6);
      controls.update();
    }
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host); resize();
  renderer.setAnimationLoop(() => {
    for (const d of doors) d.pivot.rotation.y += ((d.open ? d.opened : d.closed) - d.pivot.rotation.y) * 0.15;
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    dispose() {
      renderer.setAnimationLoop(null);
      clearInterval(timer); observer.disconnect(); controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); });
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}
