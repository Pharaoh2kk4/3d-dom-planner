/**
 * 3D-дом по нарисованному плану. Один и тот же код в редакторе и на планшете.
 *
 * mount3D(host, plan, floorIndex, api, start):
 *   hass()          - {states, callService}
 *   name(id), role(id), roomName(room)
 *   can(id)         - можно ли управлять прибором отсюда (необязательно)
 *   compact()       - маленькое окно на главной: приборы нажимаются, комнаты не открываются
 *   onRoom(area_id) - открыть панель комнаты (кнопка «Управление»)
 *   onFloor(index, start) - нажали на лестницу или прошли по ней. start.alive - этаж уже на экране, надо только запомнить его номер,
 *                     иначе спросить show(index), а если он вернул false, передать start в mount3D нового этажа
 *   hold(id)        - прибор включается только удержанием секунду: ворота, входная дверь
 *   step(id, up), target(id) - температура кондиционера кнопками «−» и «+»
 *   margin()        - [сверху и снизу, по бокам]: сколько места занято кнопками вокруг дома
 *   tunable(id), onTune(id) - лампа с яркостью или цветом: на её карточке появляется кнопка настройки
 *   kelvin(id)      - оттенок лампы, которая меняет цвет щелчком: сама она его не сообщает
 *   onCamera(id)    - нажали на камеру
 *   door(), ringing(), onDoor() - домофон настроен, звонят, открыть его экран
 *   keep()          - прямоугольники кнопок вокруг дома: подписи под них не заезжают
 *   temp(room)      - температура в комнате; без этого берётся датчик с плана
 *   env()           - {time, sky}: время суток и погода вручную, без них берутся из Home Assistant
 *   onChange()      - вошли в комнату, вышли, начали или закончили прогулку
 *   edit            - правка в 3D, есть только в редакторе: см. edit3d.js
 *
 * start и set() - {mode, labels, clean, low, top, heat, walk}:
 *   mode   - какие метки: "all" (для редактора), "over", "light", "devices", "openings"
 *   labels - подписи в обзоре, clean - без меток совсем, low - низкие стены, top - вид сверху,
 *   heat   - комнаты закрашены цветом по температуре,
 *   only   - какие подписи внутри комнаты: "over" все, "light", "devices", "openings"
 *
 * Дверь или окно с полем motor (entity_id) всегда показывает положение привода из Home Assistant: чем бы его ни
 * подвинули - кнопкой, пультом или рукой. Касание створки двигает настоящий привод, как и кнопка над ней.
 * Двери и окна без мотора открываются только на картинке.
 */
// та же версия, что у этого файла: иначе после обновления браузер подсунет старые части из кэша
const VERSION = new URL(import.meta.url).search;
const { GLASS, HALL: hall, OPENING, TECH: tech, WALL: T, WET: wet, area, corners, doorSwing, edges, footprint, freeSpan, hardWalls, inside, isBalcony, nearWall, onRun, openingFor, panesOf, pushInside, roomAt, slidePanels, wallRuns } = await import(`./plan-geo.js${VERSION}`);

const H = 1.45;       // стены подрезаны, чтобы видеть комнаты сверху
const K = 1.65;       // во сколько раз они вырастают, когда зашли внутрь
const EYE = 1.5;
const LAMPS = 72;     // столько источников может светить на этаже одновременно: каждый спот и головка трека, окна и открытые двери
const ROOMS = 40;     // столько комнат на этаже знает свет
const DOOR_H = 1.38;
const GUARD = { sensor_leak: ["Вода!", "Сухо"], sensor_smoke: ["Тревога!", "Чисто"], sensor_motion: ["Есть движение", "Тихо"], sensor_contact: ["Открыто", "Закрыто"] };
const ON = ["on", "open", "opening", "playing", "paused", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"];
const TOGGLE = ["light", "switch", "fan", "media_player", "cover", "valve", "climate", "input_boolean"];
const OPEN_KEY = "bms-plan-open"; // что открыто руками: двери, окна, дверцы

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const CSS = `
.p3{position:absolute;inset:0;overflow:hidden;pointer-events:none;color:#f4f3ed;font-size:14px;line-height:1.25;-webkit-user-select:none;user-select:none}
.p3 .p3-pin{position:absolute;left:0;top:0;will-change:transform}
.p3 i{position:absolute;left:0;top:0;height:1px;transform-origin:0 0;background:#cba46899}
.p3 button,.p3 .p3-info{pointer-events:auto;font:inherit;color:inherit;margin:0;border:1px solid #ffffff24;background:#1d1f22e0;border-radius:14px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.p3 button{cursor:pointer;position:relative;overflow:hidden}
.p3 .p3-info{pointer-events:none}
.p3 svg{width:20px;height:20px;flex:none;color:#a9aaa6}
.p3 .p3-on svg{color:#ffe1a3}
.p3 .p3-on{border-color:#e0c79c8c;background:#3a3326e8}
.p3 .p3-alarm,.p3 .p3-alarm svg{color:#fff}
.p3 .p3-alarm{border-color:#ff8a7a;background:#b3261ef2;animation:p3-alarm 1.2s ease-in-out infinite alternate}
@keyframes p3-alarm{to{box-shadow:0 0 0 7px #ff5a4838}}
@media(prefers-reduced-motion:reduce){.p3 .p3-alarm{animation:none}}
.p3 .p3-room{padding:7px 13px;border-radius:99px;font-weight:600}
.p3 .p3-room b{color:#e0c79c}
@media(max-height:500px){.p3 .p3-room{padding:4px 9px;font-size:12px}}
.p3 .p3-dot{width:36px;height:36px;padding:0;justify-content:center;border-radius:50%}
.p3 .p3-card{padding:7px 13px 7px 9px;text-align:left;min-height:44px}
.p3 .p3-chip{padding:5px 11px 5px 8px;min-height:36px;border-radius:12px;font-size:13px}
.p3 .p3-chip svg{width:16px;height:16px}
.p3 .p3-wide{pointer-events:auto;display:flex;align-items:center;gap:2px;padding:3px;border:1px solid #ffffff24;border-radius:16px;background:#1d1f22e0}
.p3 .p3-wide button{border:0;background:none;min-height:44px;padding:4px 10px 4px 7px;text-align:left}
.p3 .p3-wide .p3-step{width:44px;justify-content:center;padding:0;font-size:20px;background:#ffffff14}
.p3 .p3-wide b{min-width:44px;text-align:center;font-size:17px;font-weight:600}
.p3 .p3-fill{position:absolute;inset:0 auto 0 0;width:0;height:auto;border-radius:14px;background:#e0c79c66}
.p3 .p3-holding .p3-fill{width:100%;transition:width .9s linear}
.p3 .p3-joy{position:absolute;left:24px;bottom:calc(24px + env(safe-area-inset-bottom,0px));width:132px;height:132px;border-radius:50%;background:#25252499;border:1px solid #e0c79c66;pointer-events:auto;touch-action:none}
.p3 .p3-joy u{position:absolute;left:39px;top:39px;width:54px;height:54px;border-radius:50%;background:#e0c79cd9}
.p3 .p3-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#fff;box-shadow:0 0 3px #000}
.p3 .p3-cross.p3-hot{background:#ffd58a;box-shadow:0 0 0 4px #ffd58a4d,0 0 3px #000}
.p3 .p3-aim,.p3 .p3-hint{position:absolute;left:50%;transform:translateX(-50%);padding:5px 11px;border-radius:10px;background:#1d1f22c4;font-size:13px;white-space:nowrap}
.p3 .p3-aim{top:calc(50% + 16px)}
.p3 .p3-hint{top:68px}
.p3 .p3-hint b{color:#e0c79c;font-weight:600}
.p3 .p3-hint.p3-quiet{opacity:.6}
.p3 .p3-tip{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);max-width:88%;text-align:center;padding:8px 14px;border-radius:12px;background:#1d1f22c4;font-size:13px;transition:opacity .4s}
@media (max-width:700px){.p3 .p3-tip.p3-up{bottom:calc(172px + env(safe-area-inset-bottom,0px))}}
.p3 [hidden]{display:none}
.p3 small{display:block;font-size:12px;opacity:.68}
.p3 .p3-head{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:center;max-width:94%}
.p3 .p3-head span{font-size:18px;font-weight:600;text-shadow:0 1px 8px #000c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px}
.p3 .p3-head button{padding:9px 14px;min-height:44px}
.p3 .p3-head em{font-style:normal}
@media (max-width:520px){.p3 .p3-head em{display:none}}
.p3 .p3-veil{position:absolute;inset:0;width:100%;height:100%;transition:opacity .5s;animation:p3-veil 1.6s linear both}
@keyframes p3-veil{to{transform:scale(1.07)}}
@media(prefers-reduced-motion:reduce){.p3 .p3-veil{animation:none}}
.p3 .p3-wait{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);opacity:.75}
`;

// ---------- общее для всех показов: библиотека, материалы, видеокарта ----------
let studio = null;

async function loadStudio() {
  const [THREE, orbit, rounded, style, furniture, icons, brushes, outside, fixes, hands] = await Promise.all([
    import("./vendor/three.module.min.js"), import("./vendor/OrbitControls.js"), import("./vendor/RoundedBoxGeometry.js"),
    import(`./house-style.js${VERSION}`), import(`./furniture.js${VERSION}`), import(`./icons3d.js${VERSION}`),
    import(`./town-kit.js${VERSION}`), import(`./around.js${VERSION}`), import(`./fix3d.js${VERSION}`), import(`./edit3d.js${VERSION}`),
  ]);
  const S = style.houseStyle(THREE, rounded.RoundedBoxGeometry, { aniso: 8 });
  return { THREE, OrbitControls: orbit.OrbitControls, S, furniture, k: furniture.kit(THREE, S), ICONS: icons.ICONS, iconFor: icons.iconFor, lights: lampSet(THREE), town: brushes.townKit({ THREE, S, lampShader }), surround: outside.surround, engineering: fixes.engineering, editing: hands.editing, gpu: null, idle: 0 };
}

/** Лампы считаем сами: список горящих плюс карта «какая комната в этой точке». У каждого этажа набор свой, перед кадром он передаётся материалам. */
function lampSet(THREE) {
  return {
    lampPos: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },   // x, y, z, номер комнаты (0 - улица)
    lampColor: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, // цвет, дальность
    lampAxis: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) },  // половина длины, если светит линия, и 1, если светит вниз конусом
    lampCount: { value: 0 }, roomMap: { value: null }, roomArea: { value: new THREE.Vector4(0, 0, 1, 1) },
    roomLight: { value: Array.from({ length: ROOMS }, () => new THREE.Vector4(0, 0, 0, 1)) }, // отсвет ламп от стен и сколько в комнате уличного света, 0..1
    sunIn: { value: 1 }, skyEnv: { value: 1 }, // солнце: 1 - его держат стены и потолок, 0 - дом открыт сверху; отражения неба по времени суток
  };
}

const LAMP_HEAD = `
uniform vec4 lampPos[${LAMPS}];
uniform vec4 lampColor[${LAMPS}];
uniform vec4 lampAxis[${LAMPS}];
uniform int lampCount;
uniform sampler2D roomMap;
uniform vec4 roomLight[${ROOMS}];
uniform float sunIn;
uniform float skyEnv;
uniform vec4 roomArea;
`;
/** Свет лампы виден только там, где комната на карте совпала с комнатой лампы: сквозь стены он не идёт. */
const LAMP_BODY = `
vec3 lampAt=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
vec2 lampUv=(lampAt.xz-roomArea.xy)/roomArea.zw;
float lampRoom=lampUv.x<0.||lampUv.y<0.||lampUv.x>1.||lampUv.y>1.?0.:floor(texture2D(roomMap,lampUv).r*255.+.5);
vec4 roomHas=roomLight[int(min(lampRoom,${ROOMS - 1}.))];
{ float sunHere=mix(roomHas.a,1.,sunIn);reflectedLight.directDiffuse*=sunHere;reflectedLight.directSpecular*=sunHere; }
if(lampCount>0){
  IncidentLight lampLight;lampLight.visible=true;
  float lampRough=material.roughness;material.roughness=max(lampRough,.46); // лампа не точка: блик от неё мягкий, а не второй фонарик на стене
  for(int i=0;i<${LAMPS};i++){
    if(i>=lampCount)break;
    if(abs(lampPos[i].w-lampRoom)>.5)continue;
    vec3 lampHalf=lampAxis[i].xyz,lampFrom=lampPos[i].xyz;
    if(dot(lampHalf,lampHalf)>0.)lampFrom+=lampHalf*clamp(dot(lampAt-lampFrom,lampHalf)/dot(lampHalf,lampHalf),-1.,1.);
    vec3 lampRay=(viewMatrix*vec4(lampFrom,1.)).xyz-geometryPosition;
    float lampDist=max(length(lampRay),.01);
    float lampFade=pow(clamp(1.-pow(lampDist/lampColor[i].w,4.),0.,1.),2.)/max(pow(lampDist,1.5),.12);
    if(lampAxis[i].w>.5)lampFade*=mix(.12,1.,smoothstep(.3,.86,(lampFrom.y-lampAt.y)/lampDist));
    if(lampFade<=0.)continue;
    lampLight.direction=lampRay/lampDist;lampLight.color=lampColor[i].rgb*lampFade;
    RE_Direct(lampLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }
  material.roughness=lampRough;
}
`;
/** Свет неба в комнате: столько, сколько пустили окна, шторы и открытые двери. */
const ROOM_BODY = `
#if defined(RE_IndirectDiffuse)
  irradiance=irradiance*roomHas.a+roomHas.rgb;iblIrradiance*=roomHas.a*skyEnv;
#endif
#if defined(RE_IndirectSpecular)
  { float shine=min(1.,roomHas.a*skyEnv+dot(roomHas.rgb,vec3(.5)));radiance*=shine;clearcoatRadiance*=shine; }
#endif
`;
function lampShader(shader) {
  Object.assign(shader.uniforms, studio.lights);
  shader.fragmentShader = LAMP_HEAD + shader.fragmentShader.replace("#include <lights_fragment_begin>", "#include <lights_fragment_begin>\n" + LAMP_BODY).replace("#include <lights_fragment_end>", ROOM_BODY + "#include <lights_fragment_end>");
}

/** Видеокарта одна на всё время: этажи переключаются без новой сборки. Через минуту простоя освобождается. */
function acquireGpu() {
  clearTimeout(studio.idle);
  if (studio.gpu) return studio.gpu;
  const { THREE } = studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.style.cssText = "display:block;touch-action:none;outline:none";
  // отражения: светлая комната с парой окон, нужна только металлу и глянцу
  const room = new THREE.Scene(), panel = (w, h, x, y, z, v) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v * 0.97, v * 0.9), side: THREE.DoubleSide }));
    o.position.set(x, y, z); o.lookAt(0, 0, 0); room.add(o);
  };
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x8d8a84, side: THREE.BackSide })));
  panel(6, 4, -8, 2, -5, 9); panel(5, 4, 8, 3, 4, 7); panel(7, 5, 0, 5.8, 0, 5); panel(4, 3, 3, 1, 9, 5);
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose(); room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return (studio.gpu = { renderer, env });
}
function releaseGpu() {
  clearTimeout(studio.idle);
  studio.idle = setTimeout(() => {
    const { renderer, env } = studio.gpu || {};
    studio.gpu = null; env?.dispose(); renderer?.dispose(); renderer?.forceContextLoss();
  }, 60000);
}

const memory = {
  all() { try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || {}; } catch { return {}; } },
  get(key, fallback) { return this.all()[key] ?? fallback; },
  set(key, value) { try { localStorage.setItem(OPEN_KEY, JSON.stringify({ ...this.all(), [key]: value })); } catch { /* хранилище закрыто */ } },
};

const DAY = {
  dawn: { lamp: 0.6, bg: 0xc98f86, hs: 0xffd2c0, hg: 0x3a3340, h: 0.7, sc: 0xffb27a, s: 1.3, pos: [-16, 5, 5], ex: 0.95 },
  day: { lamp: 0.25, bg: 0x9cc4ea, hs: 0xdbeaff, hg: 0x6b7a55, h: 0.7, sc: 0xfff1dc, s: 1.4, pos: [-6, 16, 8], ex: 1 },
  dusk: { lamp: 0.65, bg: 0x6b4a72, hs: 0xffb49a, hg: 0x2a2440, h: 0.55, sc: 0xff8a4a, s: 1.1, pos: [16, 4, 6], ex: 0.9 },
  night: { lamp: 1.3, bg: 0x121a2b, hs: 0x8fa8e0, hg: 0x1c2418, h: 0.3, sc: 0xb4c8ff, s: 0.6, pos: [-8, 16, 9], ex: 0.8 },
};
/** Время суток по солнцу из Home Assistant, без него по часам. */
function dayPart(states, env) {
  if (DAY[env?.time]) return env.time;
  const sun = states["sun.sun"]?.attributes;
  if (sun?.elevation != null) return sun.elevation > 7 ? "day" : sun.elevation > -5 ? (sun.rising ? "dawn" : "dusk") : "night";
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h >= 7 && h < 8.7 ? "dawn" : h >= 8.7 && h < 16.3 ? "day" : h >= 16.3 && h < 17.8 ? "dusk" : "night";
}
/** Что на улице: насколько тучи закрыли небо, 0..1, и что идёт, "rain" или "snow". */
let weather = { id: null, at: -1e9 };
function outdoors(states, env) {
  if (env?.sky && env.sky !== "forecast") return { cloudy: { clear: 0, cloud: 0.65 }[env.sky] ?? 0.8, falls: ["rain", "snow"].includes(env.sky) ? env.sky : "" };
  if (!states[weather.id] && performance.now() - weather.at > 60000) weather = { id: Object.keys(states).find((id) => id.startsWith("weather.")), at: performance.now() };
  const w = states[weather.id] && weather.id;
  const s = w ? String(states[w].state) : "";
  return { cloudy: /rain|pour|light|hail|snow|fog/.test(s) ? 0.8 : s === "cloudy" ? 0.65 : s === "partlycloudy" ? 0.25 : 0, falls: /snow/.test(s) ? "snow" : /rain|pour|hail/.test(s) ? "rain" : "" };
}
const strolls = new Map(); // где остановились на прогулке, по этажам

const POWER = { spots: 4.6, lamp: 3.6, track: 2.4, strip: 0.8, sconce: 1.1, floorlamp: 1.6, flood: 5, stairlight: 0.5, tv: 1.3 };
const GLOW = { spots: 0.2, lamp: 0.2, track: 0.1, strip: 0.03, sconce: 0.05, floorlamp: 0.08 };


/** Картинка одного предмета для редактора: та же модель и те же материалы, что и в доме. */
export async function snapshot(it, w = 540, h = 340) {
  studio ||= await loadStudio();
  const { THREE, k, furniture, S, lights } = studio, { renderer, env } = acquireGpu(), scene = new THREE.Scene(), base = furniture.sizeLimits(it.type);
  if (renderer.domElement.parentNode) { return null; } // видеокарту сейчас занимает 3D-дом
  const b = furniture.build(k, it.type, it), g = b.group, floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.95 }));
  if (!b.exact && !it.raw) g.scale.set((it.w || base.w0) / (b.width || base.w0), (it.look?.h || base.h0) / base.h0, (it.d || base.d0) / base.d0); if (b.wall) { b.wall.position.z = -(it.d || base.d0) / 2; g.add(b.wall); }
  S.bake(g); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(g, floor); scene.background = new THREE.Color(0x23262c); scene.environment = env;
  const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2, sun = new THREE.DirectionalLight(0xfff2e0, 2.6), camera = new THREE.PerspectiveCamera(28, w / h, 0.05, 100);
  sun.position.set(c.x + r * 2, c.y + r * 3.4, c.z + r * 2.4); sun.target.position.copy(c); sun.castShadow = true; sun.shadow.mapSize.setScalar(1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -r * 1.5, right: r * 1.5, top: r * 1.5, bottom: -r * 1.5, near: 0.01, far: r * 9 }); scene.add(sun, sun.target, new THREE.HemisphereLight(0xffffff, 0x55504a, 1.5));
  scene.traverse((o) => { const m = o.material; if (m?.isMeshStandardMaterial && m.onBeforeCompile !== lampShader) { m.onBeforeCompile = lampShader; m.needsUpdate = true; } }); lights.lampCount.value = 0; lights.roomLight.value.forEach((v) => v.set(0, 0, 0, 1)); lights.sunIn.value = lights.skyEnv.value = 1;
  camera.position.copy(c).add(new THREE.Vector3(0.55, 0.52, 1).normalize().multiplyScalar(r / Math.sin(14 * Math.PI / 180) * 1.02)); camera.lookAt(c);
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.toneMappingExposure = 1; renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL("image/jpeg", 0.9);
  scene.traverse((o) => { o.geometry?.dispose(); if (o.isLight) o.dispose?.(); if (o.material && !k.shared(o.material)) o.material.dispose(); }); releaseGpu();
  return url;
}

export async function mount3D(host, plan, floorIndex, api, start = {}) {
  // kin - общее для этажей, которые на экране вместе: первый этаж и подвал соединены настоящей лестницей.
  // kin.now - этаж, на котором мы сейчас; второй рисуется в проёме и ждёт, когда по лестнице перейдут на него
  const kin = { all: [], now: null, last: performance.now() };
  await storey(host, plan, floorIndex, api, start, kin);
  return {
    dispose() { kin.dead = true; kin.all.forEach((s) => s.release()); },
    enterRoom: (i, id) => kin.now.enterRoom(i, id), exitRoom: () => kin.now.exitRoom(), walk: () => kin.now.walk(), set: (next) => kin.now.set(next), tell: (...a) => kin.now.tell(...a),
    /** Показать другой этаж без новой постройки. false - он ещё не построен. */
    show: (i) => kin.now.show(i),
    get room() { return kin.now.room; }, get walking() { return kin.now.walking; }, get only() { return kin.now.only; }, get warmth() { return kin.now.warmth; }, get motors() { return kin.now.motors; }, eye: () => kin.now.eye(), mark: () => kin.now.mark(), get scenic() { return kin.now.scenic; }, get _() { return { ...kin.now._, kin }; },
  };
}

async function storey(host, plan, floorIndex, api, start, kin) {
  const lead = !kin.ui, ui = kin.ui ||= document.createElement("div");
  if (lead) {
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    ui.className = "p3"; ui.innerHTML = `<style>${CSS}</style><div class="p3-wait">Строим дом</div>`;
    if (start.veil) { ui.querySelector(".p3-wait").hidden = true; ui.append(start.veil); } // идём по лестнице: пока строится этаж, на экране последний кадр прежнего
    host.append(ui);
    await new Promise((f) => setTimeout(f, 30)); // даём показать надпись до тяжёлой работы
  }
  let aside = !lead, mate = null; // aside - на экране, но мы сейчас на другом этаже; mate - этаж по ту сторону лестницы
  studio ||= await loadStudio();
  const { THREE, OrbitControls, S, k, furniture, ICONS, lights: worn } = studio, lights = lampSet(THREE);
  const { M } = S, { renderer, env } = acquireGpu(), canvas = renderer.domElement;
  const { bar, cyl, ball, mat } = k;

  const floor = plan.floors[floorIndex], cellar = floor.name === "Подвал", rooms = floor.rooms.map((r, i) => { const hard = isBalcony(r) && hardWalls(floor.rooms, i); return hard?.length ? { ...r, hard } : r; });
  const modelAt = (id, p) => furniture.modelOf(p, api.name(id), api.role(id) || "other");
  const names = rooms.map((r) => api.roomName(r) || ""), polys = rooms.map(corners), runs = wallRuns(rooms, floor.items);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const scene = new THREE.Scene(); scene.environment = env; scene.background = new THREE.Color(0x121a2b);
  const house = new THREE.Group(), walls = new THREE.Group(); // walls растёт по высоте, когда зашли в комнату
  house.add(walls); scene.add(house);
  const owned = new Set(); // материалы этого показа: их надо освободить
  const own = (m) => (owned.add(m), m);

  // габариты этажа
  const all = polys.flat(), low = { x: Math.min(...all.map((p) => p.x)), y: Math.min(...all.map((p) => p.y)) }, high = { x: Math.max(...all.map((p) => p.x)), y: Math.max(...all.map((p) => p.y)) };
  if (!all.length) { low.x = low.y = 0; high.x = 8; high.y = 6; }
  let plot = null; // двор до забора: дальше тротуара на прогулке не уйти
  const parkedAt = []; // где во дворе стоят машины
  const mid = { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 }, span = Math.max(high.x - low.x, high.y - low.y);

  // ---------- карта комнат ----------
  {
    const pad = 1, cell = Math.max(0.04, (span + 2 * pad) / 700), w = Math.ceil((high.x - low.x + 2 * pad) / cell), h = Math.ceil((high.y - low.y + 2 * pad) / cell), data = new Uint8Array(w * h);
    polys.forEach((p, i) => {
      const x1 = Math.min(...p.map((a) => a.x)), x2 = Math.max(...p.map((a) => a.x)), y1 = Math.min(...p.map((a) => a.y)), y2 = Math.max(...p.map((a) => a.y));
      for (let y = Math.max(0, Math.floor((y1 - low.y + pad) / cell)); y < Math.min(h, (y2 - low.y + pad) / cell); y++) for (let x = Math.max(0, Math.floor((x1 - low.x + pad) / cell)); x < Math.min(w, (x2 - low.x + pad) / cell); x++) {
        if (inside(p, low.x - pad + (x + 0.5) * cell, low.y - pad + (y + 0.5) * cell)) data[y * w + x] = i + 1;
      }
    });
    const map = new THREE.DataTexture(data, w, h, THREE.RedFormat); map.unpackAlignment = 1; map.needsUpdate = true;
    lights.roomMap.value = own(map); lights.roomArea.value.set(low.x - pad, low.y - pad, w * cell, h * cell); lights.lampCount.value = 0;
  }

  // ---------- нажатия и движение ----------
  let dirty = true, moving = 0;
  const stir = () => { dirty = true; moving = Math.max(moving, 2); };
  const clickable = [], anims = [], roomOnly = [], flats = [], motors = [], barriers = [], bulky = [], trees = [], movers = [], courts = []; const lofty = () => !!town?.flat; // courts - двор: забор, ворота, дорожки, машина; когда квартира на этаже (lofty), его нет. Остальное: barriers и bulky - стены и вещи, сквозь которые на прогулке не пройти; trees - деревья, фонари и кашпо во дворе; movers - всё, что открывается
  const ghost = own(new THREE.MeshBasicMaterial({ visible: false }));
  const zone = (parent, w, h, d, x, y, z, action, data = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ghost); m.position.set(x, y, z); Object.assign(m.userData, { action, ...data }); parent.add(m); clickable.push(m); return m;
  };
  /** Ведёт значение к цели как пружина с доводчиком: плавно трогается, плавно встаёт, без рывка меняет цель на ходу. speed - число или функция, 0 - мягко притормозить. Кадры рисуются, только пока что-то движется. */
  const animate = (read, write, target, speed = 9) => {
    let v = 0; write(target()); anims.push((dt) => {
      const a = read(), b = target(), w = typeof speed === "function" ? speed() : speed;
      if (!w) { v *= Math.exp(-dt * 16); if (Math.abs(v) > 0.001) write(a + v * dt); return true; }
      if (Math.abs(a - b) < 0.002 && Math.abs(v) < 0.02) { v = 0; if (a !== b) { write(b); return true; } return false; }
      const off = a - b, c = v + w * off, e = Math.exp(-w * dt); write(b + (off + c * dt) * e); v = (v - w * c * dt) * e; return true;
    });
  };
  /** Створка ждёт, пока человек на прогулке отойдёт с её дороги. */
  const waits = (m, speed) => () => (m.held && walking && !aside && !me.s ? 0 : speed());
  const flat = (o) => { o.userData.flat = 1; flats.push(o); return o; }; // не тянется вместе со стенами

  // ---------- полы и лестницы ----------
  const shapeOf = (pts, holes = []) => {
    const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.y)));
    s.holes = holes.map((h) => new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.y)))); return s;
  };
  const sheet = (pts, holes, m, y, parent = house) => {
    const geo = new THREE.ShapeGeometry(shapeOf(pts, holes)); geo.rotateX(-Math.PI / 2); S.fit(geo, m, [0, 0, 0]);
    const o = new THREE.Mesh(geo, m); o.position.y = y; o.receiveShadow = !!m.isMeshStandardMaterial; parent.add(o); return o;
  };
  const turnOf = (it) => -THREE.MathUtils.degToRad(it.rot || 0);
  const local = (it, x, z) => { const a = THREE.MathUtils.degToRad(it.rot || 0), c = Math.cos(a), s = Math.sin(a); return { x: it.x + x * c - z * s, y: it.y + x * s + z * c }; };
  // верх марша всегда со стороны +z: один и тот же марш сходится на обоих этажах
  const above = floorIndex < plan.floors.length - 1, below = floorIndex > 0;
  const RISE = H * 1.02 * K, wells3 = []; // сколько между этажами, когда стены в полный рост
  const stairs = floor.items.filter((it) => it.type === "stairs").map((it) => ({ ...it, ...pushInside(rooms, it, 1.04 * (it.w || 1), it.d || 2.4) })).map((it) => ({ it, up: above || !below, to: above ? floorIndex + 1 : below ? floorIndex - 1 : null,
    hole: footprint(it, 1.04 * (it.w || 1), it.d || 2.4) }));
  const wells = stairs.filter((s) => !s.up).map((s) => s.hole), shafts = stairs.filter((s) => s.up).map((s) => s.hole);
  const within = (poly) => (hole) => hole.every((p) => inside(poly, p.x, p.y));
  polys.forEach((p, i) => sheet(p, wells.filter(within(p)), rooms[i].finish?.floor ? S.finish("floor", rooms[i].finish.floor, S.floorFor(names[i])) : isBalcony(rooms[i]) ? M.paving : M[S.floorFor(names[i])], 0));

  const stairGlow = own(new THREE.MeshBasicMaterial({ color: 0xffe0b0 }));
  for (const s of stairs) {
    const g = new THREE.Group(); g.position.set(s.it.x, 0, s.it.y); g.rotation.y = turnOf(s.it); g.scale.set(s.it.w || 1, 1, (s.it.d || 2.4) / 2.4);
    const strip = (w, y, z, into = g) => { const o = bar(into, w, 0.012, 0.02, stairGlow, 0, y, z); o.castShadow = o.receiveShadow = false; };
    if (s.up) {
      walls.add(g); const n = 9, run = 2.4 / n, rise = H / n * 1.02;
      for (let i = 0; i < n; i++) { const z = -1.2 + run * (i + 0.5), y = rise * (i + 1); bar(g, 0.98, y - 0.04, run, M.plaster, 0, 0, z); S.tread(g, 1.02, run, 0, y, z, -1); strip(0.9, y - 0.058, z - run / 2 - 0.02); }
      g.add(S.railing([0, 2, 4, 6, 8].map((i) => [-0.5, rise * (i + 1), -1.2 + run * (i + 0.5)]), { h: 0.58 }));
      // шахта над проёмом потолка: снизу видно светлую стену, а не пустоту
      const top = new THREE.Group(); top.visible = false; roomOnly.push(top); g.add(top);
      const rim = [[1.1, 0.04, 0, -1.22], [1.1, 0.04, 0, 1.22], [0.04, 2.44, -0.54, 0], [0.04, 2.44, 0.54, 0]];
      rim.forEach(([w, d, x, z]) => bar(top, w, 1.1, d, M.plaster, x, H, z)); bar(top, 1.1, 0.03, 2.44, M.plaster, 0, H + 1.1, 0);
      // этаж над нами построен: вместо шахты в проёме видно его, остаётся торец перекрытия
      const collar = new THREE.Group(); collar.visible = false; g.add(collar); rim.forEach(([w, d, x, z]) => bar(collar, w, H * 1.02 + 0.002 - (H - 0.09), d, M.plaster, x, H - 0.09, z)); Object.assign(s, { shaft: top, collar });
    } else {
      house.add(g); wells3.push(g); const n = 10, run = 2.4 / n, drop = 0.155, depth = 1.62, pit = s.pit = new THREE.Group(); g.add(pit); // pit - нарисованный спуск: пока подвал не построен и в обзоре сверху
      bar(pit, 1.04, 0.05, 2.4, M.terrazzo, 0, -depth - 0.05, 0); [-0.545, 0.545].forEach((x) => bar(pit, 0.05, depth, 2.45, M.plaster, x, -depth - 0.01, 0)); bar(pit, 1.14, depth, 0.05, M.plaster, 0, -depth - 0.01, -1.225); bar(pit, 1.14, depth, 0.05, M.plaster, 0, -depth - 0.01, 1.225);
      for (let i = 0; i < n; i++) { const z = 1.2 - run * (i + 0.5), y = -drop * (i + 1); bar(pit, 1.02, depth + y - 0.04, run, M.plaster, 0, -depth, z); S.tread(pit, 1.04, run, 0, y + 0.004, z, -1); strip(0.9, y + 0.006, z + run / 2 - 0.04, pit); }
      g.add(S.railing([[-0.6, 0, 1.2], [-0.6, 0, 0], [-0.6, 0, -1.27], [0.6, 0, -1.27], [0.6, 0, 0], [0.6, 0, 1.2]], { h: 0.72 }));
    }
    s.zone = zone(g, 1.1, 1.5, 2.4, 0, s.up ? 0.75 : 0, 0, () => (walking ? ride(s) : climb(s)), { travel: true, say: () => (s.to == null ? "" : s.up ? "Наверх" : "Вниз") });
  }

  // ---------- стены, двери, окна ----------
  const capMat = own(M.graphite.clone()), threadMat = own(M.brass.clone()); // верх стен лампы не освещают
  capMat.userData.plain = threadMat.userData.plain = true;
  const openings = [], windows = [], spills = [], fronts = [], swings = [];
  const roomOf = (p) => roomAt(rooms, p.x, p.y), airy = (i) => i < 0 || isBalcony(rooms[i]); // airy - улица или балкон: оттуда идёт дневной свет

  /** Привод двери или окна, если он назначен в редакторе. */
  const motorOf = (h, run, sides, name) => {
    if (!h.it.motor) return null;
    const p = onRun(run, h.t), m = { id: h.it.motor, role: "cover", motor: true, title: name, name, rooms: sides, room: sides.find((i) => i >= 0) ?? -1, at: V3(p.x, 0.95, p.y), high: true, live: [], position: 0, on: false, bright: 1 }; motors.push(m); return m;
  };
  /** Моторы сообщают положение раз в секунду или две. Между сообщениями ведём створку дальше с той же скоростью, чтобы она ехала, а не прыгала ступеньками. */
  const flow = (d) => clamp((d.position ?? 0) + (d.pace ? d.pace * Math.min((performance.now() - d.heard) / 1000, d.gap * 1.15) : 0), 0, 100);
  const hear = (d, state, was) => {
    const now = performance.now(), gap = (now - (d.heard || now)) / 1000; if (state !== "opening" && state !== "closing") { d.pace = d.heard = 0; return; }
    if (!d.heard) { d.heard = now; d.pace = 0; } else if (d.position !== was && gap > 0.05) { d.pace = gap < 5 ? (d.position - was) / gap : 0; d.gap = gap; d.heard = now; }
  };
  const partOf = (o, motor) => (motor && o.part < 1.001 ? clamp(flow(motor) / 100, 0.12, 1) : o.part ?? 1);
  /** Створка с мотором идёт за положением привода, своего состояния у неё нет. */
  const follow = (motor, o, wide) => {
    motor.open = (on) => {
      o.open = on ? wide : wide === true ? false : 0; o.part = on ? clamp(motor.position / 100, 0.12, 1) : 1;
    };
  };
  /** Коснулись створки: двигаем настоящий привод, состояние вернётся из Home Assistant. Вход и ворота в обзоре открываем со второго касания: их легко задеть, пока крутишь дом. */
  const push = (motor) => {
    if (motor.street && !motor.on && !motor.lost && can(motor) && !indoor() && !(performance.now() - motor.asked < 4000)) { motor.asked = performance.now(); return tell(`${motor.name}: нажмите ещё раз, чтобы открыть`, 4000); }
    motor.asked = -1e9; tip.style.opacity = 0; tap(motor, true);
  };
  /** Без мотора: за датчиком открытия створка идёт сама, а если нет и его, это только рисунок. */
  let told = false;
  const byHand = (o, title, turn) => () => {
    if (o.sensor) return tell(`${title}: ${o.sensor.lost ? "датчик не на связи" : o.open ? "открыто" : "закрыто"}. Мотора нет, положение показывает датчик`, 4000);
    turn(); if (!told) { told = true; tell(`${title}: мотора и датчика нет, меняется только картинка`, 4000); }
  };
  const pace = (motor) => () => (motor ? 3.4 : 8); // мотор тянет плавно, рука быстрее
  /** Коробочка привода: над дверью или на верхней раме окна. Огонёк горит, пока открыто. */
  const drive = (parent, w, depth, x, y, z, motor) => {
    const o = flat(new THREE.Group()), light = own(new THREE.MeshBasicMaterial({ color: 0x4a4740, toneMapped: false })); o.position.set(x, y, z); parent.add(o);
    bar(o, w, 0.075, depth, M.graphite, 0, 0, 0, 0.014); bar(o, w * 0.92, 0.008, depth + 0.006, M.brass, 0, 0.012, 0, 0.002);
    for (const s of [1, -1]) bar(o, 0.03, 0.01, 0.004, light, w / 2 - 0.05, 0.045, s * depth / 2, 0.002);
    motor.live.push((on) => { light.color.set(on ? 0xffc873 : 0x4a4740); }); return o;
  };
  /** Перемычка над проёмом: видна, только когда зашли внутрь. */
  const lintelOver = (box, w) => {
    const o = new THREE.Group(); o.visible = false; roomOnly.push(o); box.add(o);
    bar(o, w + 0.02, H - DOOR_H, T, M.plaster, 0, DOOR_H).userData.wall = true; bar(o, w + 0.02, 0.05, T + 0.02, capMat, 0, H);
  };
  /** Свет соседней комнаты на полу за проёмом. */
  const share = (run, c, w, door) => door.sides.forEach((a, i) => { const b = door.sides[1 - i], s = i === 0 ? -1 : 1; if (a >= 0) spill(run, c, s, w * 0.95, 1.1, () => (door.open || door.glass ? glowOf(a) - (b >= 0 ? glowOf(b) : 0) : 0)); });
  const gate = (run, a, b, door) => barriers.push({ a: onRun(run, a), b: onRun(run, b), ...(door ? { door } : {}) });
  const holeOf = (run, h) => ({ key: `${floor.name}|door|${h.it.x}|${h.it.y}`, sides: [1, -1].map((s) => roomOf(onRun(run, h.t, s * 0.3))), front: false, w: h.w, wide: true, at: onRun(run, h.t), by: [1, -1].map((s) => onRun(run, h.t, s * 0.35)) });

  /** Проход без двери: проём в стене, всегда открыт. */
  const passAt = (g, run, h) => {
    const box = new THREE.Group(), pass = { ...holeOf(run, h), open: true, fixed: true }; box.position.x = h.t; g.add(box); lintelOver(box, h.w);
    openings.push(pass); gate(run, h.t - h.w / 2, h.t + h.w / 2, pass); share(run, h.t, h.w, pass);
  };

  /** Раздвижная: широкая из стеклянных панелей, узкая - одно полотно, которое уходит в стену. */
  const slideAt = (g, run, h) => {
    const c = h.t, w = h.w, glass = w > GLASS, box = new THREE.Group(), flip = h.it.flip || 0; box.position.x = c; g.add(box); lintelOver(box, w);
    box.add(S.doorCasing(w, DOOR_H, { head: false })); box.add(S.doorCasing(w, DOOR_H, { head: "only" }));
    const hole = holeOf(run, h), door = { ...hole, glass, open: memory.get(hole.key, false) }, motor = motorOf(h, run, door.sides, glass ? "Перегородка" : "Дверь"); if (motor) { follow(motor, door, true); drive(box, Math.min(0.9, w * 0.62), T + 0.11, 0, DOOR_H + 0.015, 0, motor); }
    const title = glass ? "Перегородка" : "Дверь", act = motor ? () => push(motor) : byHand(door, title, () => { door.open = !door.open; memory.set(door.key, door.open); refreshLight(); }), more = { d: motor, leaf: true, say: title };
    const move = (o, x0, by, box2) => {
      const goal = () => x0 + (door.open ? by * partOf(door, motor) : 0), m = { group: o, prop: "position", axis: "x", goal, box: box2 }; movers.push(m);
      animate(() => o.position.x, (v) => { o.position.x = v; }, goal, waits(m, pace(motor)));
    };
    if (glass) {
      const { step, panels, from, to } = slidePanels(w, flip), pw = step + 0.035, tall = DOOR_H - 0.035;
      bar(box, w, 0.035, 0.1, M.graphite, 0, DOOR_H - 0.033, 0);
      for (const { x, by } of panels) {
        const fixed = !by, o = new THREE.Group(); o.position.set(x, 0, fixed ? 0.032 : -0.032); box.add(o);
        const leaf = S.sash(pw, tall, { handle: fixed ? 0 : -Math.sign(by), clear: true }); leaf.position.y = 0.008; o.add(leaf);
        zone(o, step, DOOR_H, 0.16, 0, DOOR_H / 2, 0, act, more); if (fixed) gate(run, c + x - step / 2, c + x + step / 2); else move(o, x, by, [-pw / 2, pw / 2, 0, DOOR_H, -0.03, 0.03]);
      }
      gate(run, c + from, c + to, door);
    } else { // уходит туда, где стены больше
      const spare = [-1, 1].map((s) => Math.min(...[s < 0 ? c - run.from : run.to - c, ...run.holes.filter((o) => o !== h && (o.t - c) * s > 0).map((o) => (o.t - c) * s - o.w / 2)]) - w / 2);
      const to = (spare[0] > spare[1] ? -1 : 1) * (flip & 1 ? -1 : 1), o = new THREE.Group(), leaf = S.doorLeaf(w, DOOR_H, { kind: "room" }); leaf.getObjectByName("hardware").removeFromParent(); leaf.position.x = -w / 2; o.add(leaf); box.add(o);
      [-1, 1].forEach((f) => bar(o, 0.02, 0.16, 0.006, M.brass, -to * (w / 2 - 0.05), 0.55, f * 0.039, 0.002));
      zone(o, w, DOOR_H, 0.2, 0, DOOR_H / 2, 0, act, more); move(o, 0, to * clamp(spare[to < 0 ? 0 : 1], w * 0.7, w - 0.07), [-w / 2, w / 2, 0, DOOR_H, -0.03, 0.03]); gate(run, c - w / 2, c + w / 2, door);
    }
    door.motor = motor; openings.push(door); share(run, c, w, door);
  };

  /** Остекление от пола с балконной дверью: глухие стёкла и одна створка, в которую можно выйти. */
  const GLAZED = 1.3;
  const glazingAt = (g, run, h) => {
    const w = h.w, sides = [1, -1].map((s) => roomOf(onRun(run, h.t, s * 0.3))), out = airy(sides[0]) || !airy(sides[1]) ? 1 : -1, f = new THREE.Group(); f.position.x = h.t; f.rotation.y = out > 0 ? 0 : Math.PI; g.add(f); f.add(S.glazingFrame(w, GLAZED));
    const n = panesOf(w), edge = (w - 0.07) / 2, sw = edge * 2 / n, side = (h.it.flip || 0) & 1 ? -1 : 1, tall = GLAZED - 0.05, P = (x) => h.t + out * x;
    for (let i = 0; i < n - 1; i++) { const o = S.sash(sw, tall); o.position.set(-side * (edge - sw * (i + 0.5)), 0.02, 0); f.add(o); }
    const pivot = new THREE.Group(), leaf = S.sash(sw, tall, { handle: -side }); pivot.position.x = side * edge; leaf.position.set(-side * sw / 2, 0.02, 0); pivot.add(leaf); f.add(pivot);
    const key = `${floor.name}|window|${h.it.x}|${h.it.y}`, win = { key, open: memory.get(key, 0) ? 2 : 0, group: f, w, tall: GLAZED, room: sides[out > 0 ? 1 : 0], ...onRun(run, h.t), by: onRun(run, h.t, -out * 0.35), yard: onRun(run, h.t, out * 0.6), street: sides.some(airy), curtain: null }, motor = motorOf(h, run, sides, "Балконная дверь"); if (motor) { follow(motor, win, 2); drive(f, Math.min(0.6, w * 0.4), 0.09, 0, GLAZED - 0.05, -0.09, motor); }
    const goal = () => (win.open ? -side * 1.4 * partOf(win, motor) : 0), m = { group: pivot, prop: "rotation", axis: "y", goal, box: [Math.min(0, -side * sw), Math.max(0, -side * sw), 0, GLAZED, -0.03, 0.03] }; movers.push(m);
    animate(() => pivot.rotation.y, (v) => { pivot.rotation.y = v; }, goal, waits(m, pace(motor)));
    zone(f, w, GLAZED, 0.24, 0, GLAZED / 2, 0, motor ? () => push(motor) : byHand(win, "Балконная дверь", () => { win.open = win.open ? 0 : 2; memory.set(key, win.open); stir(); }), { d: motor, leaf: true, say: "Балконная дверь" });
    const [a, b] = [P(side * edge), P(side * (edge - sw))].sort((p, q) => p - q); gate(run, a, b, win); if (a - (h.t - w / 2) > 0.1) gate(run, h.t - w / 2, a); if (h.t + w / 2 - b > 0.1) gate(run, b, h.t + w / 2);
    win.motor = motor; win.wide = 2; win.at = { x: win.x, y: win.y }; windows.push(win);
    if (win.street) spill(run, h.t, out, w, 1.5, () => glowOf(win.room) * passes(win), sides.includes(-1));
  };

  const doorAt = (g, run, h) => {
    const c = h.t, w = h.w, { sides, front, sign, start, leaves } = doorSwing(rooms, names, run, h), lw = w / leaves;
    for (const from of leaves === 2 ? [true, false] : [start]) swings.push({ x: h.it.x, y: h.it.y, room: sides[sign > 0 ? 0 : 1], hinge: onRun(run, c + (from ? -w / 2 : w / 2)), reach: lw });
    const box = new THREE.Group(); box.position.x = c; g.add(box);
    box.add(S.doorCasing(w, DOOR_H, { head: false, front })); box.add(S.doorCasing(w, DOOR_H, { head: "only" }));
    lintelOver(box, w);
    const kind = front ? "front" : sides.some((i) => tech.test(names[i])) ? "tech" : "room";
    const key = `${floor.name}|door|${h.it.x}|${h.it.y}`, door = { key, open: memory.get(key, !front && !sides.some((i) => wet.test(names[i]))), sides, front, w, by: [1, -1].map((s) => onRun(run, c, s * 0.35)) }, motor = motorOf(h, run, sides, front ? "Входная дверь" : "Дверь"); if (motor) { motor.street = front; follow(motor, door, true); }
    if (motor) drive(box, Math.min(0.9, w * 0.62), T + 0.11, 0, DOOR_H + 0.015, 0, motor);
    for (const left of leaves === 2 ? [true, false] : [start]) {
      const pivot = new THREE.Group(); pivot.position.x = left ? -w / 2 : w / 2; box.add(pivot);
      const leaf = S.doorLeaf(lw, DOOR_H, { kind }); pivot.add(leaf); flat(leaf.getObjectByName("hardware"));
      if (front && left !== (sides[0] === -1)) leaf.scale.z = -1; // замок смотрит на улицу
      const closed = left ? 0 : Math.PI, opened = closed + (left ? -1 : 1) * sign * 1.45;
      if (motor) { bar(pivot, lw * 0.5, 0.022, 0.018, M.graphite, lw * 0.42, DOOR_H - 0.05, -sign * (left ? 1 : -1) * 0.045, 0.004); } // рычаг, который тянет створку
      const leafAt = () => (door.open ? closed + (opened - closed) * partOf(door, motor) : closed), m = { group: pivot, prop: "rotation", axis: "y", goal: leafAt, box: [0, lw, 0, DOOR_H, -0.03, 0.03] }; movers.push(m);
      animate(() => pivot.rotation.y, (v) => { pivot.rotation.y = v; }, leafAt, waits(m, pace(motor)));
      zone(pivot, lw, DOOR_H, 0.24, lw / 2, DOOR_H / 2, 0, motor ? () => push(motor) : byHand(door, front ? "Входная дверь" : "Дверь", () => { door.open = !door.open; memory.set(key, door.open); refreshLight(); }), { d: motor, leaf: true, say: front ? "Входная дверь" : "Дверь" });
    }
    door.motor = motor; door.wide = true; door.at = onRun(run, c); openings.push(door);
    if (front) { const out = sides[0] === -1 ? 1 : -1; fronts.push({ ...onRun(run, c, out * T / 2), ry: g.rotation.y + (out > 0 ? 0 : Math.PI) }); }
    share(run, c, w, door);
  };

  const windowAt = (g, run, h) => {
    const w = h.w, sides = [1, -1].map((s) => roomOf(onRun(run, h.t, s * 0.3))), out = airy(sides[0]) || !airy(sides[1]) ? 1 : -1; // улица со стороны +z рамы
    const f = new THREE.Group(); f.position.x = h.t; f.rotation.y = out > 0 ? 0 : Math.PI; g.add(f); f.add(S.windowFrame(w, 0.74));
    const panes = w < 0.8 ? 1 : w <= 1.9 ? 2 : Math.ceil(w / 0.95), edge = (w - 0.1) / 2, sw = edge * 2 / panes, sash = (parent, x, handle) => { const o = S.sash(sw, 0.67, { handle }); o.position.set(x, 0.515, 0); parent.add(o); };
    const left = new THREE.Group(); left.position.x = -edge; f.add(left); if (panes > 1) sash(left, sw / 2, 0);
    for (let i = 1; i < panes - 1; i++) sash(f, -edge + sw * (i + 0.5), 0);
    const right = new THREE.Group(); right.position.x = edge; f.add(right);
    const tilt = new THREE.Group(); tilt.position.y = 0.52; right.add(tilt); const leaf = new THREE.Group(); leaf.position.y = -0.52; tilt.add(leaf); sash(leaf, -sw / 2, -1);
    const key = `${floor.name}|window|${h.it.x}|${h.it.y}`, win = { key, open: memory.get(key, 0), group: f, w, room: sides[out > 0 ? 1 : 0], ...onRun(run, h.t), by: onRun(run, h.t, -out * 0.35), yard: onRun(run, h.t, out * 0.6), street: sides.some(airy), curtain: null }, motor = motorOf(h, run, sides, "Окно"); if (motor) follow(motor, win, 2);
    if (motor) drive(f, Math.min(0.6, w * 0.4), 0.09, 0, 1.17, -0.09, motor);
    // 0 закрыто, 1 откинуто на проветривание, 2 открыто внутрь
    for (const [o, s] of [[left, 1], [right, -1]]) {
      const goal = () => (win.open === 2 ? s * 1.35 * partOf(win, motor) : 0), m = { group: o, prop: "rotation", axis: "y", goal, box: [Math.min(0, s * sw), Math.max(0, s * sw), 0.52, 1.18, -0.03, 0.03] }; if (o === right || panes > 1) movers.push(m);
      animate(() => o.rotation.y, (v) => { o.rotation.y = v; }, goal, waits(m, pace(motor)));
    }
    animate(() => tilt.rotation.x, (v) => { tilt.rotation.x = v; }, () => (win.open === 1 ? -0.24 : 0));
    zone(f, w, 0.8, 0.3, 0, 0.85, 0, motor ? () => push(motor) : byHand(win, "Окно", () => { win.open = (win.open + 1) % 3; memory.set(key, win.open); stir(); }), { d: motor, leaf: true, say: "Окно" });
    win.motor = motor; win.wide = 2; win.at = { x: win.x, y: win.y }; windows.push(win);
    if (win.street) spill(run, h.t, out, w, 1.5, () => glowOf(win.room) * passes(win), sides.includes(-1));
  };

  /** Пятно света из проёма на полу соседней комнаты или на земле. */
  const beam = k.beam ||= (() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 128; const x = c.getContext("2d"), l = x.createLinearGradient(0, 0, 0, 128), s = x.createLinearGradient(0, 0, 64, 0);
    l.addColorStop(0, "rgba(255,205,140,1)"); l.addColorStop(1, "rgba(255,205,140,0)"); x.fillStyle = l; x.fillRect(0, 0, 64, 128);
    s.addColorStop(0, "rgba(0,0,0,1)"); s.addColorStop(0.25, "rgba(0,0,0,0)"); s.addColorStop(0.75, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,1)"); x.globalCompositeOperation = "destination-out"; x.fillStyle = s; x.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(c);
  })();
  function spill(run, t, side, width, length, lit, yard = false) {
    const geo = new THREE.PlaneGeometry(width, length); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, length / 2);
    const p = geo.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > length / 2) p.setX(i, p.getX(i) * 1.5); // луч расширяется
    const m = own(new THREE.MeshBasicMaterial({ map: beam, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })), o = new THREE.Mesh(geo, m), at = onRun(run, t, side * (T / 2 + 0.01));
    const outside = roomOf(onRun(run, t, side * 0.3)) === -1;
    o.position.set(at.x, outside || yard ? -0.1 : 0.028, at.y); o.rotation.y = -Math.atan2(run.u.y, run.u.x) + (side > 0 ? 0 : Math.PI); house.add(o); const s = { o, m, lit, to: 0 }; spills.push(s);
    animate(() => m.opacity, (v) => { m.opacity = v; o.visible = v > 0.01; }, () => s.to, 6);
  }

  for (const run of runs) {
    const g = new THREE.Group(), at = onRun(run, 0), flatRun = Math.abs(run.u.y) < 0.5; g.position.set(at.x, 0, at.y); g.rotation.y = -Math.atan2(run.u.y, run.u.x); walls.add(g);
    const ext = flatRun ? T / 2 : T / 2 - 0.002, from = run.from - ext, to = run.to + ext;
    const part = (a, b, y, h, m, deep = T, z = 0) => { if (b - a < 0.02) return null; const o = k.add(g, S.fit(new THREE.BoxGeometry(b - a, h, deep), m, [(a + b) / 2, y, 0]), m, (a + b) / 2, y + h / 2, z); return o; };
    const solid = (a, b, y, h) => { const o = part(a, b, y, h, M.plaster); if (o) o.userData.wall = true; };
    const cap = (a, b) => { part(a, b, H, 0.05, capMat, T + 0.02); const o = part(a, b, H + 0.048, 0.006, threadMat, 0.014); if (o) o.castShadow = false; };
    if (run.rail) { // край балкона: низкий бортик, перила ставим ниже одной лентой на весь балкон
      part(from, to, 0, 0.09, M.plinth, T); for (const s of [1, -1]) if (roomOf(onRun(run, (from + to) / 2, s * 0.25)) === -1) flat(S.bar(g, to - from + 0.04, 0.2, 0.05, M.plinth, (from + to) / 2, -0.12, s * (T / 2 + 0.02), 0.008));
      gate(run, from, to); continue;
    }
    let pos = from, line = from, block = from; const wallTo = (t) => { if (t - block > 0.02) barriers.push({ a: onRun(run, block), b: onRun(run, t) }); };
    for (const h of run.holes) {
      const a = h.t - h.w / 2, b = h.t + h.w / 2; solid(pos, a, 0, H); pos = b;
      if (h.it.kind === "balcony") { solid(a, b, GLAZED, H - GLAZED); cap(line, b); part(line, a, 0, 0.075, M.graphiteMatte, T + 0.026); line = b; wallTo(a); block = b; glazingAt(g, run, h); }
      else if (h.it.type === "window") { solid(a, b, 0, 0.48); solid(a, b, 1.22, H - 1.22); windowAt(g, run, h); }
      else { cap(line, a); part(line, a, 0, 0.075, M.graphiteMatte, T + 0.026); line = b; wallTo(a); block = b; if (h.it.kind === "open") passAt(g, run, h); else if (h.it.kind === "slide") slideAt(g, run, h); else { doorAt(g, run, h); gate(run, a, b, openings.at(-1)); } }
    }
    wallTo(to); solid(pos, to, 0, H); cap(line, to); part(line, to, 0, 0.075, M.graphiteMatte, T + 0.026);
    // каменный цоколь там, где за стеной улица
    if (!cellar) for (let i = 1; i < run.cuts.length; i++) for (const s of [1, -1]) {
      const a = run.cuts[i - 1], b = run.cuts[i]; if (b - a < 0.05 || roomOf(onRun(run, (a + b) / 2, s * 0.25)) !== -1) continue;
      let p = a - (i === 1 ? ext + 0.05 : 0); const end = b + (i === run.cuts.length - 1 ? ext + 0.05 : 0);
      const stone = (x1, x2, h) => { if (x2 - x1 > 0.02) flat(S.bar(g, x2 - x1, h, 0.05, M.plinth, (x1 + x2) / 2, -0.12, s * (T / 2 + 0.025), 0.008)); };
      for (const h of run.holes) { if (h.it.type !== "door" || h.t < a || h.t > b) continue; stone(p, h.t - h.w / 2 - 0.06, 0.26); stone(h.t - h.w / 2 - 0.06, h.t + h.w / 2 + 0.06, 0.118); p = h.t + h.w / 2 + 0.06; }
      stone(p, end, 0.26);
      for (const h of run.holes) if (h.it.type === "door" && h.t > a && h.t < b) for (const k of [-1, 1]) { // рейки по бокам входа, до угла или окна
        const from = h.t + k * (h.w / 2 + 0.12), stops = [k > 0 ? end : a, ...run.holes.filter((o) => o !== h && (o.t - h.t) * k > 0).map((o) => o.t - k * (o.w / 2 + 0.12))], to = k > 0 ? Math.min(...stops) : Math.max(...stops), w = Math.min(1.5, (to - from) * k - 0.04);
        if (w > 0.3) { const o = S.slatPanel(w, 1.31); o.position.set(from + k * w / 2, 0.14, s * T / 2); o.rotation.y = s > 0 ? 0 : Math.PI; g.add(o); }
      }
    }
  }

  // отделка с фото: обои, краска, плитка лежат на стене со стороны своей комнаты
  rooms.forEach((r, i) => {
    const f = r.finish; if (!f || (!f.walls && !f.accents)) return; const list = edges(r), hard = r.hard && new Set(r.hard.map((e) => `${e.a.x}|${e.a.y}|${e.b.x}|${e.b.y}`));
    list.forEach((e, n) => {
      const skin = f.accents?.[n + 1] || f.walls; if (!skin || (hard && !hard.has(`${e.a.x}|${e.a.y}|${e.b.x}|${e.b.y}`))) return;
      const turn = (p, q) => (p.u.x * q.u.y - p.u.y * q.u.x) * (p.u.x * p.n.y - p.u.y * p.n.x) > 0 ? T / 2 : -T / 2; // внутренний угол короче, наружный длиннее
      const from = turn(list.at(n - 1), e), to = e.len - turn(e, list[(n + 1) % list.length]), g = new THREE.Group(), m = S.finish("walls", skin), lie = T / 2 + 0.0015;
      const ends = [e.a, e.b].map((p) => runs.find((q) => Math.abs(q.u.x * e.u.y - q.u.y * e.u.x) < 0.01 && Math.abs(onRun(q, 0).x * -q.u.y + onRun(q, 0).y * q.u.x - (p.x * -q.u.y + p.y * q.u.x)) < 0.02)); if (!ends[0]) return;
      const holes = ends[0].holes.map((h) => { const c = onRun(ends[0], h.t); return { it: h.it, t: (c.x - e.a.x) * e.u.x + (c.y - e.a.y) * e.u.y, w: h.w + 0.02 }; }).filter((h) => h.t + h.w / 2 > from && h.t - h.w / 2 < to).sort((a, b) => a.t - b.t);
      g.position.set(e.a.x + e.n.x * lie, 0, e.a.y + e.n.y * lie); g.rotation.y = Math.atan2(e.n.x, e.n.y); walls.add(g); const dir = Math.cos(g.rotation.y) * e.u.x - Math.sin(g.rotation.y) * e.u.y;
      const lay = (a, b, y1, y2) => { a = Math.max(a, from); b = Math.min(b, to); if (b - a < 0.02 || y2 - y1 < 0.01) return; const geo = new THREE.PlaneGeometry(b - a, y2 - y1), uv = geo.attributes.uv, tile = m.userData.tile || 1; for (let j = 0; j < 4; j++) uv.setXY(j, (a + uv.getX(j) * (b - a)) / tile, (y1 + uv.getY(j) * (y2 - y1)) * K / tile); const o = new THREE.Mesh(geo, m); o.position.set(dir * (a + b) / 2, (y1 + y2) / 2, 0); o.receiveShadow = true; o.userData.skin = true; g.add(o); };
      let at = from; for (const h of holes) { const a = h.t - h.w / 2, b = h.t + h.w / 2; lay(at, a, 0.075, H); if (h.it.kind === "balcony") lay(a, b, GLAZED, H); else if (h.it.type === "window") { lay(a, b, 0.075, 0.48); lay(a, b, 1.22, H); } else { lay(a, b, DOOR_H, H); const o = g.children.at(-1); if (o) { o.visible = false; roomOnly.push(o); } } at = Math.max(at, b); } lay(at, to, 0.075, H);
    });
  });

  // перила балкона: участки, которые сходятся углами, идут одной лентой
  {
    const rest = runs.filter((r) => r.rail).map((r) => [onRun(r, r.from), onRun(r, r.to)]), near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.05;
    while (rest.length) {
      const line = rest.pop();
      for (let i = 0; i < rest.length; i++) { const [a, b] = rest[i], end = line.at(-1); if (near(a, end)) line.push(b); else if (near(b, end)) line.push(a); else if (near(a, line[0])) line.unshift(b); else if (near(b, line[0])) line.unshift(a); else continue; rest.splice(i, 1); i = -1; }
      const pts = line.flatMap((p, i) => { const q = line[i + 1]; if (!q) return [p]; const n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 1.25)); return Array.from({ length: n }, (_, j) => ({ x: p.x + (q.x - p.x) * j / n, y: p.y + (q.y - p.y) * j / n })); });
      walls.add(S.railing(pts.map((p) => [p.x, 0.09, p.y]), { h: 0.55 }));
    }
  }

  // ---------- мебель ----------
  /** Подвижные дверцы, ящики, стулья: открываются нажатием, состояние запоминается. */
  const addFlaps = (built, key) => built.flaps.forEach((f, i) => {
    const id = `${key}|${i}`, state = { open: memory.get(id, false) }, [w, h, d, x, y, z] = f.zone;
    const goal = () => (state.open ? f.to : f.from), m = { group: f.group, prop: f.prop, axis: f.axis, goal, flap: f, seat: !!f.group.userData.seat }; movers.push(m);
    animate(() => f.group[f.prop][f.axis], (v) => { f.group[f.prop][f.axis] = v; }, goal, waits(m, () => 8));
    f.opened = () => state.open; f.toggle = () => { state.open = !state.open; memory.set(id, state.open); stir(); };
    zone(f.group, w, h, d, x, y, z, f.toggle, { flap: true, say: () => (state.open ? "Закрыть" : "Открыть") });
  });
  const lookOf = (rot) => { const a = THREE.MathUtils.degToRad(rot || 0); return { x: -Math.sin(a), y: Math.cos(a) }; };
  /** Стена дома со стороны улицы: для звонка, щитка и всего, что висит на фасаде. */
  const outerWall = (p) => {
    let best = null;
    for (const r of rooms) { const e = nearWall(r, p); if (e.dist < 0.7 && (p.x - e.x) * e.n.x + (p.y - e.y) * e.n.y <= 0.01 && roomOf({ x: e.x - e.n.x * 0.3, y: e.y - e.n.y * 0.3 }) === -1 && (!best || e.dist < best.dist)) best = { ...e, n: { x: -e.n.x, y: -e.n.y } }; }
    return best;
  };
  /** Стена за спиной предмета и поправка, чтобы он стоял вплотную: не торчал из стены и не висел в воздухе. */
  const behind = (p, rot, back) => {
    const i = roomOf(p), look = lookOf(rot), wall = i < 0 ? outerWall(p) : nearWall(rooms[i], p, look); if (!wall) return null;
    const gap = wall.dist - T / 2 - back; if (gap > 0.3) return null;
    return { wall, real: !!rooms[i]?.real, x: p.x - look.x * gap, y: p.y - look.y * gap, ry: Math.atan2(wall.n.x, wall.n.y) };
  };
  const onWall = (o, x, y, z, ry) => { o.position.set(x, y, z); o.rotation.y = ry; walls.add(o); return o; };
  const accents = [], hung = []; // hung - то, что висит на стене: когда стены опущены, его не видно
  const accent = (back, kind, want) => {
    if (back.real && kind !== "splash") return; // комната собрана по фото: рейки и картины только те, что есть на самом деле
    const { wall } = back, x = wall.x + wall.n.x * T / 2, z = wall.y + wall.n.y * T / 2, half = Math.min(want / 2, freeSpan(floor.items, wall, wall.x, wall.y));
    if (half < 0.3 || accents.some((a) => Math.hypot(a.x - x, a.z - z) < a.half + half + 0.1)) return;
    accents.push({ x, z, half });
    if (kind === "slat") onWall(S.slatPanel(half * 2, 1.385), x, 0.075, z, back.ry);
    if (kind === "tile") { const g = new THREE.Group(); bar(g, half * 2, 1.385, 0.012, M.kitkat, 0, 0, 0.006); onWall(g, x, 0.075, z, back.ry); }
    if (kind === "splash") { const g = new THREE.Group(); bar(g, half * 2, 0.5, 0.012, M.kitkat, 0, 0.85, 0.006); g.position.set(x, 0, z); g.rotation.y = back.ry; house.add(g); hung.push(g); }
    if (kind === "art") [[-0.36, 0.56, 0], [0.32, 0.4, 1]].forEach(([dx, w, n]) => { if (half < 0.75) return; const o = flat(((k.arts ||= [])[n] ||= S.art(w, 0.42, n)).clone()); const u = { x: Math.cos(back.ry), z: -Math.sin(back.ry) }; hung.push(onWall(o, x + u.x * dx, 0.96, z + u.z * dx, back.ry)); });
  };
  const backOf = (g) => { g.updateMatrixWorld(true); return -new THREE.Box3().setFromObject(g).min.z; };
  // сначала приборы с отделкой стены (телевизор важнее дивана), затем остальное
  const later = [], tall = [], tucked = [], hangs = [], LOW_TOP = 1.42;
  /** С какой стороны петли у холодильника: дверца открывается к свободной стороне, а не в стену. */
  const hinges = (p, i) => {
    if (i < 0) return {};
    const near = nearWall(rooms[i], p), a = p.rot != null ? THREE.MathUtils.degToRad(p.rot) : Math.atan2(-near.n.x, near.n.y);
    const room = [1, -1].map((s) => { let far = 0; while (far < 1.6 && inside(polys[i], p.x + Math.cos(a) * s * far, p.y + Math.sin(a) * s * far)) far += 0.02; return far - T / 2 - 0.35; });
    const left = room[0] < 0.25 && room[1] > room[0]; return { hinge: left ? "left" : "right", swing: Math.max(...room) < 0.25 ? 1.4 : 1.7 };
  };
  /** Габарит модели в её собственных осях: по нему делается зона нажатия. */
  const gauge = (g) => {
    const size = new THREE.Box3().setFromObject(g.clone()), c = size.getCenter(V3(0, 0, 0)), s = size.getSize(V3(0, 0, 0)), turned = Math.abs(Math.sin(g.rotation.y)) > 0.7;
    return { w: Math.max(0.28, turned ? s.z : s.x) / g.scale.x, h: Math.max(0.28, s.y) / g.scale.y, d: Math.max(0.2, turned ? s.x : s.z) / g.scale.z, y: (c.y - g.position.y) / g.scale.y, z: c.sub(g.position).applyAxisAngle(V3(0, 1, 0), -g.rotation.y).z / g.scale.z };
  };
  const bodies3 = new Map(); // номер предмета на чертеже -> его модель: за неё берутся в правке
  const linked = []; // нарисованная техника, за которой стоит прибор из Home Assistant
  floor.items.forEach((it, n) => {
    if (OPENING[it.type] || it.type === "stairs" || !furniture.FURNITURE[it.type]) return;
    const b = furniture.build(k, it.type, it.type === "fridge" ? { ...it, look: { ...hinges(it, roomOf(it)), ...it.look } } : it), base = furniture.sizeLimits(it.type), fw = base.w0; if (!b.exact) b.group.scale.set((it.w || fw) / (b.width || fw), (it.look?.h || base.h0) / base.h0, (it.d || base.d0) / base.d0); if (b.wall && it.w) b.wall.scale.x = it.w / fw; bodies3.set(n, b.group);
    const outside = !cellar && roomOf(it) < 0;
    if (["tv", "ac", "radiator"].includes(it.type)) { // обычный, не умный: висит там же, где и умный
      const i = roomOf(it), wall = (i >= 0 ? nearWall(rooms[i], it, lookOf(it.rot)) : outerWall(it)) || (i >= 0 ? nearWall(rooms[i], it) : null), g = b.group; if (!wall) return;
      const x = wall.x + wall.n.x * T / 2, z = wall.y + wall.n.y * T / 2, ry = Math.atan2(wall.n.x, wall.n.y), y = furniture.MOUNTED[it.type]; g.position.set(x, y, z); g.rotation.y = ry; house.add(g);
      if (it.type !== "radiator") hangs.push({ g, y, top: it.type === "ac" ? 2 : 0.8 });
      else if (floor.items.some((o) => o.type === "window" && Math.hypot(o.x - x, o.y - z) < (o.w || OPENING.window) / 2 + 0.3)) tucked.push({ g, fit: 0.44 / new THREE.Box3().setFromObject(g).max.y * g.scale.y });
      if (b.accent) later.push([0, () => accent({ wall, ry }, ...b.accent)]);
      if (it.entity) linked.push({ it, b, box: gauge(g) }); return;
    }
    if (furniture.HUNG.includes(it.type)) { // висит на стене и поднимается вместе с ней
      const { wall, ry } = behind(it, it.rot, 0) || { wall: { x: it.x, y: it.y, n: lookOf(it.rot) }, ry: turnOf(it) }, h = it.look?.h || base.h0;
      hung.push(b.group); onWall(flat(b.group), wall.x + wall.n.x * T / 2, Math.max(0.1, Math.min({ towel: 0.5, panel: 0.42 }[it.type] ?? 0.72, 1.36 - h)), wall.y + wall.n.y * T / 2, ry); if (it.entity) linked.push({ it, b, box: gauge(b.group) }); return;
    }
    const back = furniture.FREE.includes(it.type) ? null : behind(it, it.rot, backOf(b.group)), high = it.look?.h || base.h0;
    if (high > LOW_TOP) tall.push({ g: b.group, full: b.group.scale.y, low: LOW_TOP / high }); // выше подрезанных стен вырастает вместе с ними
    b.group.position.set(back?.x ?? it.x, it.type === "microwave" ? furniture.topAt(floor.items, it) : outside ? -0.12 : 0, back?.y ?? it.y); b.group.rotation.y = turnOf(it); house.add(b.group); bulky.push(b.group); if (it.type === "car" && roomOf(it) < 0) courts.push(b.group);
    if (it.type === "dryer" && floor.items.some((o) => o.type === "washer" && Math.hypot(o.x - it.x, o.y - it.y) < 0.3)) b.group.position.y = 0.88; // колонна: сушилка на стиралке
    else if (it.type !== "microwave" && new THREE.Box3().setFromObject(b.group).min.y > 0.4) hung.push(b.group); // полка
    if (it.entity) linked.push({ it, b, box: gauge(b.group) });
    addFlaps(b, `${floor.name}|${it.type}|${n}`);
    if (b.wall && back) onWall(b.wall, back.wall.x + back.wall.n.x * T / 2, 0, back.wall.y + back.wall.n.y * T / 2, back.ry);
    if (back && b.accent) later.push([b.accent[0] === "slat" ? 1 : 0, () => accent(back, ...b.accent)]);
    if (back && it.type === "sofa") later.push([2, () => accent(back, "art", 1.8)]);
  });

  // ---------- приборы ----------
  const toneOf = new Map(); // шторы одной комнаты одного цвета
  const devices = [], cloths = [], curtainTones = [0x6d7f86, 0xb09a7c, 0xc9b189];
  const backlit = (cloth, d) => { const c = { cloth, d, to: 0 }; cloths.push(c); animate(() => cloth.emissiveIntensity, (v) => { cloth.emissiveIntensity = v; }, () => c.to, 6); }; // просвет ткани меняется вместе со шторой, а не ступеньками
  /** more: {full - от потолка до пола, w - ширина ниши, x - её середина относительно окна}. */
  const curtainOn = (win, d, more = {}) => {
    const g = new THREE.Group(); win.group.add(g); g.position.x = more.x || 0;
    if (d.roller) roller(g, win.w, d, win.tall && 1.2); else drape(g, more.w || win.w, -0.275, d, more); // перед подоконником, а не сквозь него
    win.curtain = { open: () => d.position / 100 };
  };
  /** Тюль висит между окном и шторой: днём пропускает свет, но рассеивает его. */
  const tulleOn = (win, d, more) => { const g = new THREE.Group(); win.group.add(g); g.position.x = more.x || 0; drape(g, more.w || win.w, -0.2, d, { ...more, sheer: true }); win.tulle = { open: () => d.position / 100 }; };
  /** Сколько света пропускает то, что висит на окне: 0..1. */
  function passes(w) { return (w.curtain ? w.curtain.open() : 1) * (w.tulle ? 0.7 + 0.3 * w.tulle.open() : 1); }
  /** Рулонная штора: вал над окном, полотно опускается до подоконника. */
  function roller(g, w, d, deep = 0) {
    const cloth = own(mat(0xe2d8c6, 0.95).clone()), top = 1.235, tall = deep || 0.735, z = -0.125; cloth.side = THREE.DoubleSide; cloth.emissive.copy(cloth.color); cloth.emissiveIntensity = 0; backlit(cloth, d);
    bar(g, w + 0.12, 0.085, 0.085, M.graphite, 0, top - 0.02, z + 0.012, 0.014); bar(g, w + 0.122, 0.008, 0.088, M.brass, 0, top + 0.004, z + 0.012, 0.002);
    const geo = new THREE.PlaneGeometry(w + 0.06, tall); geo.translate(0, -tall / 2, 0); const o = new THREE.Mesh(geo, cloth); o.position.set(0, top, z); o.castShadow = o.receiveShadow = true; g.add(o);
    const rod = new THREE.Group(); rod.position.z = z; g.add(rod); bar(rod, w + 0.06, 0.018, 0.02, M.brass, 0, -0.009, 0, 0.004);
    animate(() => o.scale.y, (v) => { o.scale.y = v; rod.position.y = top - tall * v; }, () => 1 - flow(d) / 100 * 0.95, 4);
    zone(g, w + 0.1, 0.18, 0.12, 0, top, z, () => tap(d), { d }); zone(o, w, tall, 0.1, 0, -tall / 2, -0.04, () => tap(d), { d }); // ближе к комнате, чем зона окна: опущенная штора закрывает его и от касаний
  }
  function drape(g, w, z, d, { full = false, sheer = false } = {}) {
    const half = w / 2 + (full ? 0.02 : 0.18), tint = toneOf.get(d.room) ?? toneOf.set(d.room, devices.length % 3).get(d.room), cloth = own(mat(sheer ? 0xf4f1ea : curtainTones[tint], 0.95).clone()), tall = full ? 1.4 : 1.03, cy = full ? 0.722 : 0.855; cloth.side = THREE.DoubleSide; cloth.emissive.copy(cloth.color); cloth.emissiveIntensity = 0; backlit(cloth, d); if (sheer) { cloth.transparent = true; cloth.opacity = 0.42; cloth.depthWrite = false; }
    if (full) bar(g, w, 0.02, 0.03, M.graphite, 0, 1.422, z); else {
    const rail = S.rod(g, 0.013, w + 0.42, M.brass, 0, 0, 0); rail.rotation.z = Math.PI / 2; rail.position.set(0, 1.385, z); [-1, 1].forEach((s) => ball(g, 0.024, M.brass, s * (w / 2 + 0.21), 1.385, z)); }
    [-1, 1].forEach((s) => {
      const folds = Math.max(48, Math.round(half * 44)), geo = new THREE.PlaneGeometry(half, tall, folds, 1), p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) + half / 2) * (sheer ? 70 : 48)) * (sheer ? 0.016 : 0.028));
      geo.translate(-s * half / 2, 0, 0); geo.computeVertexNormals();
      const o = new THREE.Mesh(geo, cloth); o.position.set(s * (w / 2 + (full ? -0.01 : 0.14)), cy, z + s * 0.012); // края заходят друг за друга, щели нет
      o.castShadow = o.receiveShadow = !sheer; g.add(o);
      animate(() => o.scale.x, (v) => { o.scale.x = v; }, () => 1 - flow(d) / 100 * 0.78, 5);
      zone(o, half, tall, 0.1, -s * half / 2, 0, 0, () => tap(d), { d });
    });
  }

  const poolTex = k.pool ||= (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), r = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,214,150,1)"); r.addColorStop(0.45, "rgba(255,190,110,.4)"); r.addColorStop(1, "rgba(255,180,90,0)"); x.fillStyle = r; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  const marks = new THREE.Group(); scene.add(marks); // светильники на потолке видны, только когда зашли внутрь

  /** Мягкое сияние вокруг горящей лампы. Светильники на потолке видны только изнутри, их сияние тоже. */
  function halo(lamp, size, x, y, z, home = marks) {
    lamp.glow ||= own(new THREE.SpriteMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const o = new THREE.Sprite(lamp.glow); o.position.set(x, y, z); o.scale.set(size, size, 1); home.add(o); lamp.halos.push(o);
  }
  /** Подсветка ступеней светит линией вдоль марша. */
  const alongStairs = (s) => {
    const d = (s.it.d || 2.4) / 2, top = local(s.it, 0, d * 0.9), end = local(s.it, 0, -d * 0.9), rise = s.up ? H / 2 : 0.7;
    return { x: (top.x + end.x) / 2, z: (top.y + end.y) / 2, lo: s.up ? H / 2 + 0.12 : -0.75, hi: s.up ? H * K / 2 + 0.12 : -0.75, h: [(top.x - end.x) / 2, s.up ? H / 2 : rise, (top.y - end.y) / 2] };
  };
  /** Лампа: где висит, чем светит. Потолок снят, поэтому сверху видно только пятно на полу. */
  function lampAt(d, p, kind) {
    const i = roomOf(p), lamp = { kind, room: i, x: p.x, z: p.y, y: 1.3, far: kind === "flood" ? 16 : 7, pools: new THREE.Group(), src: [], halos: [], mat: own(new THREE.MeshBasicMaterial({ color: 0x55524c, toneMapped: false })) };
    d.lamp = lamp; d.at = V3(p.x, 0.05, p.y); house.add(lamp.pools);
    const plain = (o) => { o.castShadow = o.receiveShadow = false; return o; };
    if (kind === "stairlight" && stairs.length) { const s = stairs[0]; lamp.stair = true; lamp.src.push(alongStairs(s)); lamp.far = 2.2; d.at = V3(s.it.x, s.up ? 0.7 : 0.15, s.it.y); return; }
    if (i < 0 || kind === "flood") {
      lamp.kind = "flood"; lamp.room = -1; lamp.far = 13; const g = new THREE.Group(); g.position.set(p.x, -0.12, p.y); house.add(g);
      trees.push({ x1: p.x - 0.2, x2: p.x + 0.2, y1: p.y - 0.2, y2: p.y + 0.2 }); cyl(g, 0.035, 0.05, 1, M.graphite); plain(bar(g, 0.18, 0.17, 0.18, lamp.mat, 0, 1, 0, 0.05)); bar(g, 0.25, 0.035, 0.25, M.graphite, 0, 1.17, 0, 0.015); zone(g, 0.4, 1.3, 0.4, 0, 0.62, 0, () => tap(d), { d }); d.at.y = 1; lamp.src.push({ x: p.x, z: p.y, lo: 0.97, hi: 0.97 }); halo(lamp, 0.9, p.x, 0.97, p.y, scene); return;
    }
    const room = rooms[i], near = nearWall(room, p);
    if (kind === "strip" || kind === "track") {
      const x = near.x + near.n.x * T / 2, z = near.y + near.n.y * T / 2, ry = Math.atan2(near.n.x, near.n.y), g = new THREE.Group(), mirror = /зеркал|mirror/i.test(d.name), y = kind === "track" ? 1.32 : mirror ? 1.33 : 1.2, len = clamp(2 * Math.min(near.t, near.len - near.t) - 0.25, 0.4, kind === "track" ? Math.max(0.5, Math.min(2.2, 2 * freeSpan(floor.items, near, near.x, near.y) - 0.5)) : mirror ? 0.62 : 1.3); // у зеркала планка над ним, а не поперёк
      // подсветка телевизора светит из-за экрана, а подсветка рабочей зоны идёт по верху фартука
      const same = (e) => e && e.n.x * near.n.x + e.n.y * near.n.y > 0.99 && Math.abs((e.x - near.x) * near.n.x + (e.y - near.y) * near.n.y) < 0.1, along = (e) => Math.abs((e.x - near.x) * near.u.x + (e.y - near.y) * near.u.y);
      const tv = kind === "strip" && /тв|теле|tv/i.test(d.name) && Object.entries(floor.devices).filter(([id, q]) => modelAt(id, q) === "tv" && roomOf(q) === i).map(([, q]) => (q.rot != null && nearWall(room, q, lookOf(q.rot))) || nearWall(room, q)).find((e) => same(e) && along(e) < 1.3);
      const worktop = kind === "strip" && !mirror && !tv && floor.items.find((it) => it.type === "kitchen" && Math.abs((it.x - near.x) * near.n.x + (it.y - near.y) * near.n.y) < 0.7 && along(it) < (it.w || 2.4) / 2);
      if (tv || worktop) {
        const c = tv || { x: near.x + near.u.x * ((worktop.x - near.x) * near.u.x + (worktop.y - near.y) * near.u.y), y: near.y + near.u.y * ((worktop.x - near.x) * near.u.x + (worktop.y - near.y) * near.u.y) }, px = c.x + near.n.x * T / 2, pz = c.y + near.n.y * T / 2, wide = tv ? 1.3 : (worktop.w || 2.4) - 0.2;
        if (tv) { [-0.025, 0.735].forEach((o) => plain(bar(g, wide, 0.022, 0.02, lamp.mat, 0, o, 0.03, 0.006))); [-1, 1].forEach((k) => plain(bar(g, 0.022, 0.76, 0.02, lamp.mat, k * (wide / 2 - 0.011), -0.015, 0.03, 0.006))); }
        else { bar(g, wide + 0.04, 0.03, 0.05, M.graphite, 0, 0, 0.027, 0.006); plain(bar(g, wide, 0.012, 0.03, lamp.mat, 0, -0.01, 0.034, 0.004)); }
        const from = tv ? furniture.MOUNTED.tv : 1.355; g.position.set(px, from, pz); g.rotation.y = ry; house.add(g); hangs.push({ g, y: from, top: tv ? 0.8 : from, x: c.x, y2: c.y }); zone(g, wide, tv ? 0.06 : 0.12, 0.12, 0, tv ? -0.03 : 0, 0.05, () => tap(d), { d });
        const line = (y, hi, off) => lamp.src.push({ x: px + near.n.x * off, z: pz + near.n.y * off, lo: y, hi, h: [near.u.x * wide / 2, 0, near.u.y * wide / 2], cone: !tv });
        if (tv) for (const o of [-0.03, 0.75]) line(from + o, 0.8 + o, 0.045); else line(from - 0.02, from - 0.02, 0.06); d.at = V3(px, from, pz); return;
      }
      if (kind === "strip") { plain(bar(g, len, 0.026, 0.02, lamp.mat, 0, 0.004, 0.026, 0.008)); bar(g, len + 0.04, 0.036, 0.022, M.graphite, 0, 0, 0.008, 0.004); }
      else { bar(g, len, 0.04, 0.04, M.graphite, 0, 0.04, 0.02); [-0.36, 0, 0.36].forEach((o) => { bar(g, 0.1, 0.11, 0.09, M.graphiteMatte, o * len, -0.05, 0.06, 0.02); plain(bar(g, 0.07, 0.012, 0.06, lamp.mat, o * len, -0.062, 0.065)); }); }
      onWall(g, x, y, z, ry); zone(g, len, 0.24, 0.2, 0, 0, 0.05, () => tap(d), { d }); d.at = V3(x, y, z); d.high = true;
      if (kind === "strip") lamp.src.push({ x: x + near.n.x * 0.06, z: z + near.n.y * 0.06, lo: y, hi: y * K, h: [near.u.x * len / 2, 0, near.u.y * len / 2] });
      else for (const o of [-0.36, 0, 0.36]) { const q = { x: x + near.n.x * 0.09 + near.u.x * o * len, z: z + near.n.y * 0.09 + near.u.y * o * len }; lamp.src.push({ ...q, lo: y - 0.07, hi: (y - 0.07) * K, cone: true }); halo(lamp, 0.3, q.x, (y - 0.07) * K, q.z); }
      return;
    }
    // споты идут рядом вдоль комнаты, обычная лампа одна
    const box = polys[i], x1 = Math.min(...box.map((a) => a.x)), x2 = Math.max(...box.map((a) => a.x)), y1 = Math.min(...box.map((a) => a.y)), y2 = Math.max(...box.map((a) => a.y)), wide = x2 - x1 >= y2 - y1, len = wide ? x2 - x1 : y2 - y1;
    const n = kind === "spots" ? clamp(Math.round(len / 2.2), 2, 4) : 1, pts = [];
    for (let j = 0; j < n; j++) { const t = (j + 0.5) / n, q = n === 1 ? { x: p.x, y: p.y } : wide ? { x: x1 + len * t, y: p.y } : { x: p.x, y: y1 + len * t }; if (roomOf(q) === i) pts.push(q); }
    if (!pts.length) pts.push({ x: p.x, y: p.y });
    lamp.poolMat = own(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (const q of pts) {
      const s = clamp(2 * nearWall(room, q).dist - T, 0.6, 1.7), o = plain(new THREE.Mesh(new THREE.PlaneGeometry(s, s), lamp.poolMat)); o.rotation.x = -Math.PI / 2; o.position.set(q.x, 0.03, q.y); lamp.pools.add(o);
      const g = new THREE.Group(); g.position.set(q.x, H * K - 0.03, q.y); marks.add(g);
      if (kind === "spots") plain(cyl(g, 0.08, 0.08, 0.02, lamp.mat)); else { cyl(g, 0.012, 0.012, 0.3, M.brass, 0, -0.27); plain(ball(g, 0.14, lamp.mat, 0, -0.38, 0)); }
      const low = kind === "spots" ? 0.05 : 0.38; lamp.src.push({ x: q.x, z: q.y, lo: 1.42 - low * 0.6, hi: H * K - 0.03 - low, cone: kind === "spots" }); halo(lamp, kind === "spots" ? 0.42 : 0.85, q.x, H * K - 0.03 - low, q.y);
      zone(g, 0.4, 0.5, 0.4, 0, -0.2, 0, () => tap(d), { d, inRoom: true });
    }
    lamp.x = pts.reduce((s, q) => s + q.x, 0) / pts.length; lamp.z = pts.reduce((s, q) => s + q.y, 0) / pts.length; d.at = V3(lamp.x, 0.05, lamp.z); d.ceiling = true;
  }

  /** Вода на полу или дым под потолком: появляется, когда датчик сработал. */
  function hazard(d, p) {
    const water = d.role === "sensor_leak", g = new THREE.Group(), i = roomOf(p); let seen = 0;
    if (water) { // лужа растекается от датчика и не проходит сквозь стены
      const edge = Array.from({ length: 48 }, (_, n) => {
        const a = n / 24 * Math.PI, u = { x: Math.cos(a), y: Math.sin(a) }, far = 0.62 + 0.16 * Math.sin(3 * a + 1) + 0.09 * Math.sin(5 * a); let r = 0.05;
        while (r < far && (i < 0 || inside(polys[i], p.x + u.x * (r + T), p.y + u.y * (r + T)))) r += 0.03;
        return new THREE.Vector2(u.x * r, -u.y * r);
      });
      const o = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(edge)), own(new THREE.MeshStandardMaterial({ color: 0x4f9fd6, roughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.62, depthWrite: false })));
      o.rotation.x = -Math.PI / 2; o.position.y = 0.022; g.add(o);
    } else {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const x = c.getContext("2d"), fade = x.createRadialGradient(64, 64, 4, 64, 64, 64);
      fade.addColorStop(0, "rgba(255,255,255,.75)"); fade.addColorStop(0.5, "rgba(255,255,255,.34)"); fade.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = fade; x.fillRect(0, 0, 128, 128);
      const m = own(new THREE.SpriteMaterial({ map: own(new THREE.CanvasTexture(c)), color: 0x70747b, transparent: true, depthWrite: false }));
      [[0, 1.2, 0, 1.3], [0.5, 1.3, 0.15, 1], [-0.45, 1.28, 0.12, 1.1], [0.1, 1.3, -0.45, 1], [-0.1, 1.25, 0.5, 0.9], [-0.15, 0.8, 0.02, 0.75], [0.05, 0.45, 0.05, 0.5]].forEach(([px, y, z, r]) => { const o = new THREE.Sprite(m); o.position.set(px, y, z); o.scale.set(r, r, 1); g.add(o); });
    }
    g.position.set(p.x, 0, p.y); g.traverse((o) => { o.castShadow = o.receiveShadow = false; }); g.userData.hazard = 1; scene.add(g);
    animate(() => seen, (v) => { seen = v; g.visible = v > 0.01; g.scale.set(Math.max(v, 0.01), water ? 1 : Math.max(v, 0.01), Math.max(v, 0.01)); }, () => (d.on && !d.lost ? 1 : 0), 2.5);
  }

  // ---------- отопление: у всего, что греет, есть настенный термостат ----------
  // hangs наполняют и обычные телевизор с кондиционером, и приборы
  /** Свободное место у двери: туда термостат вешают и в жизни. */
  function besideDoor(i, only = null, half = 0.1) {
    const r = rooms[i], same = (e, o) => Math.hypot(e.a.x - o.a.x, e.a.y - o.a.y) + Math.hypot(e.b.x - o.b.x, e.b.y - o.b.y) < 0.01;
    const holes = floor.items.filter((it) => it.type === "door" || it.type === "window").map((it) => ({ door: (it.type === "door" || (it.kind === "balcony" && isBalcony(r))) && (!only || it === only), w: it.w || OPENING[it.type] || 1, e: nearWall(r, it) })).filter((h) => h.e.dist < 0.25);
    const things = floor.items.filter((it) => furniture.FURNITURE[it.type] && !["rug", "coffee"].includes(it.type)).map((it) => { const l = furniture.sizeLimits(it.type); return footprint(it, (it.w || l.w0) + 0.2, (it.d || l.d0) + 0.3); });
    const spot = (e, t, gap = 0.5) => {
      if (t < half + 0.08 || t > e.len - half - 0.08 || holes.some((h) => same(h.e, e) && Math.abs(h.e.t - t) < h.w / 2 + half + 0.06)) return null;
      const x = e.a.x + e.u.x * t, y = e.a.y + e.u.y * t, q = { x: x + e.n.x * 0.12, y: y + e.n.y * 0.12 };
      // за открытой створкой панель не видно
      if (swings.some((s) => { if (s.room !== i) return false; const j = nearWall(r, s.hinge), door = nearWall(r, s); return same(j, e) && Math.abs(j.t - t) < s.reach + 0.12 && (t - j.t) * (door.t - j.t) <= 0; })) return null;
      // распахнутая створка стоит поперёк своей стены и может закрыть соседнюю у угла
      if (swings.some((s) => { if (s.room !== i) return false; const j = nearWall(r, s.hinge), k = clamp((q.x - j.x) * j.n.x + (q.y - j.y) * j.n.y, 0, s.reach); return !same(j, e) && Math.hypot(q.x - j.x - j.n.x * k, q.y - j.y - j.n.y * k) < half + 0.5; })) return null; // за ней прибор ещё и не видно
      if (hangs.some((o) => Math.hypot(o.x - x, o.y2 - y) < half + 0.2) || things.some((f) => inside(f, q.x, q.y))) return null;
      if (Object.entries(floor.devices).some(([id, o]) => Math.hypot(o.x - x, o.y - y) < (modelAt(id, o) === "tv" ? 0.85 : gap))) return null;
      return { ...e, t, x, y };
    };
    for (let n = 0; n < 7; n++) for (const h of holes) if (h.door) for (const s of [1, -1]) { const got = spot(h.e, h.e.t + s * (h.w / 2 + half + 0.14 + n * 0.22)); if (got) return got; }
    if (only) return null;
    // у двери занято: ближайшее к ней свободное место на любой стене
    const doors = holes.filter((h) => h.door), far = (q) => Math.min(...doors.map((h) => Math.hypot(h.e.x - q.x, h.e.y - q.y)), 99);
    const rest = polys[i].flatMap((a, n) => { const b = polys[i][(n + 1) % polys[i].length], len = Math.hypot(b.x - a.x, b.y - a.y); return Array.from({ length: Math.floor(len / 0.1) }, (_, k) => ({ x: a.x + (b.x - a.x) * k * 0.1 / len, y: a.y + (b.y - a.y) * k * 0.1 / len })); }).sort((a, b) => far(a) - far(b));
    for (const q of rest) { const e = nearWall(r, q), got = spot(e, e.t, 0.3); if (got) return got; }
    return null;
  }
  /** Панель или датчик попали на дверь, окно или их рамку: сдвигаем вдоль стены на ближайшее свободное место. */
  function clearOf(wall, half, rim = 0.1, alone = false) { // rim - запас от проёма (у окна с карнизом больше), alone - прибор выше остальных, соседи не мешают
    if (!wall) return wall;
    const holes = floor.items.filter((it) => OPENING[it.type] && Math.abs((it.x - wall.a.x) * wall.n.x + (it.y - wall.a.y) * wall.n.y) < 0.2).map((it) => ({ t: (it.x - wall.a.x) * wall.u.x + (it.y - wall.a.y) * wall.u.y, w: (it.w || OPENING[it.type]) / 2 }));
    const busy = alone ? [] : [ // что уже висит с этой стороны стены: соседняя комната не в счёт
      ...hangs.filter((o) => Math.sin(o.g.rotation.y) * wall.n.x + Math.cos(o.g.rotation.y) * wall.n.y > 0.9).map((o) => ({ x: o.x, y: o.y2, r: 0.2 })),
      ...floor.items.filter((it) => it.type === "picture" && (it.x - wall.a.x) * wall.n.x + (it.y - wall.a.y) * wall.n.y > 0).map((it) => ({ x: it.x, y: it.y, r: (it.w || 0.6) / 2 + 0.1 })),
    ];
    const at = (t) => ({ ...wall, t, x: wall.a.x + wall.u.x * t, y: wall.a.y + wall.u.y * t });
    const good = (t) => t > half + T / 2 + 0.04 && t < wall.len - half - T / 2 - 0.04 && !holes.some((h) => Math.abs(h.t - t) < h.w + half + rim) && !busy.some((o) => Math.hypot(o.x - at(t).x, o.y - at(t).y) < half + o.r);
    if (!holes.some((h) => Math.abs(h.t - wall.t) < h.w + half + rim)) return wall;
    for (let s = 0.02; s < wall.len; s += 0.02) for (const k of [1, -1]) if (good(wall.t + s * k)) return at(wall.t + s * k);
    return wall;
  }
  function thermostat(d, wall) {
    const g = new THREE.Group(), c = document.createElement("canvas"), x = wall.x + wall.n.x * T / 2, z = wall.y + wall.n.y * T / 2; c.width = c.height = 128;
    const pen = c.getContext("2d"), map = own(new THREE.CanvasTexture(c)); map.colorSpace = THREE.SRGBColorSpace;
    bar(g, 0.19, 0.19, 0.012, M.brass, 0, -0.095, 0.006, 0.02); bar(g, 0.18, 0.18, 0.026, M.graphite, 0, -0.09, 0.013, 0.02);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), own(new THREE.MeshBasicMaterial({ map, toneMapped: false }))); face.position.z = 0.0275; g.add(face);
    g.position.set(x, 0.86, z); g.rotation.y = Math.atan2(wall.n.x, wall.n.y); house.add(g); hangs.push({ g, y: 0.86, top: 1.4, x: wall.x, y2: wall.y });
    zone(g, 0.36, 0.36, 0.12, 0, 0, 0.05, () => tap(d), { d }); d.at = V3(x + wall.n.x * 0.05, 0.95, z + wall.n.y * 0.05); d.high = true;
    d.screen = (value, note) => {
      pen.fillStyle = "#0d1014"; pen.fillRect(0, 0, 128, 128); pen.textAlign = "center"; pen.fillStyle = d.on ? "#ffb066" : "#8b929c";
      pen.font = "600 56px Onest, Roboto, sans-serif"; pen.fillText(value, 68, 74); pen.font = "400 20px Onest, Roboto, sans-serif"; pen.fillText(note, 64, 106); map.needsUpdate = true; stir();
    };
  }

  // ---------- выключатели: у двери каждой комнаты, где есть свет, и у входа для двора ----------
  const FIXTURES = ["flood", "stairlight", "track", "strip", "spots", "lamp", "sconce"], ROCKERS = 3, boards = [];
  /** Экран домофона в доме у входа. */
  let bell = null;
  const answer = () => { if (api.door?.()) return api.onDoor(); const d = devices.find((o) => o.model === "doorbell"); if (d && opens(d)) tap(d); else tell("Экран домофона"); };
  function monitor(wall) {
    const g = new THREE.Group(), c = document.createElement("canvas"); c.width = 256; c.height = 160;
    const pen = c.getContext("2d"), map = own(new THREE.CanvasTexture(c)); map.colorSpace = THREE.SRGBColorSpace;
    bar(g, 0.332, 0.232, 0.012, M.brass, 0, -0.116, 0.006, 0.018); bar(g, 0.32, 0.22, 0.026, M.graphite, 0, -0.11, 0.013, 0.018);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.272, 0.17), own(new THREE.MeshBasicMaterial({ map, toneMapped: false }))); face.position.z = 0.0275; g.add(face);
    g.position.set(wall.x + wall.n.x * T / 2, 0.9, wall.y + wall.n.y * T / 2); g.rotation.y = Math.atan2(wall.n.x, wall.n.y); house.add(g); hangs.push({ g, y: 0.9, top: 1.42, x: wall.x, y2: wall.y });
    zone(g, 0.46, 0.4, 0.12, 0, 0, 0.05, answer, { say: "Домофон" });
    bell = (rings) => {
      bell.rings = rings;
      const sky = pen.createLinearGradient(0, 0, 0, 160); sky.addColorStop(0, rings ? "#7a5a22" : "#152132"); sky.addColorStop(1, rings ? "#3a2a10" : "#0b1017"); pen.fillStyle = sky; pen.fillRect(0, 0, 256, 160);
      pen.fillStyle = rings ? "#ffe1a3" : "#5d7590"; pen.beginPath(); pen.arc(128, 58, 20, 0, 7); pen.fill(); pen.beginPath(); pen.ellipse(128, 112, 40, 28, 0, Math.PI, 0); pen.fill(); // человек у двери
      pen.fillStyle = "#0b0e12d9"; pen.fillRect(0, 122, 256, 38); pen.fillStyle = rings ? "#ffe1a3" : "#c9d3de"; pen.textAlign = "center"; pen.font = "600 22px Onest, Roboto, sans-serif"; pen.fillText(rings ? "Звонят в дверь" : "Домофон", 128, 149);
      map.needsUpdate = true; stir();
    };
    bell(false); Object.assign(bell, { room: roomOf({ x: wall.x + wall.n.x * 0.3, y: wall.y + wall.n.y * 0.3 }), at: V3(wall.x + wall.n.x * 0.05, 1.02, wall.y + wall.n.y * 0.05) });
  }
  const boardWidth = (keys) => Math.min(ROCKERS, keys) * 0.11 + 0.03;
  // у лестницы два выключателя, наверху и внизу: второй управляет лампой соседнего этажа
  const distant = floor.items.length && !Object.entries(floor.devices).some(([id, p]) => modelAt(id, p) === "stairlight") ? stairs.filter((s) => s.to != null && roomOf(s.it) >= 0)
    .flatMap((s) => Object.entries(plan.floors[s.to].devices).filter(([id, p]) => modelAt(id, p) === "stairlight").map(([id]) => ({ id, name: api.name(id), role: api.role(id), model: "stairlight", room: roomOf(s.it), live: [], on: false, position: 100, distant: true }))) : [];
  const entrance = floor.items.find((it) => it.type === "door" && !it.kind && outerWall(it)?.dist < 0.25);
  /** Свободное место на фасаде рядом с входной дверью. */
  const outsideSpot = () => {
    const out = outerWall(entrance), half = (entrance.w || OPENING.door || 1) / 2;
    return [0.3, 0.5, 0.7, 0.9].flatMap((s) => [half + s, -half - s]).map((s) => ({ ...out, x: out.x + out.u.x * s, y: out.y + out.u.y * s, at: out.t + s }))
      .find((q) => q.at > 0.2 && q.at < out.len - 0.2 && !hangs.some((o) => Math.hypot(o.x - q.x, o.y2 - q.y) < 0.3) && !Object.values(floor.devices).some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 0.35) && !floor.items.some((it) => it !== entrance && OPENING[it.type] && Math.hypot(it.x - q.x, it.y - q.y) < (it.w || OPENING[it.type]) / 2 + 0.2));
  };
  /** Рамка с клавишами. Место занимаем сразу, чтобы рядом не повесить термостат; лампы раздаём, когда они построены. */
  function board(wall, room, yard, off = 0) {
    if (!wall) return;
    const g = new THREE.Group(); g.position.set(wall.x + wall.n.x * (T / 2 + off), 0.86, wall.y + wall.n.y * (T / 2 + off)); g.rotation.y = Math.atan2(wall.n.x, wall.n.y); house.add(g);
    hangs.push({ g, y: 0.86, top: 1.2, x: wall.x, y2: wall.y }); boards.push({ g, room, yard });
  }
  // то, что нарисовано на чертеже: розетки, выключатели, свет группами. Придумывать своё рядом с ним уже не нужно
  const drafts = [], ordinary = [], fixtures = floor.fixtures || [], has3 = (type) => fixtures.some((f) => f.type === type);
  const eng = studio.engineering({ THREE, S, M, k, furniture, floor, rooms, roomOf, nearWall, outerWall, T, top: H * K, house, marks, hangs, zone, halo, tap, own, poolTex, windows, curtainOn, tulleOn, thermostat, monitor, animate, bulky });
  fixtures.forEach((fx, n) => {
    const model = eng.modelOf(fx), role = fx.entity ? api.role(fx.entity) || "other" : "", room = roomOf(fx), base3 = { fix: fx, model, room, live: [], position: 100, on: false, bright: 1, at: V3(fx.x, 1, fx.y) };
    if (fx.type === "switch") { const g = eng.hang(fx, eng.heightOf(fx)); if (g) boards.push({ g, room, keys: fx.keys || [[]], fix: fx }); return; }
    if (!fx.entity) { const key = `${floor.name}|fix|${fx.type}|${fx.x}|${fx.y}`, d = { ...base3, id: "", key, role: model === "curtain" ? "cover" : "", planned: true, watch: true, name: eng.nameOf(fx) }; if (d.role) d.position = memory.get(key, 100); else d.on = memory.get(key, false); eng.put(d, fx); if (d.lamp || d.role) drafts.push(d); d.live.forEach((f) => f(d.on, 1)); return; }
    const d = { ...base3, id: fx.entity, role, name: api.name(fx.entity), call: fx.name || null, watch: furniture.WATCH_ONLY.includes(model) || role.startsWith("sensor_") }; d.name = d.call || d.name;
    if (!eng.put(d, fx)) ordinary.push([fx.entity, { x: fx.x, y: fx.y, rot: fx.rot }]); else devices.push(d);
  });
  eng.finish(devices);
  {
    const lit = new Map(); [...Object.entries(floor.devices).filter(([id, p]) => FIXTURES.includes(modelAt(id, p))).map(([, p]) => roomOf(p)), ...distant.map((d) => d.room)].forEach((i) => lit.set(i, (lit.get(i) || 0) + 1));
    if (lit.has(-1) && entrance) { // двор: один выключатель в доме у входа, второй снаружи
      const i = rooms.findIndex((r) => nearWall(r, entrance).dist < 0.25);
      board(i >= 0 && (besideDoor(i, entrance) || besideDoor(i)), i, true);
      board(outsideSpot(), -1, true, 0.045);
    }
    if (!has3("switch")) lit.forEach((keys, i) => { if (i >= 0) board(besideDoor(i, null, boardWidth(keys) / 2), i, false); });
  }
  // домофон: экран в доме у входа, а если панели на плане нет, то и она сама у двери снаружи
  if (entrance) {
    const drawn = Object.entries(floor.devices).some(([id, p]) => modelAt(id, p) === "doorbell"), i = rooms.findIndex((r) => nearWall(r, entrance).dist < 0.25);
    if (i >= 0 && (drawn || api.door?.()) && !has3("intercom")) { const spot = besideDoor(i, entrance, 0.18) || besideDoor(i, null, 0.18); if (spot) monitor(spot); }
    const out = !drawn && api.door?.() ? outsideSpot() : null;
    if (out) {
      const g = furniture.build(k, "doorbell").group; g.position.set(out.x + out.n.x * T / 2, 0.6, out.y + out.n.y * T / 2); g.rotation.y = Math.atan2(out.n.x, out.n.y); house.add(g); hangs.push({ g, y: 0.6, top: 1.15, x: out.x, y2: out.y });
      zone(g, 0.36, 0.5, 0.2, 0, 0.18, 0.05, () => api.onDoor(), { say: "Звонок" });
    }
  }
  /** Пару секунд видно, какие лампы на этом выключателе: к ним тянутся линии. Внутри комнаты они мешали бы. */
  const rays = new THREE.Group(), rayMat = own(new THREE.MeshBasicMaterial({ color: 0xffc873, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false })); let raysOff = 0; rays.userData.hazard = 1; scene.add(rays);
  const trace = (from, list) => {
    rays.children.forEach((o) => o.geometry.dispose()); rays.clear(); clearTimeout(raysOff); if (indoor() || compact) return;
    const a = from.getWorldPosition(V3(0, 0, 0));
    for (const d of list) if (d.at) { const b = d.at, o = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, a.distanceTo(b)), rayMat); o.position.addVectors(a, b).multiplyScalar(0.5); o.lookAt(b); o.renderOrder = 60; rays.add(o); }
    raysOff = setTimeout(() => { rays.visible = false; stir(); }, 2500); rays.visible = true; stir();
  };
  /** Нажатие на клавишу: если горит хоть одна её лампа, гасим все, иначе включаем все. */
  const flip = (list, title, from) => {
    const mine = list.filter((d) => d.planned || (can(d) && !d.lost)), on = mine.some((d) => d.on); if (!mine.length) return tell(`${title}: нет связи`);
    mine.filter((d) => d.on === on).forEach((d) => (d.planned ? pretend(d) : command(d, !on))); tell(`${title}: ${on ? "выключено" : "включено"}`); trace(from, mine);
  };
  /** Выключатель с чертежа: каждая клавиша ведёт свои группы света, где бы они ни были. */
  const wireDrawn = ({ g, keys, fix }) => {
    const all = [...devices, ...drafts].filter((d) => d.lamp && d.fix), step = keys.length > 1 ? 0.075 : 0.09, w = keys.length * step + 0.018, master = fix.kind === "master", title = fix.name || (master ? "Выключить весь свет" : "Выключатель"), lampsOf = (key) => (master && !key.length ? [...devices, ...drafts].filter((d) => d.lamp) : all.filter((d) => d.fix.group && key.includes(d.fix.group)));
    bar(g, w + 0.008, 0.108, 0.007, M.brass, 0, -0.054, 0.0035, 0.004); bar(g, w, 0.1, 0.012, M.graphite, 0, -0.05, 0.006, 0.006);
    keys.forEach((key, n) => {
      const list = lampsOf(key), o = new THREE.Group(), x = (n - (keys.length - 1) / 2) * step, light = own(new THREE.MeshBasicMaterial({ toneMapped: false })), lit = () => list.some((d) => d.on && !d.lost), show = () => { light.color.set(lit() ? 0xffc873 : 0x4a4740); };
      o.position.set(x, 0, 0.012); g.add(o); bar(o, step - 0.008, 0.084, 0.01, master ? M.brass : M.graphiteMatte, 0, -0.042, 0.003, 0.004); bar(o, 0.02, 0.005, 0.003, light, 0, 0.026, 0.009, 0.001);
      if (fix.kind === "dimmer") cyl(o, 0.02, 0.02, 0.014, M.brass, 0, -0.007, 0.012).rotation.x = Math.PI / 2;
      let tilt = 0; animate(() => tilt, (v) => { tilt = v; o.rotation.x = v; }, () => (lit() ? 0.07 : -0.07), 18); list.forEach((d) => d.live.push(show)); show();
      const call = () => (list.length === 1 ? list[0].name : list.length ? `${title}: ${[...new Set(list.map((d) => d.name))].slice(0, 3).join(", ")}` : `${title}: его свет на чертеже не отмечен`);
      zone(g, step, 0.16, 0.08, x, 0, 0.04, () => (list.length ? (master ? list.filter((d) => d.on).length ? flip(list, title, g) : tell("Весь свет уже выключен") : flip(list, call(), g)) : tell(call())), { inRoom: true, say: call });
    });
    const every = [...new Set(keys.flatMap(lampsOf))]; if (every.length) zone(g, Math.max(0.3, w), 0.3, 0.1, 0, 0, 0.04, () => (master && !every.some((d) => d.on) ? tell("Весь свет уже выключен") : flip(every, title, g)), { fromAfar: true });
  };
  function wire(plate) {
    if (plate.keys) return wireDrawn(plate); const { g, room, yard } = plate;
    const lamps = [...devices, ...distant].filter((d) => FIXTURES.includes(d.model) && d.room === (yard ? -1 : room)); if (!lamps.length) return;
    const title = yard ? "Свет во дворе" : api.roomName?.(rooms[room]) || rooms[room].name || "Свет";
    const keys = yard ? [lamps] : lamps.length > ROCKERS ? [...lamps.slice(0, ROCKERS - 1).map((d) => [d]), lamps.slice(ROCKERS - 1)] : lamps.map((d) => [d]), step = 0.11, w = boardWidth(keys.length);
    bar(g, w + 0.012, 0.19, 0.012, M.brass, 0, -0.095, 0.006, 0.014); bar(g, w, 0.178, 0.02, M.graphite, 0, -0.089, 0.01, 0.014);
    keys.forEach((list, n) => {
      const key = new THREE.Group(), x = (n - (keys.length - 1) / 2) * step, light = own(new THREE.MeshBasicMaterial({ toneMapped: false })), show = () => { light.color.set(list.some((d) => d.on && !d.lost) ? 0xffc873 : 0x4a4740); };
      key.position.set(x, 0, 0.02); g.add(key); bar(key, step - 0.014, 0.148, 0.014, M.graphiteMatte, 0, -0.074, 0.004, 0.008); bar(key, 0.036, 0.009, 0.004, light, 0, 0.044, 0.012);
      let tilt = 0; animate(() => tilt, (v) => { tilt = v; key.rotation.x = v; }, () => (list.some((d) => d.on) ? 0.09 : -0.09), 18);
      list.forEach((d) => d.live.push(show)); show();
      zone(g, step, 0.3, 0.1, x, 0, 0.05, () => flip(list, list.length > 1 ? (yard ? title : `${title}, остальной свет`) : list[0].name, g), { inRoom: true, say: () => (list.length > 1 ? (yard ? title : `${title}, остальной свет`) : list[0].name) });
    });
    zone(g, Math.max(0.36, w), 0.36, 0.12, 0, 0, 0.05, () => flip(lamps, yard ? title : `${title}, свет`, g), { fromAfar: true }); // издалека по одной клавише не попасть
  }

  const local2 = (g, ahead) => ({ x: g.position.x + Math.sin(g.rotation.y) * ahead, z: g.position.z + Math.cos(g.rotation.y) * ahead });
  /** Датчик открытия на створке без мотора: положение берём из Home Assistant, а не из памяти планшета. */
  const sense = (d, o) => { if (d && o) { d.senses = o; o.sensor = d; } };
  const gates = []; // ворота из Home Assistant: двигают створки у заезда, а если заезда нет, стоят коробкой привода
  const watchOnly = (role, model) => furniture.WATCH_ONLY.includes(model) || role.startsWith("sensor_") || model === "sensor";
  /** Зона нажатия по габариту: на маленькие приборы попасть пальцем проще. */
  const touch = (d, g, box) => zone(g, box.w, box.h, box.d, 0, box.y, box.z, () => tap(d), { d });
  for (const { it, b, box } of linked) {
    const role = api.role(it.entity) || "other", g = b.group, at = g.getWorldPosition(V3(0, 0, 0)), wall = furniture.HUNG.includes(it.type);
    const d = { id: it.entity, role, model: it.type, name: api.name(it.entity), room: roomOf(it), live: b.live, flaps: b.flaps, position: 100, on: false, at: V3(at.x, wall ? 0.9 : Math.min(at.y + box.y * g.scale.y + 0.3, 0.95), at.z), high: wall, watch: watchOnly(role, it.type) };
    d.call = it.name || (it.type === "custom" ? null : furniture.FURNITURE[it.type][0]); d.name = d.call || d.name; // «Холодильник», а не «Розетка 3»
    if (it.type === "washer") d.stack = g.position;
    devices.push(d); touch(d, g, box);
  }
  for (const [id, p] of [...Object.entries(floor.devices), ...ordinary]) {
    const role = api.role(id) || "other"; if (role === "remote") continue; // ИК-пульт видит только монтажник на чертеже
    const name = api.name(id), picked = modelAt(id, p), model = picked === "roller" ? "curtain" : picked, i = roomOf(p);
    const d = { id, role, model, name, room: i, live: [], position: 100, on: false, at: V3(p.x, 1, p.y), watch: watchOnly(role, model) };
    d.roller = picked === "roller" || !p.model && /рулон|жалюзи|roller|blind/i.test(name);
    devices.push(d);
    if (["flood", "stairlight", "track", "strip", "spots", "lamp"].includes(model)) { lampAt(d, p, model); continue; }
    if (model === "gate" && i < 0) { gates.push({ d, p }); continue; }
    if (model === "thermostat") { // тёплый пол: на плане отмечен сам термостат
      const wall = clearOf(i >= 0 ? nearWall(rooms[i], p) : outerWall(p), 0.1); if (wall) thermostat(d, wall); continue;
    }
    if (role === "sensor_contact") {
      const all = [...openings, ...windows]; sense(d, all[openingFor(all.map((o) => (o.motor || o.sensor || o.fixed ? null : { x: o.at.x, y: o.at.y, w: o.w || 0.8 })), p)]);
    }
    if (model === "leak" || model === "smoke") hazard(d, p);
    if (model === "smoke") { // на потолке: сверху не видно, как и люстры
      const g = new THREE.Group(); g.position.set(p.x, H * K - 0.03, p.y); marks.add(g); cyl(g, 0.09, 0.075, 0.04, mat(0xf2f2f0, 0.5), 0, -0.02); d.at = V3(p.x, 1.25, p.y); d.high = d.ceiling = true; continue;
    }
    if (model === "curtain") {
      const win = windows.filter((w) => !w.curtain).map((w) => [Math.hypot(w.x - p.x, w.y - p.y), w]).sort((a, b) => a[0] - b[0])[0];
      if (win && win[0] < 2.2 && (i < 0 || win[1].room === i)) { curtainOn(win[1], d); d.at = V3(win[1].x, 0.95, win[1].y); d.high = true; d.room = win[1].room; continue; }
      if (i >= 0) { const w = nearWall(rooms[i], p), g = new THREE.Group(); drape(g, Math.min(1.4, w.len - 0.6), 0.09, d); onWall(g, w.x + w.n.x * T / 2, 0, w.y + w.n.y * T / 2, Math.atan2(w.n.x, w.n.y)); d.at = V3(w.x, 0.95, w.y); d.high = true; }
      continue;
    }
    const line = model === "dishwasher" && floor.items.find((it) => it.type === "kitchen" && Math.hypot(it.x - p.x, it.y - p.y) < (it.w || 2.4) / 2 + 0.6), b = furniture.build(k, model, line ? { look: { ...line.look, shape: "built" } } : model === "fridge" ? { look: hinges(p, i) } : {}), g = b.group; d.live = b.live;
    const lift = furniture.MOUNTED[model]; let near = i >= 0 ? (p.rot != null && nearWall(rooms[i], p, lookOf(p.rot))) || nearWall(rooms[i], p) : lift !== undefined ? outerWall(p) : null;
    if (lift !== undefined && near) { // висит на ближайшей стене
      if (model === "sensor" || model === "sconce") near = clearOf(near, 0.07);
      if (model === "ac") near = clearOf(near, 0.5, 0.28, true); // карниз со шторой шире окна
      const x = near.x + near.n.x * T / 2, z = near.y + near.n.y * T / 2, ry = Math.atan2(near.n.x, near.n.y); g.position.set(x, lift, z); g.rotation.y = ry; house.add(g);
      d.hang = { g, y: lift, top: { ac: 2, tv: 0.8, sconce: 1.55, sensor: 1.4, doorbell: 1.15, camera: 2.2 }[model] ?? lift }; d.at = V3(x + near.n.x * 0.1, lift + 0.4, z + near.n.y * 0.1);
      if (b.accent) later.push([0, () => accent({ wall: near, ry }, ...b.accent)]);
    } else {
      const rot = p.rot ?? (near ? (Math.round(THREE.MathUtils.radToDeg(Math.atan2(-near.n.x, near.n.y))) + 360) % 360 : 0), back = model === "floorlamp" || model === "leak" ? null : behind(p, rot, backOf(g));
      g.position.set(back?.x ?? p.x, 0, back?.y ?? p.y); g.rotation.y = -THREE.MathUtils.degToRad(rot); house.add(g); bulky.push(g); d.at = V3(g.position.x, 0.9, g.position.z);
      if (model === "microwave") { g.position.y = furniture.topAt(floor.items, p); d.at.y = g.position.y + 0.3; }
      if (model === "washer" || model === "dryer") for (const o of devices) if (o !== d && o.stack && Math.hypot(o.stack.x - g.position.x, o.stack.z - g.position.z) < 0.3) { g.position.y = 0.88; d.at.y = 1.5; } // колонна: сушилка на стиралке
      if (model === "washer" || model === "dryer") d.stack = g.position;
    }
    // под окном: стены сверху показаны ниже настоящих, и подоконник опускается вместе с ними
    if ((model === "radiator" || model === "convector") && floor.items.some((it) => it.type === "window" && !it.kind && Math.hypot(it.x - g.position.x, it.y - g.position.z) < (it.w || OPENING.window) / 2 + 0.3)) tucked.push({ g, fit: 0.44 / new THREE.Box3().setFromObject(g).max.y });
    if (model === "sconce" || model === "floorlamp") {
      const c = local2(g, model === "sconce" ? 0.1 : 0), lo = model === "sconce" ? furniture.MOUNTED.sconce : 1.2, hi = model === "sconce" ? 1.55 : 1.2; d.lamp = { kind: model, room: i, x: c.x, z: c.z, far: 5, pools: new THREE.Group(), mat: null, src: [{ x: c.x, z: c.z, lo, hi }], halos: [] }; halo(d.lamp, 0.7, c.x, hi, c.z);
    }
    if (model === "tv") { const c = local2(g, 0.14); d.shine = { x: c.x, z: c.z, lo: lift + 0.37, hi: 0.8 + 0.37 }; } // включённый экран тоже светит в комнату
    if ((model === "radiator" || model === "convector") && i >= 0) { const spot = besideDoor(i); if (spot) { const { at, high: up } = d; thermostat(d, spot); d.at = at; d.high = up; } } // подпись у самого радиатора, а не у термостата на другой стене
    const box = gauge(g); addFlaps(b, `${floor.name}|${id}`); d.flaps = b.flaps; touch(d, g, box);
  }
  boards.forEach(wire);
  // ---------- розетки, которых нет на чертеже: рядом с техникой, телевизором и у тумбочек ----------
  if (!has3("socket")) {
    const PLUGGED = ["tv", "fridge", "washer", "dryer", "dishwasher", "microwave", "boiler", "speaker", "robot"], set = [];
    const wants = [...devices.filter((d) => PLUGGED.includes(d.model)).map((d) => ({ x: d.at.x, y: d.at.z })), ...floor.items.filter((it) => it.type === "nightstand" || it.type === "sofa" || (!it.entity && PLUGGED.includes(it.type)))];
    const taken = floor.items.filter((it) => furniture.FURNITURE[it.type] && it.type !== "rug" && it.type !== "picture").map((it) => { const l = furniture.sizeLimits(it.type); return footprint(it, (it.w || l.w0) + 0.12, (it.d || l.d0) + 0.2); });
    const gaps = floor.items.filter((it) => OPENING[it.type]);
    for (const p of wants) {
      const i = roomOf(p); if (i < 0) continue; const e = nearWall(rooms[i], p); if (e.dist > 0.9) continue;
      for (const s of [0.35, -0.35, 0.55, -0.55, 0.75, -0.75, 0.95, -0.95, 1.2, -1.2]) {
        const t = e.t + s, x = e.a.x + e.u.x * t, y = e.a.y + e.u.y * t; if (t < 0.2 || t > e.len - 0.2) continue;
        if (set.some((o) => Math.hypot(o.x - x, o.y - y) < 0.9) || gaps.some((o) => Math.hypot(o.x - x, o.y - y) < (o.w || OPENING[o.type]) / 2 + 0.15) || taken.some((f) => inside(f, x + e.n.x * 0.12, y + e.n.y * 0.12))) continue;
        if (Object.values(floor.devices).some((o) => Math.hypot(o.x - x, o.y - y) < 0.4)) continue;
        set.push({ x, y }); const g = new THREE.Group(); g.position.set(x + e.n.x * T / 2, 0.24, y + e.n.y * T / 2); g.rotation.y = Math.atan2(e.n.x, e.n.y); house.add(g);
        const black = mat(0x0d0f12); bar(g, 0.13, 0.13, 0.016, M.graphite, 0, -0.065, 0.008, 0.012); const well = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.004, 20), M.graphiteMatte); well.rotation.x = Math.PI / 2; well.position.z = 0.017; g.add(well);
        const edge = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.0035, 6, 24), M.brass); edge.position.z = 0.018; g.add(edge); [-0.016, 0.016].forEach((o) => bar(g, 0.011, 0.011, 0.003, black, o, -0.0055, 0.0205, 0.002)); break;
      }
    }
  }
  later.sort((a, b) => a[0] - b[0]).forEach(([, make]) => make());

  // ---------- двор ----------
  // в подвале и в квартире вокруг просто пустота, у дома с участком - лес, посёлок или другой фон, см. around.js
  const fadeMat = own(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false })), scenic = !cellar && plan.yard !== false; let site = null, town = null, setting = "";
  if (!scenic) {
    const R = span * 0.9 + 16, ring = Array.from({ length: 64 }, (_, i) => ({ x: mid.x + Math.cos(i / 32 * Math.PI) * R, y: mid.y + Math.sin(i / 32 * Math.PI) * R }));
    sheet(ring, wells, cellar || plan.yard === false ? k.grass(0x2c303a) : k.grass(0x2f5233), cellar ? -0.02 : -0.12);
    fadeMat.map = k.fade ||= (() => { const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d"), l = x.createRadialGradient(128, 128, 50, 128, 128, 122); l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(1, "rgba(255,255,255,1)"); x.fillStyle = l; x.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); })();
    const fade = new THREE.Mesh(new THREE.PlaneGeometry(2 * R + 1, 2 * R + 1), fadeMat); fade.rotation.x = -Math.PI / 2; fade.position.set(mid.x, cellar ? -0.012 : -0.09, mid.y); house.add(fade);
  } else {
    {
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, yard = new THREE.Group(), from = [barriers, trees, movers].map((l) => l.length); house.add(yard); courts.push(yard);
      const paths = fronts.map((f) => ({ ...f, dx: Math.sin(f.ry), dy: Math.cos(f.ry) }));
      for (const f of paths) { // плиты к двери и кашпо по бокам
        const g = new THREE.Group(); g.position.set(f.x, 0, f.y); g.rotation.y = f.ry; yard.add(g);
        for (let i = 0; i < 5; i++) bar(g, 1.3, 0.05, 0.52, M.paving, 0, -0.12, 0.4 + i * 0.62, 0.02);
        [-1, 1].forEach((s) => { const x = f.x + f.dy * s * 0.85 + f.dx * 0.24, y = f.y - f.dx * s * 0.85 + f.dy * 0.24; trees.push({ x1: x - 0.28, x2: x + 0.28, y1: y - 0.28, y2: y + 0.28 }); bar(g, 0.36, 0.34, 0.3, M.graphite, s * 0.85, -0.12, 0.24, 0.02); for (let i = 0; i < 6; i++) k.add(g, new THREE.IcosahedronGeometry(0.08 + rnd() * 0.05, 2), mat([0x3f6b45, 0x567d4c, 0x2f5a3c][i % 3]), s * 0.85 + (rnd() - 0.5) * 0.22, 0.26 + rnd() * 0.1, 0.24 + (rnd() - 0.5) * 0.14); });
      }
      // участок: забор с калиткой у дорожки, за ним тротуар и дорога
      // машина во дворе: участок раздвигается, чтобы она поместилась, и к улице ведёт заезд с воротами
      const parked = floor.items.filter((it) => it.type === "car" && roomOf(it) < 0).map((it) => { const l = furniture.sizeLimits("car"), at = footprint(it, it.w || l.w0, it.d || l.d0), x = at.map((q) => q.x), y = at.map((q) => q.y); return { x1: Math.min(...x), x2: Math.max(...x), y1: Math.min(...y), y2: Math.max(...y) }; });
      parkedAt.push(...parked);
      const lot = 2.5, B = { x1: Math.min(low.x - lot, ...parked.map((c) => c.x1 - 0.8)), x2: Math.max(high.x + lot, ...parked.map((c) => c.x2 + 0.8)), y1: Math.min(low.y - lot, ...parked.map((c) => c.y1 - 0.8)), y2: Math.max(high.y + lot, ...parked.map((c) => c.y2 + 0.8)) }, gate = paths[0], way = !gate ? null : Math.abs(gate.dy) >= Math.abs(gate.dx) ? { x: 0, y: Math.sign(gate.dy) } : { x: Math.sign(gate.dx), y: 0 };
      if (way && parked.length) { // створкам нужно место между машиной и забором
        const room = 1.6; if (way.x > 0) B.x2 = Math.max(B.x2, ...parked.map((c) => c.x2 + room)); else if (way.x < 0) B.x1 = Math.min(B.x1, ...parked.map((c) => c.x1 - room)); else if (way.y > 0) B.y2 = Math.max(B.y2, ...parked.map((c) => c.y2 + room)); else B.y1 = Math.min(B.y1, ...parked.map((c) => c.y1 - room));
      }
      plot = B;
      const drives = !way ? [] : parked.map((c) => (way.x ? { x1: way.x > 0 ? c.x1 - 0.3 : B.x1, x2: way.x > 0 ? B.x2 : c.x2 + 0.3, y1: c.y1 - 0.35, y2: c.y2 + 0.35 } : { x1: c.x1 - 0.35, x2: c.x2 + 0.35, y1: way.y > 0 ? c.y1 - 0.3 : B.y1, y2: way.y > 0 ? B.y2 : c.y2 + 0.3 }))
        .filter((c) => (way.x ? Math.abs((c.y1 + c.y2) / 2 - gate.y) - (c.y2 - c.y1) / 2 : Math.abs((c.x1 + c.x2) / 2 - gate.x) - (c.x2 - c.x1) / 2) > 0.95);
      parkedAt.push(...drives); // ворота тоже должны быть в кадре
      for (const c of drives) { // плиты заезда
        const w = c.x2 - c.x1, d = c.y2 - c.y1, nx = Math.max(1, Math.round(w / 0.85)), ny = Math.max(1, Math.round(d / 0.85));
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) bar(yard, w / nx - 0.03, 0.05, d / ny - 0.03, M.paving, c.x1 + w * (i + 0.5) / nx, -0.155, c.y1 + d * (j + 0.5) / ny, 0.01);
      }
      {
        const run = (x1, y1, x2, y2, holes) => {
          const len = Math.hypot(x2 - x1, y2 - y1), g = new THREE.Group(); g.position.set(x1, 0, y1); g.rotation.y = -Math.atan2(y2 - y1, x2 - x1); yard.add(g);
          const parts = []; let from = 0; for (const [a, b] of [...holes].sort((p, q) => p[0] - q[0])) { parts.push([from, a]); from = Math.max(from, b); } parts.push([from, len]);
          for (const [a, b] of parts) {
            if (b - a > 0.02) { const e = [a, b].map((q) => ({ x: x1 + (x2 - x1) * q / len, y: y1 + (y2 - y1) * q / len })); barriers.push({ a: e[0], b: e[1] }); }
            if (b - a < 0.4) continue; const n = Math.max(1, Math.round((b - a) / 1.4));
            for (let i = 0; i <= n; i++) bar(g, 0.07, 0.62, 0.07, M.graphite, a + (b - a) * i / n, -0.12, 0); for (const y of [0.02, 0.17, 0.32]) bar(g, b - a, 0.1, 0.025, M.walnutDark, (a + b) / 2, y, 0);
          }
        };
        const hole = (x1, y1, x2, y2, on) => { if (!on) return []; const along = (x, y) => Math.abs((x - x1) * Math.sign(x2 - x1) + (y - y1) * Math.sign(y2 - y1)), t = along(gate.x, gate.y); return [[t - 0.9, t + 0.9], ...drives.map((c) => [along(c.x1, c.y1), along(c.x2, c.y2)].sort((p, q) => p - q))]; };
        for (const c of drives) { // распашные ворота: рамка и рейки, как у забора
          const across = way.x ? c.y2 - c.y1 : c.x2 - c.x1, g = new THREE.Group(); g.position.set(way.x ? (way.x > 0 ? B.x2 : B.x1) : (c.x1 + c.x2) / 2, 0, way.x ? (c.y1 + c.y2) / 2 : way.y > 0 ? B.y2 : B.y1); g.rotation.y = Math.atan2(way.x, way.y); yard.add(g);
          const key = `${floor.name}|gate|${Math.round(g.position.x)}|${Math.round(g.position.z)}`, o = { open: memory.get(key, false), part: 1 }, at = { x: g.position.x, y: g.position.z };
          const near = gates.filter((q) => !q.used).map((q) => [Math.hypot(q.p.x - at.x, q.p.y - at.y), q]).sort((p, q) => p[0] - q[0])[0], motor = near && near[0] < 5 ? near[1].d : null;
          if (!motor) { o.wide = true; o.at = at; sense(devices.find((d) => d.role === "sensor_contact" && !d.senses && Math.hypot(d.at.x - at.x, d.at.z - at.y) < 4), o); }
          if (motor) { near[1].used = true; motor.motor = motor.street = motor.yard = true; motor.at = V3(at.x, 0.75, at.y); follow(motor, o, true); }
          const goal = () => (o.open ? 1.5 * partOf(o, motor) : 0), half = across / 2, w = half - 0.07, flash = own(new THREE.MeshBasicMaterial({ color: 0x5a4326, toneMapped: false }));
          for (const s of [-1, 1]) { // створка на своей петле, открывается во двор
            const pivot = new THREE.Group(); pivot.position.x = s * (half - 0.045); g.add(pivot); bar(g, 0.09, 0.76, 0.09, M.graphite, s * half, -0.12, 0);
            [-0.06, 0.5].forEach((y) => bar(pivot, w, 0.045, 0.04, M.graphite, -s * w / 2, y, 0)); [0.022, w - 0.022].forEach((x) => bar(pivot, 0.045, 0.6, 0.04, M.graphite, -s * x, -0.06, 0));
            const n = Math.max(3, Math.round(w / 0.1)); for (let i = 1; i < n; i++) bar(pivot, 0.028, 0.52, 0.02, M.walnutDark, -s * w * i / n, -0.02, 0);
            if (s > 0) bar(pivot, 0.03, 0.05, 0.06, M.brass, -w + 0.022, 0.24, 0);
            let arm = null, rod = null; const reach = Math.min(0.62, w * 0.55), from = { x: s * (half + 0.01), z: -0.15 };
            if (motor) { // привод: корпус у столба, шток толкает створку, на столбе сигнальная лампа
              bar(g, 0.12, 0.05, 0.2, M.graphite, s * half, 0.2, -0.1, 0.01); arm = new THREE.Group(); arm.position.set(from.x, 0.25, from.z); g.add(arm);
              bar(arm, 0.085, 0.1, 0.36, M.graphite, 0, -0.05, 0.17, 0.02); bar(arm, 0.088, 0.012, 0.3, M.brass, 0, 0.012, 0.17, 0.003);
              rod = new THREE.Group(); arm.add(rod); bar(rod, 0.03, 0.03, 1, M.brass, 0, -0.015, 0.5, 0); bar(pivot, 0.05, 0.07, 0.07, M.graphite, -s * reach, 0.215, -0.045, 0.008);
              cyl(g, 0.04, 0.045, 0.03, M.graphite, s * half, 0.64, 0); cyl(g, 0.026, 0.036, 0.06, flash, s * half, 0.67, 0);
            }
            const m = { group: pivot, prop: "rotation", axis: "y", goal: () => -s * goal(), box: [Math.min(0, -s * w), Math.max(0, -s * w), -0.06, 0.55, -0.03, 0.03] }; movers.push(m);
            animate(() => -s * pivot.rotation.y, (v) => {
              pivot.rotation.y = -s * v; if (!arm) return;
              const c = Math.cos(v), k2 = Math.sin(v), dx = pivot.position.x - s * (reach * c + 0.045 * k2) - from.x, dz = -reach * k2 - 0.045 * c - from.z;
              arm.rotation.y = Math.atan2(dx, dz); rod.scale.z = Math.hypot(dx, dz); flash.color.set(Math.abs(v - goal()) > 0.02 ? 0xffa531 : 0x5a4326);
            }, goal, waits(m, () => (motor ? 2.4 : 5)));
            zone(pivot, w, 0.8, 0.3, -s * w / 2, 0.24, 0, motor ? () => push(motor) : byHand(o, "Ворота", () => { o.open = !o.open; memory.set(key, o.open); stir(); }), { d: motor, leaf: true, say: "Ворота" });
          }
          const c1 = Math.cos(g.rotation.y) * half, s1 = Math.sin(g.rotation.y) * half; barriers.push({ a: { x: at.x - c1, y: at.y + s1 }, b: { x: at.x + c1, y: at.y - s1 }, door: o });
        }
        for (const [x1, y1, x2, y2, x, y] of [[B.x1, B.y1, B.x2, B.y1, 0, -1], [B.x1, B.y2, B.x2, B.y2, 0, 1], [B.x1, B.y1, B.x1, B.y2, -1, 0], [B.x2, B.y1, B.x2, B.y2, 1, 0]]) run(x1, y1, x2, y2, hole(x1, y1, x2, y2, way?.x === x && way?.y === y));
      }
      const grown = [];
      for (let n = 0; n < 400 && grown.length < 9; n++) {
        const a = rnd() * 6.283, v = 1 + rnd() * 0.5, x = mid.x + Math.cos(a) * ((high.x - low.x) / 2 + 2.4) * v, y = mid.y + Math.sin(a) * ((high.y - low.y) / 2 + 2.4) * v, s = 0.62 + rnd() * 0.26;
        if (x > low.x - 1.4 && x < high.x + 1.4 && y > low.y - 1.4 && y < high.y + 1.6) continue;
        if (paths.some((f) => { const dx = x - f.x, dy = y - f.y, along = dx * f.dx + dy * f.dy; return along > 0 && Math.abs(dx * f.dy - dy * f.dx) < 1.6; })) continue;
        if ([...parked, ...drives].some((c) => x > c.x1 - 1 && x < c.x2 + 1 && y > c.y1 - 1 && y < c.y2 + 1)) continue;
        if (x < B.x1 + 0.7 || x > B.x2 - 0.7 || y < B.y1 + 0.7 || y > B.y2 - 0.7) continue; // только на своём участке, дальше сажает around.js
        if (grown.some((t) => Math.hypot(t.x - x, t.y - y) < 1.7)) continue;
        grown.push({ x, y, s, pine: grown.length % 2 === 0 }); trees.push({ x1: x - 0.3 * s, x2: x + 0.3 * s, y1: y - 0.3 * s, y2: y + 0.3 * s });
      }
      [barriers, trees, movers].forEach((l, i) => l.slice(from[i]).forEach((o) => { o.yard = true; }));
      // оси улицы: от них around.js ставит дорогу, соседей и горы
      const w = way || { x: 0, y: 1 }, turn = Math.atan2(w.x, w.y), at = { x: w.x ? (w.x > 0 ? B.x2 : B.x1) : (gate || mid).x, y: w.x ? (gate || mid).y : w.y > 0 ? B.y2 : B.y1 }, lotPts = [{ x: B.x1, y: B.y1 }, { x: B.x2, y: B.y1 }, { x: B.x2, y: B.y2 }, { x: B.x1, y: B.y2 }];
      const along = (list) => { const xs = list.map((p) => (p.x - at.x) * Math.cos(turn) - (p.y - at.y) * Math.sin(turn)); return [Math.min(...xs), Math.max(...xs)]; }, [a1, a2] = along(lotPts);
      site = () => { const lawn = new THREE.ShapeGeometry(shapeOf(lotPts, wells)); lawn.rotateX(-Math.PI / 2); const [x1, x2] = along([low, high]), z = (p) => (w.x ? (p.x - at.x) * w.x : (p.y - at.y) * w.y), [z1, z2] = [z(low), z(high)].sort((p, q) => p - q); return { at, turn, a1, a2, house: { x1, x2, z1, z2 }, depth: w.x ? B.x2 - B.x1 : B.y2 - B.y1, mid, lawn, trees: grown, gaps: [...(way ? [[-0.8, 0.8]] : []), ...drives.map((c) => along([{ x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }]))] }; };
    }
  }

  for (const { d, p } of gates.filter((q) => !q.used)) { const b = furniture.build(k, "gate", {}); d.live = b.live; b.group.position.set(p.x, -0.12, p.y); b.group.rotation.y = turnOf(p); house.add(b.group); bulky.push(b.group); courts.push(b.group); d.yard = true; d.at = V3(p.x, 0.75, p.y); }
  courts.forEach((g) => g.traverse((o) => { if (o.material === ghost) o.userData.court = true; }));

  // ---------- потолки (видны изнутри) ----------
  const ceilMat = mat(0xd8d4cc, 0.95), ceils = polys.map((p, i) => { const geo = new THREE.ShapeGeometry(shapeOf(p, shafts.filter(within(p)))); geo.rotateX(Math.PI / 2); geo.scale(1, 1, -1); const o = new THREE.Mesh(geo, rooms[i].finish?.ceiling?.c ? mat(rooms[i].finish.ceiling.c, 0.95) : ceilMat); o.position.y = H * K + 0.02; o.castShadow = true; return o; });
  ceils.forEach((o) => { o.geometry.index && o.geometry.setIndex([...o.geometry.index.array].reverse()); o.geometry.computeVertexNormals(); o.visible = false; scene.add(o); });
  marks.visible = false;

  // габариты вещей для прогулки: пока не склеили
  house.updateMatrixWorld(true);
  const around = (b, pad) => ({ x1: b.min.x - pad, x2: b.max.x + pad, y1: b.min.z - pad, y2: b.max.z + pad });
  const boxes = bulky.flatMap((g) => {
    const list = [], look = (o) => {
      if (o.userData.flap) return; // дверцы, ящики и стулья двигаются: их место считаем отдельно, в movers
      if (o.isMesh && o.material !== ghost) { const b = new THREE.Box3().setFromObject(o, true); if (b.max.y > 0.12 && b.min.y < 1.2) list.push(around(b, 0.11)); }
      o.children.forEach(look);
    }; look(g); if (courts.includes(g)) list.forEach((b) => { b.yard = true; }); return list;
  }); boxes.push(...trees);
  // то, что открывается: габарит створки в её собственных осях
  for (const m of movers) {
    const { group: g } = m, b = new THREE.Box3(), back = new THREE.Matrix4().copy(g.matrixWorld).invert();
    if (m.box) b.set(V3(m.box[0], m.box[2], m.box[4]), V3(m.box[1], m.box[3], m.box[5]));
    else g.traverse((o) => { if (o.isMesh && o.material !== ghost) { o.geometry.boundingBox || o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, o.matrixWorld))); } });
    m.corners = b.isEmpty() ? [] : [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => V3(x, y, z)))); m.root = g.parent.matrixWorld.clone();
  }
  /** Где вещь стоит на полу, если повернуть или выдвинуть её на v: прямоугольник под своим углом. */
  const print = (m, v) => {
    const g = m.group, was = g[m.prop][m.axis]; g[m.prop][m.axis] = v; g.updateMatrix(); const to = new THREE.Matrix4().multiplyMatrices(m.root, g.matrix); g[m.prop][m.axis] = was; g.updateMatrix();
    const axis = V3(1, 0, 0).transformDirection(m.prop === "rotation" && m.axis === "y" ? to : m.root), len = Math.hypot(axis.x, axis.z) || 1, ux = axis.x / len, uy = axis.z / len, r = { ux, uy, a1: 1e9, a2: -1e9, b1: 1e9, b2: -1e9, low: 1e9, top: -1e9 };
    for (const c of m.corners) { const p = c.clone().applyMatrix4(to), a = p.x * ux + p.z * uy, b = -p.x * uy + p.z * ux; r.a1 = Math.min(r.a1, a); r.a2 = Math.max(r.a2, a); r.b1 = Math.min(r.b1, b); r.b2 = Math.max(r.b2, b); r.low = Math.min(r.low, p.y); r.top = Math.max(r.top, p.y); }
    r.solid = m.corners.length > 0 && !(m.yard && lofty()) && r.top > 0.1 && r.low < 1.75; return r;
  };
  const near3 = 0.11, hit2 = (r, x, y, pad = near3) => { if (!r.solid) return false; const a = x * r.ux + y * r.uy, b = -x * r.uy + y * r.ux; return a > r.a1 - pad && a < r.a2 + pad && b > r.b1 - pad && b < r.b2 + pad; };
  /** Место вещи сейчас и весь её путь, пока она едет. Считаем заново, только когда сдвинулась. */
  const printNow = (m) => { const v = m.group[m.prop][m.axis]; if (m.v !== v) { m.v = v; m.now = print(m, v); } return m.now; };
  const sweep = (m) => { const v = m.group[m.prop][m.axis], goal = m.goal(); if (Math.abs(v - goal) < 0.01) return [printNow(m)]; if (m.from !== v || m.toward !== goal) { m.from = v; m.toward = goal; m.path = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((q) => print(m, v + (goal - v) * q)); } return m.path; };

  // неподвижное склеиваем, материалам даём свет ламп
  S.bake(house);
  scene.traverse((o) => { const m = o.material; if (m?.isMeshStandardMaterial && !m.userData.plain && m.onBeforeCompile !== lampShader) { m.onBeforeCompile = lampShader; m.needsUpdate = true; } });
  const wallMeshes = []; walls.traverse((o) => { if (o.userData.wall) wallMeshes.push(o); });

  // ---------- свет ----------
  const sky = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); scene.add(sky, sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; sun.shadow.radius = 4; sun.target.position.set(mid.x, 0, mid.y);
  { const e = span * 0.75 + 2.5; Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 60 }); }
  let part = "night", cloudy = 0, lift = lead ? 0 : 1, inRoom = -1, walking = false, cut = 1;
  const view = kin.view ||= { mode: "all", labels: true, clean: false, low: false, top: false, heat: false, only: "over" }, indoor = () => aside || inRoom >= 0 || walking; // соседний этаж виден только изнутри
  for (const key of Object.keys(view)) if (start[key] !== undefined) view[key] = start[key];
  function glowOf(room) { return [...devices, ...drafts].reduce((s, d) => s + (d.lamp && d.on && d.lamp.room === room ? (GLOW[d.lamp.kind] || 0) * d.bright : 0), 0); }
  let exposure = 1; const base3 = V3(0, 0, 0);
  const placed = []; // высота каждого источника: пока смотрим сверху и когда зашли внутрь
  const warm = new THREE.Color(0xffc88c), cold = new THREE.Color(0xf2f5ff), tone = new THREE.Color(), base = new THREE.Color();
  /** Цвет белой лампы по её температуре: 2200 К оранжевый, 6500 К голубоватый. */
  const white = (kelvin) => (kelvin <= 4200 ? new THREE.Color(0xffb066).lerp(base.set(0xfff1e0), clamp((kelvin - 2200) / 2000, 0, 1)) : new THREE.Color(0xfff1e0).lerp(base.set(0xc4d8ff), clamp((kelvin - 4200) / 2300, 0, 1)));

  /**
   * Сколько уличного света в каждой комнате, 0..1. Свет входит через окна, если штора открыта, и через открытую входную дверь,
   * дальше идёт только в открытые двери и по пути слабеет. Стены и закрытые двери его не пускают.
   */
  function daylight() {
    if (cellar || !windows.some((w) => w.street)) return rooms.map(() => (cellar ? 0 : 1)); // окон на плане ещё нет: гадать не будем
    const got = rooms.map((r, i) => isBalcony(r) ? 1 : Math.min(1, windows.reduce((s, w) => s + (w.street && w.room === i ? w.w * passes(w) : 0), 0) / clamp(area(r) * 0.06, 0.6, 1.6)));
    const doors = openings.filter((o) => o.open || o.glass);
    for (const { sides: [a, b] } of doors) { if (airy(a) && b >= 0) got[b] = Math.max(got[b], 0.75); if (airy(b) && a >= 0) got[a] = Math.max(got[a], 0.75); }
    for (let n = 0; n < 3; n++) for (const { sides: [a, b] } of doors) if (a >= 0 && b >= 0) { got[a] = Math.max(got[a], got[b] * 0.38); got[b] = Math.max(got[b], got[a] * 0.38); }
    return got;
  }
  // в комнате без света глаз всё равно что-то видит; сверху дом открыт, поэтому там комнаты темнеют мягче
  const seen = rooms.map(() => ({ sky: 1, to: 1 })), sunny = { v: 0 };
  rooms.slice(0, ROOMS - 1).forEach((_, i) => animate(() => seen[i].sky, (v) => { seen[i].sky = v; lights.roomLight.value[i + 1].w = v; }, () => seen[i].to, 5));
  animate(() => sunny.v, (v) => { sunny.v = v; lights.sunIn.value = v; }, () => (indoor() ? 1 : 0), 5);
  lights.roomLight.value.forEach((v) => v.set(0, 0, 0, 1)); lights.sunIn.value = 0;

  function refreshLight() {
    const t = DAY[part], night = part === "night", indoors = aside || inRoom >= 0, dim = cellar ? (indoor() ? 0.4 : 0.65) : indoor() ? 0.1 : 0.42, level = cellar ? 0 : { dawn: 0.6, day: 1, dusk: 0.5 }[part] || 0.05;
    const sun01 = daylight(); if (api.edit?.on()) sun01.fill(1); sun01.forEach((v, i) => { seen[i].to = dim + (1 - dim) * v; });
    // лампа днём почти не видна, но за закрытыми шторами светит как вечером
    const strong = (i) => (cellar ? 1.5 : i < 0 ? t.lamp : DAY.night.lamp + (t.lamp - DAY.night.lamp) * seen[i].to);
    if (cellar) { scene.background.set(0x0c1019); sky.color.set(0x8fa8e0); sky.groundColor.set(0x1c2418); sky.intensity = 0.16; sun.color.set(0xb4c8ff); sun.intensity = 0.12; sun.position.set(mid.x - 6, 16, mid.y + 8); exposure = 0.85; }
    else {
      // под тучами закат не красит снег и землю: свет почти серый
      const grey = part === "dusk" || part === "dawn" ? Math.min(0.9, cloudy * 1.1) : 0;
      scene.background.set(t.bg).lerp(base.set(night ? 0x151a22 : 0x8b95a3), cloudy);
      sky.color.set(t.hs).lerp(base.set(0xc3cde0), grey); sky.groundColor.set((indoors || lofty()) && !night ? 0xb5aea4 : t.hg); sky.intensity = t.h * (1 - cloudy * 0.12) * (indoors && !night ? 1.9 : 1);
      sun.color.set(t.sc).lerp(base.set(0xd4d6de), grey); sun.intensity = t.s * (1 - cloudy * 0.8); sun.position.set(mid.x + t.pos[0], t.pos[1], mid.y + t.pos[2]).sub(sun.target.position).setLength(30).add(sun.target.position); exposure = t.ex;
    }
    lights.skyEnv.value = (cellar ? 0.8 : { day: 1, dawn: 0.85, dusk: 0.8 }[part] || 0.65) * (1 - cloudy * 0.2);
    snowGround?.material.color.set(0xe8eef6).multiplyScalar({ night: 0.3, day: 1 }[part] ?? 0.62); // снег ночью синеватый и тёмный
    if (setting === "studio") scene.background.set({ night: 0x17191e, day: 0x4a5059 }[part] ?? 0x33343b); fadeMat.color.copy(scene.background);
    if (town) { scene.fog.color.copy(scene.background); town.paint(part, { cloudy, falls: fallKind, sun: base3.copy(sun.position).sub(sun.target.position), low: scene.background }); }
    let n = 0; const shed = rooms.map(() => new THREE.Color(0, 0, 0)), put = (x, y, z, room, c, v, far, hi = y, h = null, cone = false) => { if (n >= LAMPS) return; placed[n] = [y, hi]; lights.lampPos.value[n].set(x, y + (hi - y) * lift, z, room + 1); lights.lampColor.value[n].set(c.r * v, c.g * v, c.b * v, far); lights.lampAxis.value[n].set(h?.[0] || 0, h?.[1] || 0, h?.[2] || 0, cone ? 1 : 0); n++; };
    const shine = (l, room, v) => { const each = v / l.src.length ** 0.6; for (const q of l.src) put(q.x, q.lo, q.z, room, tone, each, l.far, q.hi, q.h, q.cone); if (room >= 0) shed[room].add(base.copy(tone).multiplyScalar(v)); };
    for (const d of [...devices, ...drafts]) {
      const l = d.lamp; if (!l) continue; const power = strong(l.room);
      const cool = l.kind === "strip"; tone.copy(d.color || (cool ? cold : warm));
      l.pools.visible = d.on && power > 0.3; if (l.poolMat) { l.poolMat.opacity = 0.3 * d.bright; l.poolMat.color.copy(d.color || base.set(0xffffff)); }
      // горит - сам яркий и с сиянием, не горит - обычный матовый плафон, в темноте тёмный
      const dusky = 0.1 + 0.6 * (l.room >= 0 ? seen[l.room].to : 1) * Math.max(level, 0.12);
      if (l.mat) { if (d.on) l.mat.color.copy(tone).lerp(base.set(0xffffff), 0.5 + 0.38 * d.bright); else l.mat.color.set(0xd9d2c6).multiplyScalar(dusky); }
      l.halos?.forEach((o) => { o.visible = d.on; }); if (l.glow) { l.glow.color.copy(d.color || base.set(0xffffff)); l.glow.opacity = (0.2 + 0.32 * d.bright) * clamp(power, 0.25, 1); }
      if (!d.on) continue;
      const v = POWER[l.kind] * d.bright * (l.kind === "flood" && !night && part !== "dusk" ? 0.1 : power);
      shine(l, l.stair ? roomOf(stairs[0].it) : l.room, v);
    }
    for (const d of distant) if (d.on && !d.lost) { const s = stairs.find((o) => o.to != null && roomOf(o.it) === d.room); if (s) { tone.copy(warm); shine({ src: [alongStairs(s)], far: 2.2 }, d.room, POWER.stairlight * strong(d.room)); } }
    for (const d of devices) if (d.shine && d.on && !d.lost) { tone.set(0x9fc0ff); shine({ src: [d.shine], far: 4.5 }, d.room, POWER.tv * strong(d.room)); }
    // окно светит внутрь небом и уличным фонарём рядом, открытая дверь - светом соседней комнаты
    for (const w of windows) {
      const open = passes(w); if (w.room < 0 || !w.street || open < 0.02) continue;
      const near = devices.reduce((s, d) => s + (d.lamp?.kind === "flood" && d.on && level < 0.55 ? d.bright * clamp(1 - Math.hypot(d.lamp.x - w.yard.x, d.lamp.z - w.yard.y) / 5, 0, 1) : 0), 0);
      tone.set(t.hs).lerp(base.set(t.sc), 0.35).multiplyScalar(level * (1 - cloudy * 0.35)).add(base.copy(warm).multiplyScalar(near * 0.45)); put(w.by.x, 1.1, w.by.y, w.room, tone, open * clamp(w.w, 0.5, 2) * 0.9, 5.5);
    }
    const bounce = shed.map((c) => c.clone());
    for (const o of openings) if (o.open || o.glass) o.sides.forEach((a, i) => {
      const b = o.sides[1 - i]; if (a < 0 || (shed[a].r + shed[a].g + shed[a].b) < 0.05) return;
      if (b >= 0) bounce[b].add(base.copy(shed[a]).multiplyScalar(0.14)); put(o.by[1 - i].x, 1.1, o.by[1 - i].y, b, shed[a], b >= 0 ? 0.16 : 0.12, 4);
    });
    bounce.slice(0, ROOMS - 1).forEach((c, i) => { const v = lights.roomLight.value[i + 1], k2 = 0.07 / (1 + 0.05 * (c.r + c.g + c.b)); const g = (c.r + c.g + c.b) / 3; v.x = (g + (c.r - g) * 0.4) * k2; v.y = (g + (c.g - g) * 0.4) * k2; v.z = (g + (c.b - g) * 0.4) * k2; }); // от белёных стен свет отражается почти белым
   
    // ткань днём просвечивает, но в комнату почти ничего не пускает; вечером снаружи видно, что за шторой горит свет
    for (const c of cloths) c.to = (1 - c.d.position / 100) * (indoor() ? 0.2 * level * (1 - cloudy * 0.4) : 0.05);
    lights.lampCount.value = n;
    for (const s of spills) { const v = clamp(s.lit() / 0.2, 0, 1.4); s.to = v > 0.02 && (cellar || t.lamp > 0.5) ? 0.45 * v : 0; }
    const stair = devices.find((d) => d.lamp?.stair) || distant[0]; stairGlow.color.set(0xffe0b0).multiplyScalar(stair ? (stair.on ? 1 : 0.12) : 0.45);
    stir();
  }

  // ---------- состояния из Home Assistant ----------
  const can = (d) => !d.watch && (api.can ? api.can(d.id) : TOGGLE.includes(d.id.split(".")[0]));
  /** Камера и домофон открывают видео, а не переключаются. */
  const opens = (d) => !d.lost && ((d.role === "camera" && !!api.onCamera) || (d.model === "doorbell" && !!api.door?.()));
  const tunable = (d) => !!d.lamp && !d.lost && can(d) && !!api.onTune && !!api.tunable?.(d.id);
  function tap(d, held = false) {
    const now = performance.now(); if (now - (d.tapped || -1e9) < 350) return; d.tapped = now; still = now + 5200; // двойной щелчок - одно нажатие
    if (opens(d)) return d.role === "camera" ? api.onCamera(d.id) : api.onDoor();
    if (d.planned) { if (d.lamp || d.role === "cover") { pretend(d); refreshLight(); } return tell(d.lamp || d.role === "cover" ? `${d.name}: меняется только картинка, в Home Assistant пока не подключено` : eng.sayOf(d.fix), 4000); }
    if (d.watch && d.flaps?.length) return d.flaps.at(-1).toggle();
    peek(d);
    if (d.lost || !can(d)) return tell(`${d.name}: ${d.text || "нет связи"}`); // датчик не включишь, но показания он скажет
    if (!held && api.hold?.(d.id)) return tell(d.role === "cover" || d.id.startsWith("valve.") ? "Держите кнопку секунду" : `${d.name}: держите кнопку секунду, чтобы выключить`);
    command(d, !d.on);
  }
  /** Команда уходит в Home Assistant. Не дошла или прибор не ответил - говорим, а не молчим. */
  /** Вещь из проекта, которой ещё нет в Home Assistant: показываем, как она работает, и помним это на экране. */
  function pretend(d) {
    if (d.role === "cover") { d.position = d.position > 50 ? 0 : 100; memory.set(d.key, d.position); } else { d.on = !d.on; memory.set(d.key, d.on); d.live.forEach((f) => f(d.on, d.bright)); }
    refreshLight();
  }
  function command(d, on) {
    d.due = performance.now() + 7000;
    const failed = () => { d.due = 0; if (!dead) tell(`${d.name}: команда не прошла, проверьте связь`, 5000); };
    try { Promise.resolve(api.toggle ? api.toggle(d.id, on) : direct(d, on)).then((ok) => { if (ok === false) failed(); }, failed); } catch { failed(); }
  }
  function direct(d, on) {
    const { states, callService } = api.hass(), kind = d.id.split(".")[0];
    if (kind !== "climate") return api.hass().callService(kind, "toggle", { entity_id: d.id });
    const modes = states[d.id]?.attributes?.hvac_modes || [], mode = on ? [d.role === "ac" ? "cool" : "heat", ...modes.filter((m) => m !== "off")].find((m) => !modes.length || modes.includes(m)) : "off"; // иначе Home Assistant сам выберет режим, и кондиционер начнёт греть
    return callService.call(api.hass(), "climate", "set_hvac_mode", { entity_id: d.id, hvac_mode: mode });
  }
  /** Число как на плитках: с запятой. */
  const ru = (n) => String(n).replace(/^(-?\d+)\.(\d+)$/, "$1,$2");
  const words = (d, s) => {
    if (d.lost) return "Нет связи";
    if (s.state === "unknown" && (d.role === "cover" || d.role.startsWith("sensor_"))) return d.role === "cover" ? "Положение неизвестно" : "Нет данных";
    if (GUARD[d.role]) return GUARD[d.role][d.on ? 0 : 1] + (api.lights?.(d.id) ? ` · ${api.lights(d.id)}` : "");
    if (d.role.startsWith("sensor_")) return `${ru(s.state)} ${s.attributes?.unit_of_measurement || ""}`;
    if (d.role === "camera") return opens(d) ? "Смотреть" : "На связи";
    if (d.role === "cover") return s.state === "opening" ? "Открывается" : s.state === "closing" ? "Закрывается" : d.position === 0 ? "Закрыто" : d.position === 100 ? "Открыто" : `Открыто на ${d.position}%`;
    if (d.lamp) return d.on ? (d.bright < 0.99 ? `Включено · ${Math.round(d.bright * 100)}%` : "Включено") : "Выключено";
    if (d.id.startsWith("climate.")) return !d.on ? "Выключен" : { cool: "Охлаждает", heat: s.attributes?.hvac_action === "idle" ? "Тепло набрано" : "Греет", dry: "Сушит", fan_only: "Обдув" }[s.state] || "Включён";
    return d.on ? "Работает" : "Выключено";
  };
  let seenEnv = "", ringNow = false;

  const targetOf = (d) => api.target?.(d.id) ?? api.hass()?.states?.[d.id]?.attributes?.temperature;
  function refresh() {
    const states = api.hass()?.states || {}; let changed = false;
    for (const d of [...devices, ...motors, ...distant]) {
      const s = states[d.id] || { state: "unavailable" }, a = s.attributes || {}, sign = `${s.state}|${a.current_position}|${a.brightness}|${a.rgb_color}|${a.color_mode}|${a.color_temp_kelvin}|${api.kelvin?.(d.id)}|${a.temperature}|${a.hvac_action}|${api.low?.(d.id)}|${api.target?.(d.id)}|${api.name(d.id)}|${api.lights?.(d.id)}`;
      if (sign === d.sign) { if (d.due && performance.now() > d.due) { d.due = 0; if (!a.assumed_state && !d.lost) tell(`${d.name}: прибор не ответил, состояние прежнее`, 5000); } continue; }
      d.sign = sign; d.due = 0; changed = true; d.name = d.call || api.name(d.id); d.lost = s.state === "unavailable"; d.on = ON.includes(s.state);
      const wasAt = d.position; d.position = d.lost ? d.position ?? 100 : s.state === "unknown" && a.current_position == null ? (d.placed ? d.position : 0) : a.current_position ?? (["closed", "off", "closing"].includes(s.state) ? 0 : 100); d.bright = a.brightness ? clamp(a.brightness / 255, 0.08, 1) : 1;
      d.color = a.rgb_color && /hs|rgb|xy/.test(a.color_mode || "") ? new THREE.Color().setRGB(...a.rgb_color.map((v) => v / 255), THREE.SRGBColorSpace) : null;
      const kelvin = api.kelvin?.(d.id) ?? (a.color_mode === "color_temp" ? a.color_temp_kelvin : null); if (kelvin) d.color = white(kelvin);
      d.live.forEach((f) => f(d.on, d.bright)); d.text = words(d, s) + (d.id.startsWith("climate.") && d.on && a.temperature != null ? ` · ${ru(targetOf(d))}°` : "") + (api.low?.(d.id) ? ` · ${api.low(d.id)}` : "");
      d.screen?.(d.lost ? "--" : targetOf(d) != null ? `${ru(Math.round(targetOf(d) * 10) / 10)}°` : "", d.lost ? "нет связи" : !d.on ? "выкл." : a.hvac_action === "idle" ? "набрано" : { cool: "охлаждает", dry: "сушит", fan_only: "обдув" }[a.hvac_action === "heating" ? "" : s.state] || "греет");
      if (d.role === "cover") hear(d, s.state, wasAt); d.placed = true; if (d.motor) { d.on = d.position > 0; d.open(d.on); }
      if (d.senses && !d.lost && s.state !== "unknown") d.senses.open = d.on ? d.senses.wide : d.senses.wide === true ? false : 0;
    }
    const env = api.env?.(), bright = !!api.edit?.on(), p = bright ? "day" : dayPart(states, env), sky = bright ? { cloudy: 0, falls: "" } : outdoors(states, env), place = env?.place || "forest", tag = p + sky.cloudy + sky.falls + bright; // правят всегда при дневном свете
    if (scenic && place !== setting && !settling) { settle(place); changed = true; }
    if (tag !== seenEnv) { seenEnv = tag; part = p; cloudy = sky.cloudy; setFall(sky.falls); changed = true; }
    if (warmUp()) changed = true;
    const rings = !!api.ringing?.(); if (bell && rings !== ringNow) { ringNow = rings; bell(rings); changed = true; }
    const taken = JSON.stringify(!compact && api.keep?.() || []); if (taken !== JSON.stringify(keep)) { keep = JSON.parse(taken); stir(); }
    if (changed) { refreshLight(); paintPins(); }
    if (!!api.compact?.() !== compact) { compact = !compact; if (!aside) { if (compact && indoor()) exitRoom(); else home(false); if (!compact) soon(); } paintPins(); }
  }

  // ---------- камера ----------
  const camera = kin.camera ||= new THREE.PerspectiveCamera(32, 1, 0.1, 300), probe = new THREE.PerspectiveCamera(32, 1, 0.1, 300), controls = kin.controls ||= new OrbitControls(camera, canvas);
  if (lead) { controls.enableDamping = true; controls.maxPolarAngle = 1.35; controls.minDistance = 3; controls.maxDistance = span * 5 + 10; }
  let W = 1, Hh = 1, goal = null, flight = null, compact = !!api.compact?.(), touched = false;
  const gaze = kin.gaze ||= { yaw: 0, pitch: -0.14, fov: 74 };

  // ---------- тепло: комнаты закрашены по температуре, шкала всегда одна и та же ----------
  const HEAT = [[17, 0x2f6bff], [20, 0x35b7e6], [22, 0x4fcf7c], [24, 0xe8cf3f], [26, 0xf58a2c], [29, 0xe5372b]].map(([t, c]) => [t, new THREE.Color(c)]);
  const heatColor = (t, out) => { const n = HEAT.findIndex(([x]) => t < x); if (n === 0) return out.copy(HEAT[0][1]); if (n < 0) return out.copy(HEAT.at(-1)[1]); const [a, ca] = HEAT[n - 1], [b, cb] = HEAT[n]; return out.copy(ca).lerp(cb, (t - a) / (b - a)); };
  const lids = new THREE.Group(); scene.add(lids);
  const heat = rooms.map((r, i) => {
    const geo = new THREE.ShapeGeometry(shapeOf(polys[i])); geo.rotateX(-Math.PI / 2);
    const m = own(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false })), o = new THREE.Mesh(geo, m); o.renderOrder = 40; lids.add(o);
    const lid = { m, o, t: null };
    animate(() => m.opacity, (v) => { m.opacity = v; o.visible = v > 0.01; }, () => (view.heat && !compact && !indoor() && lid.t != null ? 0.5 : 0), 7); return lid;
  });
  const tempOf = (i) => {
    if (api.temp) return api.temp(rooms[i]) ?? null;
    const d = devices.find((o) => o.room === i && o.role === "sensor_air_temp" && !o.lost), v = d ? parseFloat(api.hass()?.states?.[d.id]?.state) : NaN; return Number.isFinite(v) ? v : null;
  };
  const warmUp = () => { let moved = false; heat.forEach((lid, i) => { const t = tempOf(i); if (t === lid.t) return; lid.t = t; moved = true; if (t != null) heatColor(t, lid.m.color); }); return moved; };

  /** Камера ставится так, чтобы весь этаж поместился в окно при любых пропорциях. */
  function frame() {
    const above = view.top && !compact, upright = W / Hh < 0.9, wide = high.x - low.x >= high.y - low.y, high3 = lofty() && !above, polar = above ? 0.02 : (upright ? 0.55 : 0.68) + (high3 ? 0.2 : 0), az = above ? (upright === wide ? Math.PI / 2 : 0) : (upright === wide ? 1.25 : 0) + 0.32;
    const dir = new THREE.Vector3().setFromSphericalCoords(1, polar, az), t = V3(mid.x, 0, mid.y), q = V3(0, 0, 0), [top, side] = compact ? [12, 12] : api.margin?.() || [34, 26]; // место под кнопками
    const pts = [low.x - 0.25, high.x + 0.25].flatMap((x) => [low.y - 0.25, high.y + 0.25].flatMap((z) => [0, H].map((y) => V3(x, y, z))));
    if (!compact && !above && !high3 && Hh > 500) for (const c of parkedAt) pts.push(...[c.x1, c.x2].flatMap((x) => [c.y1, c.y2].map((z) => V3(x, 0.6, z)))); // машина во дворе тоже в кадре
    probe.aspect = W / Hh; probe.updateProjectionMatrix();
    const look = (dist) => { probe.position.copy(dir).multiplyScalar(dist).add(t); probe.lookAt(t); probe.updateMatrixWorld(); const b = [1e9, 1e9, -1e9, -1e9]; pts.forEach((o) => { q.copy(o).project(probe); const X = (q.x + 1) / 2 * W, Y = (1 - q.y) / 2 * Hh; b[0] = Math.min(b[0], X); b[1] = Math.min(b[1], Y); b[2] = Math.max(b[2], X); b[3] = Math.max(b[3], Y); }); return b; };
    let far = 70;
    for (let n = 0; n < 3; n++) {
      let near = 3; far = 120; for (let i = 0; i < 18; i++) { const m = (near + far) / 2, b = look(m); if (b[2] - b[0] > W - 2 * side || b[3] - b[1] > Hh - 2 * top) near = m; else far = m; }
      const b = look(far), s = 2 * far * Math.tan(16 * Math.PI / 180) / Hh, dx = ((b[0] + b[2]) / 2 - W / 2) * s, dy = ((b[1] + b[3]) / 2 - Hh / 2) * s / Math.cos(polar); t.x += Math.cos(az) * dx + Math.sin(az) * dy; t.z += -Math.sin(az) * dx + Math.cos(az) * dy;
    }
    return { t, p: dir.multiplyScalar(far * (high3 ? (compact ? 1.2 : 1.4) : 1)).add(t) };
  }
  function home(now) { const g = frame(); touched = false; if (now) { camera.position.copy(g.p); controls.target.copy(g.t); goal = null; } else goal = g; stir(); }

  // ---------- вход в комнату: камера в центре, можно крутиться ----------
  const turned = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(gaze.pitch, gaze.yaw, 0, "YXZ"));
  const centers = [];
  function centerOf(i) {
    if (centers[i]) return centers[i];
    const p = polys[i], x1 = Math.min(...p.map((a) => a.x)), x2 = Math.max(...p.map((a) => a.x)), y1 = Math.min(...p.map((a) => a.y)), y2 = Math.max(...p.map((a) => a.y)), c = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    const flights = stairs.filter((s) => roomOf(s.it) === i), toFlight = (q) => Math.min(...flights.map((s) => { const a = THREE.MathUtils.degToRad(s.it.rot || 0), dx = q.x - s.it.x, dy = q.y - s.it.y; return Math.hypot(Math.max(0, Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) - 0.52 * (s.it.w || 1)), Math.max(0, Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) - (s.it.d || 2.4) / 2)); }));
    if (inside(p, c.x, c.y) && !flights.length) return (centers[i] = c);
    let best = c, far = 0; for (let a = 1; a < 12; a++) for (let b = 1; b < 12; b++) { const q = { x: x1 + (x2 - x1) * a / 12, y: y1 + (y2 - y1) * b / 12 }; if (!inside(p, q.x, q.y)) continue; const d = Math.min(nearWall(rooms[i], q).dist, toFlight(q)) - 0.05 * Math.hypot(q.x - c.x, q.y - c.y); if (d > far) { far = d; best = q; } } // комната уголком или с лестницей
    return (centers[i] = best);
  }
  /**
   * Где встать и куда смотреть, войдя в комнату: ближе к середине, но не внутри стола или шкафа, лицом туда,
   * где дальше видно и больше приборов. Считается один раз на комнату.
   */
  const stands = [];
  function standOf(i) {
    if (stands[i]) return stands[i];
    const p = polys[i], c = centerOf(i), x1 = Math.min(...p.map((a) => a.x)), x2 = Math.max(...p.map((a) => a.x)), y1 = Math.min(...p.map((a) => a.y)), y2 = Math.max(...p.map((a) => a.y));
    const things = devices.filter((d) => d.room === i && !d.ceiling && !d.planned).map((d) => ({ x: d.at.x, y: d.at.z }));
    const boxes = floor.items.filter((it) => furniture.FURNITURE[it.type] && it.type !== "rug" && !furniture.HUNG.includes(it.type) && roomOf(it) === i).map((it) => { const z = furniture.sizeLimits(it.type), a = THREE.MathUtils.degToRad(it.rot || 0); return { x: it.x, y: it.y, cos: Math.cos(a), sin: Math.sin(a), w: (it.w || z.w0) / 2, d: (it.d || z.d0) / 2, tall: (it.look?.h || z.h0) > 1.15 }; });
    const inBox = (b, q, by) => { const dx = q.x - b.x, dy = q.y - b.y; return Math.abs(dx * b.cos + dy * b.sin) < b.w + by && Math.abs(-dx * b.sin + dy * b.cos) < b.d + by; };
    const reach = (q, dx, dy) => { let t = 0.2; for (; t < 6; t += 0.2) { const o = { x: q.x + dx * t, y: q.y + dy * t }; if (!inside(p, o.x, o.y) || boxes.some((b) => (b.tall || t < 0.9) && inBox(b, o, 0))) break; } return t; };
    let best = null; const try3 = (q, extra) => {
      for (let n = 0; n < 16; n++) {
        const yaw = n * Math.PI / 8; let v = extra - 0.9 * Math.hypot(q.x - c.x, q.y - c.y);
        for (const [a, k] of [[-0.6, 0.15], [-0.3, 0.2], [0, 0.3], [0.3, 0.2], [0.6, 0.15]]) v += k * reach(q, -Math.sin(yaw + a), -Math.cos(yaw + a));
        if (things.length) v += 1.4 * things.filter((o) => { const dx = o.x - q.x, dy = o.y - q.y, far = Math.hypot(dx, dy); return far > 0.6 && (-Math.sin(yaw) * dx - Math.cos(yaw) * dy) / far > 0.77; }).length / things.length;
        if (!best || v > best.v + 1e-6) best = { x: q.x, y: q.y, yaw, v };
      }
    };
    const N = 10; for (let a = 1; a < N; a++) for (let b = 1; b < N; b++) { const q = { x: x1 + (x2 - x1) * a / N, y: y1 + (y2 - y1) * b / N }; if (Math.hypot(q.x - c.x, q.y - c.y) < 2.2 && inside(p, q.x, q.y) && nearWall(rooms[i], q).dist > 0.4 && !boxes.some((o) => inBox(o, q, 0.25)) && !stairs.some((s) => Math.hypot(s.it.x - q.x, s.it.y - q.y) < 1)) try3(q, 0); }
    if (!best) try3(c, 0);
    return (stands[i] = best);
  }
  const showInside = (on) => { ceils.forEach((o) => { o.visible = on; }); marks.visible = on && lift > 0.6; roomOnly.forEach((o) => { o.visible = on; }); if (joint) self.open3(true); };
  /** id - на какой прибор смотреть: у тревоги камера повёрнута к датчику, а не туда, где красивее. */
  function enterRoom(i, id) {
    const at = id && devices.find((d) => d.id === id && d.room === i)?.at;
    if (i < 0 || (i === inRoom && !at) || compact || walking) return;
    const c = standOf(i), small = area(rooms[i]) < 18; gaze.yaw = c.yaw;
    gaze.pitch = W / Hh < 0.9 ? -0.52 : small ? -0.34 : -0.14; // на узком высоком экране иначе полкадра занимает потолок
    if (at) { const dx = at.x - c.x, dz = at.z - c.y; if (Math.hypot(dx, dz) > 0.15) gaze.yaw = Math.atan2(-dx, -dz); gaze.pitch = clamp(Math.atan2(at.y - EYE, Math.hypot(dx, dz)), -1.1, 0.5); }
    gaze.fov = small ? 82 : 74; inRoom = i; view.only = "over"; goal = null; controls.enabled = false; camera.near = 0.05;
    flight = { t: 0, from: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, lift, to: 1, pos: V3(c.x, EYE, c.y) }; showInside(true); refreshLight(); paintPins();
  }
  /** Запоминаем, где остановились; с лестницы - у её начала. */
  const stay = () => { const s = me.s, p = s ? local(s.it, 0, (s.up ? -1 : 1) * ((s.it.d || 2.4) / 2 + 0.45)) : me; strolls.set(floorIndex, { x: p.x, y: p.y, yaw: gaze.yaw }); };
  function exitRoom() {
    if (!indoor()) return;
    if (walking) { stay(); walking = false; me.s = me.path = null; me.h = 0; keys.clear(); if (document.pointerLockElement === canvas) document.exitPointerLock(); }
    inRoom = -1; const g = frame(); controls.target.copy(g.t);
    flight = { t: 0, from: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, lift, to: 0, pos: g.p, end: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(g.p, g.t, camera.up)) }; showInside(false); refreshLight(); paintPins();
  }
  function setLift() {
    const s = cut + (K - cut) * lift; walls.scale.y = s; marks.visible = lift > 0.6 && ceils[0]?.visible === true; wells3.forEach((g) => { g.scale.y = 1 + (RISE / 1.55 - 1) * lift; }); lids.position.y = H * s + 0.03; tall.forEach((o) => { o.g.scale.y = o.full * (o.low + (1 - o.low) * lift); }); hung.forEach((o) => { o.visible = s > 0.8; }); tucked.forEach((o) => { o.g.scale.y = Math.min(1, o.fit * s); }); flats.forEach((o) => { o.scale.y = 1 / s; });
    devices.forEach((d) => { if (d.hang) { d.hang.g.position.y = d.hang.y + (d.hang.top - d.hang.y) * lift; d.hang.g.visible = s > 0.8; } }); hangs.forEach((o) => { o.g.position.y = o.y + (o.top - o.y) * lift; o.g.visible = s > 0.8; });
    for (let i = 0; i < lights.lampCount.value && placed[i]; i++) lights.lampPos.value[i].y = placed[i][0] + (placed[i][1] - placed[i][0]) * lift;
  }
  /** Глаза идут за человеком чуть мягче, чем он сам: без толчков, когда он трогается, встаёт или отступает от двери. */
  const lag = kin.lag ||= V3(0, 0, 0), was3 = kin.was3 ||= V3(1e6, 0, 0); // общие на оба этажа
  function follow3(dt) {
    const now = V3(me.x, EYE + me.h, me.y), step = now.clone().sub(was3); if (step.length() < 0.5) lag.sub(step); // большой скачок - это смена этажа, а не шаг
    was3.copy(now); lag.multiplyScalar(Math.exp(-dt * 15)); if (lag.length() > 0.3) lag.setLength(0.3); if (lag.length() < 0.0008) lag.set(0, 0, 0); else stir(); camera.position.copy(now).add(lag);
  }
  function roomCamera(dt) {
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 0.9); const e = flight.t * flight.t * (3 - 2 * flight.t);
      camera.position.lerpVectors(flight.from, flight.pos, e); camera.quaternion.slerpQuaternions(flight.q, indoor() ? turned() : flight.end, e);
      camera.fov = flight.fov + ((indoor() ? gaze.fov : 32) - flight.fov) * e; lift = flight.lift + (flight.to - flight.lift) * e; setLift(); stir();
      if (flight.t === 1) { flight = null; if (editor) mark(); if (!indoor()) { controls.enabled = true; camera.near = 0.1; touched = false; } }
    } else { if (walking) follow3(dt); camera.quaternion.copy(turned()); camera.fov = gaze.fov; }
    camera.updateProjectionMatrix();
  }

  // ---------- метки: в обзоре комнаты и свет, внутри всё, что есть в комнате ----------
  let pins = [];
  const icon = (d) => d.motor && d.model !== "gate" ? ICONS.door : studio.iconFor(d.model, d.role, d.id, d.name, d.fix?.type);
  const part2 = (cls, hidden) => { const o = document.createElement("div"); o.className = cls; o.hidden = hidden; ui.append(o); return o; };
  const head = kin.head ||= part2("p3-head", false); if (lead) head.style.display = "none";
  const tip = kin.tip ||= part2("p3-tip", false); if (lead) tip.style.opacity = 0;
  /** Одинаковые имена различаем комнатой: «Тёплый пол · Санузел». */
  const nameOf = (d) => (devices.some((o) => o !== d && o.name === d.name) && names[d.room] ? `${d.name} · ${names[d.room]}` : d.name);
  const tell = (text, ms = 2600) => { tip.textContent = text; tip.style.opacity = 1; clearTimeout(kin.tipTimer); kin.tipTimer = setTimeout(() => { tip.style.opacity = 0; }, ms); };
  const stairPin = (s) => ({ key: "stairs" + s.it.x + s.it.y, at: V3(s.it.x, s.up ? 0.7 : 0.1, s.it.y), act: () => (walking ? ride(s) : climb(s)), cls: "p3-chip", html: `${ICONS[s.up ? "up" : "down"]}<span>${esc(plan.floors[s.to].name === "Подвал" ? "В подвал" : plan.floors[s.to].name)}</span>` });
  /** Полная карточка: внутри комнаты. У включённого кондиционера сразу кнопки температуры. */
  const card = (d) => {
    const base = { key: d.id, at: d.at, high: d.high || d.hang, on: d.on, alarm: alarm(d), act: can(d) || opens(d) ? () => tap(d) : null, hold: can(d) && api.hold?.(d.id) ? () => tap(d, true) : null, cls: "p3-card", html: `${icon(d)}<span>${esc(inRoom >= 0 ? d.name : nameOf(d))}<small>${esc(d.text)}</small></span>` };
    if (tunable(d)) return { ...base, cls: "p3-wide", html: `<button data-a="tap">${base.html}</button><button class="p3-step" data-a="tune" aria-label="Настроить свет: ${esc(d.name)}">${ICONS.tune}</button>`,
      act: (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (a === "tap") tap(d); else if (a) api.onTune(d.id); } };
    if (!(d.id.startsWith("climate.") && d.on && api.step && base.act && targetOf(d) != null)) return base;
    return { ...base, cls: "p3-wide", html: `<button data-a="tap">${base.html}</button><button class="p3-step" data-a="less" aria-label="Холоднее">−</button><b>${ru(targetOf(d))}°</b><button class="p3-step" data-a="more" aria-label="Теплее">+</button>`,
      act: (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (a === "tap") tap(d); else if (a) { api.step(d.id, a === "more"); refresh(); } } };
  };
  /** Нажали на вещь в доме: над ней несколько секунд видно, что это и что с ней стало. */
  let peeked = null, peekOff = 0;
  const peek = (d) => { if (compact || inRoom >= 0 || !d.at || d.distant) return; peeked = d; clearTimeout(peekOff); peekOff = setTimeout(() => { peeked = null; if (!dead) { paintPins(); stir(); } }, 5000); paintPins(); stir(); };
  const chip = (d) => ({ ...card(d), cls: "p3-chip", act: can(d) || opens(d) ? () => tap(d) : null, title: `${nameOf(d)}: ${d.text}`, html: `${icon(d)}<span>${esc(nameOf(d))}</span>` });
  /** Меток много: вместо подписей кружки со значками, каждый у своего прибора. Имя и состояние - по нажатию и при наведении. */
  const spots = (list) => list.map((d) => (list.length > 3 ? { ...chip(d), cls: "p3-dot", act: chip(d).act || (() => peek(d)), html: icon(d) } : chip(d)));
  const alarm = (d) => d.on && !d.lost && (d.role === "sensor_leak" || d.role === "sensor_smoke");
  function paintPins() {
    if (aside) { pins.forEach((p) => { clearTimeout(p.timer); p.el.remove(); p.line.remove(); }); pins = []; return stir(); }
    const want = [], covers = (d) => d.role === "cover", guard = (d) => d.role === "sensor_leak" || d.role === "sensor_smoke" || d.role === "sensor_motion";
    // тревогу видно в любом виде, даже в чистом
    devices.filter((d) => alarm(d) && (inRoom < 0 || walking || d.room !== inRoom || view.clean || !view.labels)).forEach((d) => want.push({ key: "alarm" + d.id, at: d.at, high: d.high, fixed: true, cls: "p3-chip", alarm: true, title: `${d.name}: ${d.text}`, act: compact || indoor() || d.room < 0 ? null : () => enterRoom(d.room, d.id), html: `${icon(d)}<span>${esc(d.text)}</span>` }));
    if (view.clean) { /* чистый вид: ни одной метки */ }
    else if (walking) stairs.filter((s) => s.to != null && roomOf(s.it) === inRoom && Math.hypot(s.it.x - me.x, s.it.y - me.y) < 3).forEach((s) => want.push(stairPin(s)));
    else if (inRoom >= 0 && !view.labels) { /* подписи выключены, приборы нажимаются и так */ }
    else if (inRoom >= 0) {
      const { only } = view, fits = (d) => only === "over" || (only === "light" ? !!d.lamp : only === "openings" ? covers(d) || d.role === "sensor_contact" : !d.lamp && !covers(d));
      devices.filter((d) => fits(d)).filter((d) => d.room === inRoom || (d.lamp?.stair && stairs.some((s) => roomOf(s.it) === inRoom))).forEach((d) => want.push(card(d)));
      motors.filter((d) => fits(d) && d.rooms.includes(inRoom)).forEach((d) => want.push(card(d)));
      if (bell?.room === inRoom && only !== "light") want.push({ key: "bell", at: bell.at, high: true, on: bell.rings, act: answer, cls: "p3-card", html: `${ICONS.doorbell}<span>Домофон<small>${bell.rings ? "Звонят в дверь" : "Кто у двери"}</small></span>` });
    } else if (!compact) {
      const all = view.mode === "all";
      if (((all || view.mode === "over") && view.labels) || view.heat) rooms.forEach((r, i) => { const v = heat[i].t, c = centerOf(i); want.push({ key: "room" + i, at: V3(c.x, 0.05, c.y), on: devices.some((d) => d.lamp && d.on && d.room === i), act: () => enterRoom(i), cls: "p3-room", fixed: true, html: `${esc(names[i] || "Комната")}${v != null ? ` <b>${ru(Math.round(v * 10) / 10)}°</b>` : ""}` }); });
      if (view.mode === "over" && view.labels) stairs.filter((s) => s.to != null).forEach((s) => want.push(stairPin(s)));
      if (all) devices.filter((d) => d.lamp).forEach((d) => want.push({ key: d.id, at: d.at, on: d.on, act: can(d) ? () => tap(d) : null, cls: "p3-dot", title: nameOf(d), html: icon(d) }));
      if (view.mode === "light") want.push(...spots(devices.filter((d) => d.lamp)));
      if (view.mode === "devices") want.push(...spots(devices.filter((d) => !d.lamp && !covers(d) && !alarm(d) && (guard(d) || !d.role.startsWith("sensor_")))));
      if (view.mode === "openings") want.push(...spots([...motors, ...devices.filter((d) => covers(d) || d.role === "sensor_contact")]));
    }
    if (peeked && inRoom < 0) { const same = want.findIndex((w) => w.key === peeked.id); want.splice(same < 0 ? want.length : same, same < 0 ? 0 : 1, { ...(tunable(peeked) ? card(peeked) : { ...card(peeked), cls: "p3-card", html: `${icon(peeked)}<span>${esc(nameOf(peeked))}<small>${esc(peeked.text)}</small></span>`, act: can(peeked) ? () => tap(peeked) : null }), over: true }); }
    if (lofty()) for (const d of devices) if (d.yard) for (let i = want.length; i--;) if (want[i].key === d.id) want.splice(i, 1); // ворота настоящие, но на этаже их не показать: они остаются в списках планшета
    const old = new Map(pins.map((p) => [p.key + p.cls, p])), held = new Map(pins.map((p) => [p.key, p]));
    pins = want.map((w) => {
      const p = old.get(w.key + w.cls) || { el: document.createElement("div"), line: document.createElement("i"), w: 0 }; old.delete(w.key + w.cls);
      const tag = w.act && w.cls !== "p3-wide" ? "button" : "div", fill = w.hold ? '<i class="p3-fill"></i>' : "";
      const markup = `<${tag} class="${w.cls}${w.act ? "" : " p3-info"}${w.alarm ? " p3-alarm" : w.on ? " p3-on" : ""}"${w.title ? ` title="${esc(w.title)}" aria-label="${esc(w.title)}"` : ""}>${fill}${w.html}</${tag}>`;
      if (p.markup !== markup) { p.markup = markup; p.el.className = "p3-pin"; p.el.innerHTML = markup; p.w = 0; }
      if (!p.el.parentNode) { ui.insertBefore(p.line, head); ui.insertBefore(p.el, head); }
      const face = p.el.firstElementChild; face.onclick = w.act; face.onpointerdown = null;
      if (w.hold) { // держать секунду: случайное касание не откроет дверь
        face.onpointerdown = () => { face.classList.add("p3-holding"); clearTimeout(p.timer); p.timer = setTimeout(() => { face.classList.remove("p3-holding"); p.done = true; w.hold(); }, 900); };
        face.onpointerup = face.onpointerleave = face.onpointercancel = () => { clearTimeout(p.timer); face.classList.remove("p3-holding"); };
        face.onclick = () => { if (p.done) p.done = false; else w.act(); };
      }
      const last = held.get(w.key); if (last && last !== p) { p.left = last.left; p.mid = last.mid; } p.el.style.zIndex = w.over ? 1 : "";
      return Object.assign(p, { over: false }, w);
    });
    old.forEach((p) => { clearTimeout(p.timer); p.el.remove(); p.line.remove(); });
    const label = inRoom >= 0 ? names[inRoom] || "Комната" : walking ? (lofty() ? "Холл" : "Двор") : "", area_id = inRoom < 0 ? null : rooms[inRoom].area_id, sign = label && `${floorIndex}|${label}|${walking}`;
    if (head.dataset.for !== sign) {
      head.dataset.for = sign; head.style.display = label ? "" : "none"; head.innerHTML = `<button data-b="out" aria-label="${walking ? "Закончить прогулку" : "Весь дом"}">${ICONS.back}<em>${walking ? "Назад" : "Весь дом"}</em></button><span>${esc(label)}</span>${api.onRoom && area_id ? `<button data-b="more" aria-label="Управление">${ICONS.more}<em>Управление</em></button>` : ""}`;
      head.onclick = (e) => { const b = e.target.closest("button")?.dataset.b; if (b === "out") exitRoom(); if (b === "more") api.onRoom(area_id); };
    }
    helpers();
    stir(); api.onChange?.();
  }

  // ---------- прогулка ----------
  const me = kin.me ||= { x: 0, y: 0, h: 0, s: null }, stick = kin.stick ||= { x: 0, y: 0 }, keys = kin.keys ||= new Set();
  const hand = kin.hand ||= { touch: matchMedia("(pointer: coarse)").matches, press: null, held: null, stick: null, on: new Set() }; // палец или мышь: общие, чтобы не отпускать их на лестнице
  const joy = kin.joy ||= part2("p3-joy", true), cross = kin.cross ||= part2("p3-cross", true), aim = kin.aim ||= part2("p3-aim", true), hint = kin.hint ||= part2("p3-hint", true); if (lead) joy.innerHTML = "<u></u>";
  /** Джойстик для пальца; для мыши точка в центре, а пока осмотр мышью не включён - подсказка, как его включить. */
  function helpers() {
    const locked = document.pointerLockElement === canvas;
    joy.hidden = !(walking && hand.touch); tip.classList.toggle("p3-up", !joy.hidden); cross.hidden = !(walking && locked); hint.hidden = !walking || hand.touch; if (cross.hidden) aim.hidden = true;
    hint.innerHTML = locked ? "<b>Esc</b> вернёт курсор" : "<b>Щёлкните левой кнопкой</b> по полу или стене: осматриваться мышью"; hint.classList.toggle("p3-quiet", locked);
  }
  const within2 = (b, x, y) => !(b.yard && lofty()) && x > b.x1 && x < b.x2 && y > b.y1 && y < b.y2;
  const toLine = (x, y, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - a.x - dx * t, y - a.y - dy * t); };
  /** Где человек относительно марша: z от -половины (низ) до +половины (верх). null - не на лестнице. */
  const onStairs = (s, x, y, pad = 0.12, rail = pad) => { const a = THREE.MathUtils.degToRad(s.it.rot || 0), dx = x - s.it.x, dy = y - s.it.y, lx = dx * Math.cos(a) + dy * Math.sin(a), lz = -dx * Math.sin(a) + dy * Math.cos(a), hx = 0.52 * (s.it.w || 1) + rail, hz = (s.it.d || 2.4) / 2; return Math.abs(lx) < hx && Math.abs(lz) < hz + pad ? { x: lx, z: lz / hz } : null; };
  const shut = (b) => !(b.yard && lofty()) && (!b.door?.open || (b.door.part ?? 1) < 0.4); // мотор ещё не открыл или уже почти закрыл
  const free = (x, y) => {
    if ((plot && !lofty() && (x < plot.x1 - 1.6 || x > plot.x2 + 1.6 || y < plot.y1 - 1.6 || y > plot.y2 + 1.6)) || (cellar && roomAt(rooms, x, y) < 0 && !barriers.some((b) => b.door && !shut(b) && toLine(x, y, b.a, b.b) < 0.3))) return false;
    if (barriers.some((b) => shut(b) && toLine(x, y, b.a, b.b) < 0.16 + T / 2)) return false;
    if (boxes.some((b) => within2(b, x, y) && !within2(b, me.x, me.y))) return false; // мебель и техника; если уже внутри, выйти можно
    if (movers.some((m) => hit2(printNow(m), x, y) && (!hit2(m.now, me.x, me.y) || (hit2(m.now, x, y, near3 - 0.004) && !hit2(m.now, me.x, me.y, near3 - 0.004))))) return false; // открытые дверцы, ящики, створки, стулья: там, где они сейчас
    return !stairs.some((s) => onStairs(s, x, y, 0.12, 0.2) && !onStairs(s, me.x, me.y, 0.12, 0.2)); // 0.2 сбоку: там перила
  };
  /** Человеку мешает то, что едет или уже встало на него: створка ждёт, а он отступает на ближайшее свободное место. */
  let away = null;
  function makeWay(dt) {
    const busy = away && Math.hypot(away.x - me.x, away.y - me.y) > 0.012 && !keys.size && !stick.x && !stick.y, hits = movers.filter((m) => { m.held = false; return m.corners.length && sweep(m).some((r) => hit2(r, me.x, me.y, near3 - 0.004)); }), inside2 = boxes.some((b) => within2(b, me.x, me.y));
    if (!hits.length && !inside2 && !busy) { away = null; return false; }
    if (!away || (hits.length && (Math.hypot(away.x - me.x, away.y - me.y) < 0.012 || hits.some((m) => sweep(m).some((r) => hit2(r, away.x, away.y)))))) { const vx = away?.vx || 0, vy = away?.vy || 0; away = refuge(hits); if (away) Object.assign(away, { vx, vy }); }
    if (!away) return false; // отступать некуда: пусть проходит, выйти он сможет сам
    hits.forEach((m) => { m.held = sweep(m).length > 1 && m.path.slice(0, 4).some((r) => hit2(r, me.x, me.y)); }); // ждёт, только если вот-вот коснётся
    for (const [q, u] of [["x", "vx"], ["y", "vy"]]) { const w = 9, off = me[q] - away[q], c = away[u] + w * off, e = Math.exp(-w * dt); me[q] = away[q] + (off + c * dt) * e; away[u] = (away[u] - w * c * dt) * e; }
    return true;
  }
  function refuge(hits) {
    const { x, y } = me, all = movers.filter((m) => m.corners.length), ends = hits.map((m) => sweep(m).at(-1)).filter((r) => !hit2(r, x, y));
    const open = (px, py) => { me.x = me.y = -999; const ok = free(px, py); me.x = x; me.y = y; return ok && !all.some((m) => sweep(m).some((r) => hit2(r, px, py))); };
    const way = (px, py, strict) => { const far = Math.hypot(px - x, py - y), n = Math.ceil(far / 0.08); for (let i = 1; i < n; i++) { const qx = x + (px - x) * i / n, qy = y + (py - y) * i / n; if (barriers.some((b) => shut(b) && toLine(qx, qy, b.a, b.b) < Math.min(0.16 + T / 2, toLine(x, y, b.a, b.b)) - 0.001) || boxes.some((b) => within2(b, qx, qy) && !within2(b, x, y)) || (strict && ends.some((r) => hit2(r, qx, qy)))) return false; } return true; };
    for (const strict of [true, false]) for (let r = 0.04; r < 1.9; r += 0.06) for (let i = 0; i < 24; i++) { const px = x + Math.cos(i / 12 * Math.PI) * r, py = y + Math.sin(i / 12 * Math.PI) * r; if (open(px, py) && way(px, py, strict)) return { x: px, y: py }; }
    return null;
  }
  /** Идём прямо на открытую вещь: стул задвигается, дверца или ящик закрываются, если толкаем их в эту сторону. Иначе стоим и говорим, что мешает. */
  function lean(dt, dx, dy, moved) {
    const len = Math.hypot(dx, dy); if (!len) return; const ux = dx / len, uy = dy / len;
    for (const m of movers) {
      if (!m.flap?.opened?.() || !hit2(printNow(m), me.x + ux * 0.1, me.y + uy * 0.1) || Math.abs(m.v - m.goal()) > 0.01) { m.lean = 0; continue; }
      m.lean = (m.lean || 0) + dt; const mid2 = (r) => [(r.a1 + r.a2) / 2 * r.ux - (r.b1 + r.b2) / 2 * r.uy, (r.a1 + r.a2) / 2 * r.uy + (r.b1 + r.b2) / 2 * r.ux], a = mid2(m.now), b = mid2(print(m, m.v + (m.flap.from - m.v) * 0.1)), step = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, along = ((b[0] - a[0]) * ux + (b[1] - a[1]) * uy) / step;
      if (m.seat ? m.lean > 0.12 : along > 0.5 && m.lean > 0.35) { m.lean = 0; m.flap.toggle(); }
      else if (!moved && m.lean > 0.7) { m.lean = -6; tell("Мешает открытая дверца: коснитесь её, чтобы закрыть", 3500); }
    }
  }
  /** Ближайшее к точке место, где можно стоять. */
  const spot = (x, y) => {
    const ok = (px, py) => { me.x = me.y = -999; return free(px, py) && !boxes.some((b) => within2(b, px, py)); };
    for (let r = 0; r < 4; r += 0.2) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a / 6 * Math.PI) * r, py = y + Math.sin(a / 6 * Math.PI) * r; if ((roomAt(rooms, x, y) < 0 || roomAt(rooms, px, py) === roomAt(rooms, x, y)) && ok(px, py)) return { x: px, y: py }; }
    return { x, y };
  };
  /** Смена этажа. На прогулке идём без остановки: место на марше, взгляд и зажатые кнопки переходят на другой этаж. */
  /** Последний кадр поверх всего: пока под ним строится новое, экран не мигает. */
  const curtainOf = () => { const veil = document.createElement("canvas"); veil.className = "p3-veil"; veil.width = canvas.width; veil.height = canvas.height; picture(); veil.getContext("2d").drawImage(canvas, 0, 0); return veil; };
  /** Сменить то, что вокруг участка. Дом при этом не перестраивается. */
  let settling = false;
  function settle(place) {
    settling = true; // камеру не трогаем: человек смотрит с того же места
    const veil = town && !aside && canvas.parentNode ? curtainOf() : null; if (veil) { veil.style.animation = "none"; ui.prepend(veil); }
    town?.dispose(); setting = place; town = studio.surround(studio.town, { kind: place, ...site() }); scene.add(town.root); scene.fog ||= new THREE.Fog(0, 14, 50); seenEnv = ""; stir();
    for (const [list, more] of [[barriers, town.walls], [boxes, town.solids]]) { for (let i = list.length; i--;) if (list[i].town) list.splice(i, 1); list.push(...more); }
    courts.forEach((g) => { g.visible = !town.flat; }); movers.forEach((m) => { if (m.yard) m.v = m.from = undefined; }); shade = true;
    if (!veil) { settling = false; return; }
    { const off = () => { settling = false; if (!dead) refreshLight(); stir(); setTimeout(() => { veil.style.opacity = 0; setTimeout(() => veil.remove(), 600); }, 60); }; Promise.race([renderer.compileAsync(town.root, camera, scene), new Promise((f) => setTimeout(f, 8000))]).then(off, off); }
  }
  const climb = (s) => {
    if (s.to == null || !api.onFloor || leaving) return; if (walking && mate?.link.s === s) return hop();
    if (!walking) return api.onFloor(s.to, { mode: view.mode });
    leaving = true; const veil = curtainOf();
    api.onFloor(s.to, { walk: true, from: floorIndex, veil, stair: { x: me.lx / (s.it.w || 1), z: me.z, yaw: gaze.yaw - turnOf(s.it), pitch: gaze.pitch, fov: gaze.fov, auto: me.auto, keys: [...keys], stick: hand.stick === null ? null : { id: hand.stick, x: stick.x, y: stick.y }, locked: document.pointerLockElement === canvas } });
  };
  let leaving = false;
  /** Коснулись лестницы на прогулке: подходим к маршу и идём по нему сами. */
  const ride = (s) => {
    if (s.to == null) return; if (me.s) { me.ride = s.up ? 1 : -1; me.auto = true; return; }
    const side = s.up ? -1 : 1, hz = (s.it.d || 2.4) / 2, here = onStairs(s, me.x, me.y, 9), foot = local(s.it, 0, side * (hz + 0.14)), path = [foot];
    if (here && side * here.z < 1) path.unshift(local(s.it, Math.sign(here.x || 1) * 0.95 * (s.it.w || 1), side * (hz + 0.35))); // стоим сбоку от перил: сперва обходим их
    const way = route(path.at(-1)) || (free(path[0].x, path[0].y) ? null : path); // к лестнице в обход мебели и дверец
    if (!way) return tell("К лестнице не пройти: дорогу что-то загораживает", 3500);
    me.path = { s, path: way };
  };
  /** Дорога по полу в обход стен и мебели: клетки по 10 см, потом лишние повороты спрямляем. */
  function route(to) {
    const { x, y } = me, step = 0.1, from = { x, y }, seen = new Map([["0|0", null]]); let line = [[0, 0]], end = null;
    const ok = (px, py) => { me.x = me.y = -999; const r = free(px, py); me.x = x; me.y = y; return r || Math.hypot(px - to.x, py - to.y) < 0.3; }, spotOf = ([i, j]) => ({ x: x + i * step, y: y + j * step });
    const straight = (a, b) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05); for (let i = 1; i < n; i++) if (!ok(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false; return true; };
    if (straight(from, to)) return [to];
    for (let n = 0; n < 220 && line.length && !end; n++) {
      const next = []; for (const c of line) {
        const p = spotOf(c); if (Math.hypot(p.x - to.x, p.y - to.y) < 0.12) { end = c; break; }
        for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const q = [c[0] + i, c[1] + j], key = q.join("|"); if (seen.has(key)) continue; const s = spotOf(q); if (!ok(s.x, s.y)) { seen.set(key, null); continue; } seen.set(key, c); next.push(q); }
      } line = next;
    }
    if (!end) return null; const cells = []; for (let c = end; c; c = seen.get(c.join("|"))) cells.unshift(spotOf(c)); cells[0] = from; cells.push(to);
    const out = []; let a = 0; while (a < cells.length - 1) { let b = cells.length - 1; while (b > a + 1 && !straight(cells[a], cells[b])) b--; out.push(cells[b]); a = b; } return out;
  }
  /** Поворот взгляда по ходу движения, кратчайшим путём. */
  const face = (yaw, pitch, dt) => { const e = 1 - Math.exp(-dt * 3.5); gaze.yaw += Math.atan2(Math.sin(yaw - gaze.yaw), Math.cos(yaw - gaze.yaw)) * e; gaze.pitch += (pitch - gaze.pitch) * e; };
  const place = () => { const s = me.s, hz = (s.it.d || 2.4) / 2, p = local(s.it, me.lx, me.z * hz); me.x = p.x; me.y = p.y; me.h = clamp((me.z + (s.up ? 1 : -1)) / 2, s.up ? 0 : -1, s.up ? 1 : 0) * RISE; };
  /** Куда смотреть, сойдя с лестницы: прямо, а если там стена, то туда, где просторнее. */
  function openWay(s, near) {
    const hz = (s.it.d || 2.4) / 2, foot = local(s.it, 0, near * (hz + 0.35)), ahead = turnOf(s.it) + (near > 0 ? Math.PI : 0), keepAt = { x: me.x, y: me.y }; let best = { yaw: ahead, wall: false }, most = 0, front = 0;
    for (let i = 0; i < 16; i++) {
      const yaw = ahead + i / 8 * Math.PI; let far = 0; Object.assign(me, foot); while (far < 5 && free(foot.x - Math.sin(yaw) * (far + 0.2), foot.y - Math.cos(yaw) * (far + 0.2))) far += 0.2;
      if (!i) front = far; const score = far * (1 + 0.25 * Math.cos(yaw - ahead)); if (score > most) { most = score; best = { yaw, wall: true }; }
    }
    Object.assign(me, keepAt); return front > 1.6 ? { yaw: ahead, wall: false } : best;
  }
  /** Шаг по маршу: вбок только между перилами, сойти можно с любого конца. На середине подъёма меняется этаж. */
  function stairStep(dt, go, side) {
    const s = me.s, hz = (s.it.d || 2.4) / 2, a = THREE.MathUtils.degToRad(s.it.rot || 0), sin = Math.sin(gaze.yaw), cos = Math.cos(gaze.yaw), v = 1.25 / Math.max(1, Math.hypot(go, side)), dx = (-sin * go + cos * side) * v, dy = (-cos * go - sin * side) * v, near = s.up ? -1 : 1, lim = Math.max(0.05, 0.5 * (s.it.w || 1) - 0.24);
    let along = -dx * Math.sin(a) + dy * Math.cos(a), across = dx * Math.cos(a) + dy * Math.sin(a);
    if (me.ride && along * me.ride < -0.4) me.ride = me.auto = 0; // шагнули навстречу: дальше сами
    if (me.ride) { along = me.ride * 1.3; const last = me.ride === near && near * me.z > 0.45; if (last) { me.exit ??= openWay(s, near); if (me.auto || me.exit.wall) face(me.exit.yaw, -0.1, dt * 0.8); } else if (me.auto) face(turnOf(s.it) + (me.ride > 0 ? Math.PI : 0), me.ride > 0 ? 0.02 : -0.34, dt); }
    if (!along && !across && Math.abs(me.lx) <= lim) return false;
    me.z += along * dt / hz; me.lx += across * dt; const wish = clamp(me.lx, -lim, lim); me.lx += (wish - me.lx) * (1 - Math.exp(-dt * 9)); place();
    if (near * me.z * hz > hz + (me.ride ? 0.4 : 0.14)) { me.s = me.exit = null; me.h = 0; me.ride = me.auto = 0; if (!free(me.x, me.y)) Object.assign(me, spot(me.x, me.y)); }
    else if (link?.s === s) { // оба этажа на экране: просто идём, счёт этажа меняется, когда глаза проходят перекрытие
      if (near * along < 0 && (s.up ? me.z > -0.25 : me.z < -0.35)) { if (mate) hop(); else { me.z = s.up ? -0.25 : -0.35; place(); join(); } } // второй этаж ещё строится: ждём его на ступеньке
    } else if (near * along < 0 && (s.up ? me.z > 0.1 : me.z < 0.4)) climb(s); // меняем этаж там, где на следующем уже видно комнату
    return true;
  }
  /** Дверь закрылась, пока стоим в проёме: отступаем туда, откуда пришли. */
  function stepBack(dt) {
    const need = 0.18 + T / 2;
    for (const b of barriers) {
      if (!b.door) continue; const dx = b.b.x - b.a.x, dy = b.b.y - b.a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, off = (me.x - b.a.x) * nx + (me.y - b.a.y) * ny, along = ((me.x - b.a.x) * dx + (me.y - b.a.y) * dy) / len;
      if (along < -0.2 || along > len + 0.2 || Math.abs(off) > 1.2) { b.push = 0; continue; }
      if (Math.abs(off) >= need - 0.01) { b.came = Math.sign(off); b.push = 0; continue; }
      if (!shut(b)) { b.push = 0; continue; }
      if (!b.push) { b.run = 0; const ok = (side) => { const t = clamp(along, 0.2, len - 0.2); return free(b.a.x + dx / len * t + nx * side * (need + 0.02), b.a.y + dy / len * t + ny * side * (need + 0.02)); }; b.push = Math.abs(off) > need * 0.6 ? Math.sign(off) : b.came || Math.sign(off) || 1; if (!ok(b.push) && ok(-b.push)) b.push = -b.push; }
      const rest = b.push * (b.push * need - off); b.run = Math.min(1.5, (b.run || 0) + dt * 7, 0.12 + rest * 8); const go = Math.min(dt * b.run, rest); me.x += nx * b.push * go; me.y += ny * b.push * go; return true;
    }
    return false;
  }
  function startWalk(from, now) {
    if (walking || compact || !rooms.length) return; join();
    let at = strolls.get(floorIndex), yaw = at?.yaw;
    const s = from != null && stairs.find((o) => o.to === from), mid2 = s && start.stair; start.stair = null;
    if (mid2) yaw = mid2.yaw + turnOf(s.it);
    else if (s) { const side = s.up ? -1 : 1, away = local(s.it, 0, side * ((s.it.d || 2.4) / 2 + 0.45)); at = away; yaw = Math.atan2(-(away.x - s.it.x), -(away.y - s.it.y)); }
    else if (inRoom >= 0) { at = standOf(inRoom); yaw = gaze.yaw; }
    else if (!at) { const i = Math.max(0, fronts.length ? roomAt(rooms, fronts[0].x - Math.sin(fronts[0].ry) * 0.6, fronts[0].y - Math.cos(fronts[0].ry) * 0.6) : 0); at = centerOf(i); yaw = fronts.length ? fronts[0].ry : 0; }
    me.h = 0; me.s = me.path = null; me.ride = me.auto = 0;
    me.exit = null; if (mid2) { me.s = s; me.lx = mid2.x * (s.it.w || 1); me.z = mid2.z; me.ride = s.up ? -1 : 1; me.auto = mid2.auto; place(); mid2.keys.forEach((c) => keys.add(c)); if (mid2.locked) queueMicrotask(() => canvas.requestPointerLock?.()?.catch?.(() => {})); }
    else Object.assign(me, spot(at.x, at.y));
    gaze.yaw = yaw ?? 0; gaze.pitch = mid2 ? mid2.pitch : -0.08; gaze.fov = mid2 ? mid2.fov : 68;
    lag.set(0, 0, 0); was3.set(1e6, 0, 0); walking = true; goal = null; controls.enabled = false; camera.near = 0.05; inRoom = roomAt(rooms, me.x, me.y);
    flight = { t: now ? 0.999 : 0, from: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, lift: now ? 1 : lift, to: 1, pos: V3(me.x, EYE + me.h, me.y) };
    showInside(true); refreshLight(); paintPins(); if (!mid2) tell(hand.touch ? "Слева джойстик, пальцем по экрану осматриваетесь. Двери и свет открываются касанием" : "W A S D или стрелки идти. Щелчок по двери открывает её, по выключателю включает свет", 6000);
  }
  function walkStep(dt) {
    const on = (...k) => (k.some((q) => keys.has(q)) ? 1 : 0), go = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") - stick.y, side = on("KeyD") - on("KeyA") + stick.x, turn = on("ArrowLeft") - on("ArrowRight");
    if (turn) gaze.yaw += turn * dt * 2;
    if (leaving) return false;
    if (me.s) return stairStep(dt, go, side) || !!turn;
    if (stepBack(dt)) { for (const m of movers) m.held = m.corners.length > 0 && sweep(m).length > 1 && m.path.some((r) => hit2(r, me.x, me.y)); return true; }
    if (makeWay(dt)) return true;
    if (me.path && (go || side)) me.path = null;
    if (me.path) {
      const { s, path } = me.path, p = path[0], ex = p.x - me.x, ey = p.y - me.y, far = Math.hypot(ex, ey), f = Math.min(far, dt * 2.1); if (far > 0.02) { me.x += ex / far * f; me.y += ey / far * f; if (far > 0.25) face(Math.atan2(-ex, -ey), -0.1, dt); }
      if (far - f < 0.03) { path.shift(); if (!path.length) { me.path = null; const q = onStairs(s, me.x, me.y, 0.3); Object.assign(me, { s, lx: q?.x ?? 0, z: q?.z ?? (s.up ? -1.1 : 1.1), ride: s.up ? 1 : -1, auto: true }); } }
      return true;
    }
    if (!go && !side) return !!turn;
    const n = Math.ceil(dt / 0.05), f = dt / n * 1.9 / Math.max(1, Math.hypot(go, side)), sin = Math.sin(gaze.yaw), cos = Math.cos(gaze.yaw), dx = (-sin * go + cos * side) * f, dy = (-cos * go - sin * side) * f;
    for (let i = 0; i < n; i++) {
      const s = stairs.find((o) => o.to != null && onStairs(o, me.x + dx, me.y + dy, 0.12) && !onStairs(o, me.x, me.y, 0.12)), end = s && onStairs(s, me.x + dx, me.y + dy, 0.12).z;
      if (s && (s.up ? end < -0.9 : end > 0.9)) { const q = onStairs(s, me.x + dx, me.y + dy, 0.12); Object.assign(me, { s, lx: q.x, z: q.z, ride: 0, auto: 0 }); return true; } // на лестницу только с её начала
      const was = [me.x, me.y]; if (free(me.x + dx, me.y)) me.x += dx; if (free(me.x, me.y + dy)) me.y += dy;
      lean(dt / n, dx, dy, Math.hypot(me.x - was[0], me.y - was[1]) > Math.hypot(dx, dy) * 0.3);
    }
    const room = roomAt(rooms, me.x, me.y), near = stairs.some((s) => Math.hypot(s.it.x - me.x, s.it.y - me.y) < 3), edge = barriers.some((b) => b.door && toLine(me.x, me.y, b.a, b.b) < 0.1);
    if ((room !== inRoom && !edge) || near !== walkStep.near) { const out = (room < 0) !== (inRoom < 0); walkStep.near = near; if (!edge) inRoom = room; if (out) refreshLight(); paintPins(); }
    return true;
  }

  // ---------- дождь и снег: только снаружи ----------
  let falls = null, snowGround = null, fallKind = "", fallAt = 0;
  function setFall(kind) {
    if (cellar) return; fallKind = kind; if (falls) { scene.remove(falls); falls.geometry.dispose(); falls = null; }
    if (kind === "snow" && !snowGround && !scenic) {
      const m = own(mat(0xe8eef6, 0.9).clone()); m.onBeforeCompile = lampShader; const R = span * 0.9 + 16;
      snowGround = sheet(Array.from({ length: 64 }, (_, i) => ({ x: mid.x + Math.cos(i / 32 * Math.PI) * R, y: mid.y + Math.sin(i / 32 * Math.PI) * R })), wells, m, -0.105);
    }
    if (snowGround) snowGround.visible = kind === "snow";
    if (!kind) return;
    const rain = kind === "rain", n = 1400, step = rain ? 6 : 3, a = new Float32Array(n * step), wide = span / 2 + 8;
    for (let i = 0; i < n; i++) { let x, z; do { x = mid.x + (Math.random() - 0.5) * 2 * wide; z = mid.y + (Math.random() - 0.5) * 2 * wide; } while (x > low.x - 0.2 && x < high.x + 0.2 && z > low.y - 0.2 && z < high.y + 0.2); const y = Math.random() * 7; a.set(rain ? [x, y, z, x - 0.03, y + 0.34, z] : [x, y, z], i * step); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    falls = rain ? new THREE.LineSegments(g, own(weather(new THREE.LineBasicMaterial({ color: 0xaecbff, transparent: true, opacity: 0.55 })))) : new THREE.Points(g, own(weather(new THREE.PointsMaterial({ color: 0xffffff, size: 0.06, transparent: true, opacity: 0.9 }), true)));
    falls.frustumCulled = false; scene.add(falls);
  }
  /** Капли и снежинки между глазом и домом не рисуем: иначе сверху кажется, что снег идёт в комнатах. Снежинки круглые. */
  const outdoor = { uHouse: { value: new THREE.Vector4(low.x, low.y, high.x, high.y) }, uAbove: { value: 1 } };
  const weather = (m, round) => { m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, outdoor);
    s.vertexShader = "uniform vec4 uHouse; uniform float uAbove; varying float vOver;\n" + s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vOver = 0.0; vec3 way = position - cameraPosition;
      if (uAbove > 0.5 && way.y < -0.001) for (int i = 0; i < 3; i++) {
        float t = (${H.toFixed(2)} * 0.5 * float(i) - cameraPosition.y) / way.y; vec2 q = cameraPosition.xz + way.xz * t;
        if (t > 0.98 && q.x > uHouse.x - 0.15 && q.x < uHouse.z + 0.15 && q.y > uHouse.y - 0.15 && q.y < uHouse.w + 0.15) vOver = 1.0;
      }`);
    s.fragmentShader = "varying float vOver;\n" + s.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
      if (vOver > 0.01) discard;${round ? " float far = length(gl_PointCoord - 0.5); if (far > 0.5) discard;" : ""}`);
  }; return m; };
  /** Осадки идут только на большом экране: в маленьком окне дом не тратит заряд. */
  function fall(now) {
    outdoor.uAbove.value = indoor() ? 0 : 1;
    if (!falls || compact || now - fallAt < 45) return false;
    const dt = Math.min(0.1, (now - fallAt) / 1000), rain = fallKind === "rain", step = rain ? 6 : 3, p = falls.geometry.attributes.position, a = p.array; fallAt = now;
    for (let i = 0; i < a.length; i += step) { const dy = a[i + 1] < 0 ? 7 : -(rain ? 9 : 0.8) * dt; a[i + 1] += dy; if (rain) a[i + 4] += dy; else a[i] += Math.sin(now / 900 + i) * 0.004; }
    p.needsUpdate = true; return true;
  }
  const v = V3(0, 0, 0);
  /** Метки не налезают друг на друга: расходятся в стороны, линия ведёт к своей вещи. */
  let keep = [], still = 0, stillAt = ""; // после нажатия подписи несколько секунд стоят на месте: под пальцем не окажется соседняя
  function arrange() {
    const shown = [], top = indoor() ? 66 : 8, from = [...camera.matrixWorldInverse.elements, camera.fov, W, Hh].map((q) => q.toFixed(3)).join(), stay2 = performance.now() < still && from === stillAt; stillAt = from;
    for (const p of pins) {
      v.copy(p.at); if (p.high) v.y *= cut + (K - cut) * lift; v.project(camera); const ok = !flight && v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02;
      p.el.style.visibility = p.line.style.visibility = ok ? "" : "hidden"; if (!ok) continue;
      if (!p.w) { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }
      p.ax = (v.x + 1) / 2 * W; p.ay = (1 - v.y) / 2 * Hh; p.x = p.ax; p.y = p.ay;
      if (keep.some((r) => r.over && p.ax > r.x1 && p.ax < r.x2 && p.ay > r.y1 && p.ay < r.y2)) { p.el.style.visibility = p.line.style.visibility = "hidden"; continue; } // вещь под открытой панелью
      shown.push(p);
    }
    const hold = (p) => { p.x = clamp(p.x, p.w / 2 + 6, W - p.w / 2 - 6); p.y = clamp(p.y, top + p.h / 2, Hh - p.h / 2 - 8);
      for (const r of keep) { // не под кнопками вокруг дома
        if (p.x + p.w / 2 <= r.x1 || p.x - p.w / 2 >= r.x2 || p.y + p.h / 2 <= r.y1 || p.y - p.h / 2 >= r.y2) continue;
        if (r.y2 - r.y1 > r.x2 - r.x1 && r.x2 - r.x1 < W * 0.7) p.x = r.x1 > W / 2 ? r.x1 - p.w / 2 - 6 : r.x2 + p.w / 2 + 6; else p.y = r.y1 > Hh / 2 ? r.y1 - p.h / 2 - 6 : r.y2 + p.h / 2 + 6;
      } }; if (stay2) for (const p of shown) if (p.left !== undefined) { p.x = clamp(p.left + p.w / 2, p.w / 2 + 6, W - p.w / 2 - 6); p.y = p.mid; p.stays = true; }
    shown.forEach((p) => { if (!p.stays) hold(p); });
    for (let n = 0; n < 40; n++) {
      let hits = 0;
      for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
        const a = shown[i], b = shown[j]; if (a.stays && b.stays) continue; const dx = b.x - a.x, dy = b.y - a.y, ox = (a.w + b.w) / 2 + 5 - Math.abs(dx), oy = (a.h + b.h) / 2 + 5 - Math.abs(dy); if (ox <= 0 || oy <= 0) continue; hits++;
        const ka = a.stays ? 0 : b.stays ? 1 : a.fixed === b.fixed ? 0.5 : a.fixed ? 0 : 1, kb = 1 - ka;
        if (oy <= ox) { const d = dy < 0 ? -oy : oy; a.y -= d * ka; b.y += d * kb; } else { const d = dx < 0 ? -ox : ox; a.x -= d * ka; b.x += d * kb; }
      }
      shown.forEach((p) => { if (!p.stays) hold(p); }); if (!hits) break;
    }
    for (const p of shown) {
      p.left = p.x - p.w / 2; p.mid = p.y; p.stays = false;
      p.el.style.transform = `translate(${(p.x - p.w / 2).toFixed(1)}px,${(p.y - p.h / 2).toFixed(1)}px)`; const dx = p.ax - p.x, dy = p.ay - p.y, len = Math.hypot(dx, dy);
      p.line.style.width = len > 8 ? len.toFixed(1) + "px" : "0"; p.line.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
    }
  }

  // ---------- палец и мышь ----------
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), ground = new THREE.Plane(V3(0, 1, 0), 0);
  const core = V3(0, 0, 0), side3 = V3(0, 0, 0);
  /** Стена закрывает вещь: стоит перед ней или вещь висит с другой её стороны, а зона нажатия выступает к нам сквозь стену. */
  const hides = (w, h) => {
    if (w.distance > h.distance + 0.5) return false; if (w.distance < h.distance - 0.2) return true;
    h.object.getWorldPosition(core); side3.copy(w.face.normal).transformDirection(w.object.matrixWorld); return core.sub(w.point).dot(side3) < -0.02;
  };
  /** Вещь висит за створкой двери, окна или ворот: сначала надо отодвинуть створку. */
  const behindLeaf = (l, h) => { if (h.object.userData.leaf ? h.distance < l.distance + 0.3 : h.distance < l.distance - 0.12) return false; const eye = l.object.worldToLocal(side3.copy(camera.position)).z; return l.object.worldToLocal(h.object.getWorldPosition(core)).z * Math.sign(eye) < -0.03; };
  /** Насколько мимо середины зоны попали: 0 - точно в центр, 1 - в самый край. */
  const offCenter = (h) => { const { width: w, height: t, depth: d } = h.object.geometry.parameters, p = h.object.worldToLocal(core.copy(h.point)), all3 = [[p.x, w], [p.y, t], [p.z, d]].sort((a, b) => b[1] - a[1]); return Math.max(...all3.slice(0, 2).map(([v2, s]) => Math.abs(v2) / s * 2)); };
  function under(e) {
    const b = canvas.getBoundingClientRect(); if (!e || document.pointerLockElement === canvas) mouse.set(0, 0); else mouse.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(mouse, camera);
    let hits = ray.intersectObjects(clickable.filter((m) => !(m.userData.court && lofty()) && !m.userData[indoor() ? "fromAfar" : "inRoom"] && !(m.userData.travel && inRoom >= 0 && !walking)), false);
    if (indoor()) { const walls3 = ray.intersectObjects(wallMeshes, false); const leaves = hits.filter((h) => h.object.userData.leaf); hits = hits.filter((h) => !walls3.some((w) => hides(w, h)) && !leaves.some((l) => l !== h && behindLeaf(l, h)) && !(h.object.userData.travel && h.point.y < -0.05 && camera.position.y > 0.3)); } // к лестнице вниз - только через проём, а не сквозь пол
    const first = hits[0]; let found = first;
    if (first && indoor()) {
      // рядом на одной стене зоны нажатия заходят друг на друга: берём ту вещь, к середине которой попали ближе
      const flush = hits.filter((h) => h.distance < first.distance + 0.12); if (flush.length > 1) found = flush.map((h) => [offCenter(h), h]).sort((a, b) => a[0] - b[0])[0][1];
      // дверца важнее прибора, внутри которого она стоит, но только если смотрим вблизи
      if (!first.object.userData.leaf) found = hits.find((h) => h.object.userData.flap && h.distance < first.distance + 0.6) || found;
    }
    if (found) return Object.assign(found.object.userData.action, { say: found.object.userData.d?.name || found.object.userData.say });
    if (compact || indoor()) return null; // изнутри по комнатам не прыгаем: выход только кнопкой «Весь дом»
    const at = (y) => { ground.constant = -y; return ray.ray.intersectPlane(ground, V3(0, 0, 0)); }, low0 = at(0);
    let i = low0 ? roomAt(rooms, low0.x, low0.z) : -1; if (i < 0) { const cap = at(H); i = cap ? roomAt(rooms, cap.x, cap.z) : -1; }
    return i >= 0 ? () => enterRoom(i) : null;
  }
  const listeners = [];
  /** Слушает только этаж, на котором мы сейчас. */
  const listen = (target, type, act, opts) => { const fn = (e) => { if (!aside) act(e); }; target.addEventListener(type, fn, opts); listeners.push(() => target.removeEventListener(type, fn, opts)); };
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* палец уже отпущен */ } };
  // ---------- правка: выбрать вещь и потянуть её ----------
  const fixing = () => !!api.edit?.on() && !walking && !flight;
  const editor = api.edit ? studio.editing({ THREE, scene, camera, floor, rooms, bodies3, clickable, boards, edit: api.edit, indoor, room: () => inRoom, tall: () => H * (cut + (K - cut) * lift), walls: () => wallMeshes, hung: (type) => furniture.HUNG.includes(type) || ["tv", "ac", "radiator"].includes(type),
    hidden: (m) => m.userData[indoor() ? "fromAfar" : "inRoom"] || (m.userData.court && lofty()) }) : null;
  const aimAt = (e) => { const b = canvas.getBoundingClientRect(); mouse.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(mouse, camera); return ray; };
  const mark = () => { editor?.show(api.edit.on() ? api.edit.sel() : null); stir(); };
  listen(canvas, "pointerdown", (e) => { hand.on.add(e.pointerId); if (hand.on.size === 1 && fixing() && editor.down(aimAt(e))) { hand.press = [e.clientX, e.clientY]; goal = null; touched = true; controls.enabled = false; capture(canvas, e.pointerId); return stir(); } if (editor?.busy) return; hand.press = hand.on.size === 1 ? [e.clientX, e.clientY] : null; goal = null; touched = true; if (indoor()) { hand.held = [e.clientX, e.clientY]; capture(canvas, e.pointerId); if (walking && hand.touch !== (e.pointerType !== "mouse")) { hand.touch = !hand.touch; helpers(); } } stir(); });
  listen(canvas, "pointermove", (e) => {
    if (editor?.busy) { if (hand.press && Math.hypot(e.clientX - hand.press[0], e.clientY - hand.press[1]) < 5) return; hand.press = null; editor.move(aimAt(e)); return stir(); }
    if (document.pointerLockElement === canvas) { gaze.yaw -= e.movementX * 0.0025; gaze.pitch = clamp(gaze.pitch - e.movementY * 0.0025, -1.1, 1.1); stir(); }
    else if (hand.held && indoor()) { gaze.yaw += (e.clientX - hand.held[0]) * 0.005; gaze.pitch = clamp(gaze.pitch + (e.clientY - hand.held[1]) * 0.004, -1.1, 1.1); hand.held = [e.clientX, e.clientY]; stir(); }
    else if (!hand.on.size && e.pointerType === "mouse") canvas.style.cursor = under(e) ? "pointer" : "grab";
  });
  const letGo = () => { if (!editor?.busy) return false; editor.up(); hand.press = null; controls.enabled = !indoor(); stir(); return true; };
  listen(canvas, "pointercancel", letGo);
  listen(canvas, "pointerup", (e) => { if (letGo()) return; const p = hand.press; if (p && fixing()) { if (Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 7) { const i = editor.tap(aimAt(e)); if (i >= 0 && !indoor()) enterRoom(i); stir(); } return; } if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) < 7) { const hit = under(e), now = performance.now(); if (hit) { if (hit === hand.last && now - hand.at < 350) return; hand.last = hit; hand.at = now; hit(); } else if (walking && e.pointerType === "mouse" && document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => tell("Браузер не отдал мышь: щёлкните ещё раз или осматривайтесь с зажатой кнопкой", 4000)); stir(); } });
  listen(document, "pointerlockchange", helpers);
  const tilt = (e) => { const r = joy.getBoundingClientRect(), max = r.width / 2; let dx = e.clientX - r.left - max, dy = e.clientY - r.top - max; const f = Math.min(1, max / (Math.hypot(dx, dy) || 1)); dx *= f; dy *= f; stick.x = dx / max; stick.y = dy / max; joy.firstChild.style.transform = `translate(${dx * 0.62}px,${dy * 0.62}px)`; };
  const drop = () => { hand.stick = null; stick.x = stick.y = 0; joy.firstChild.style.transform = ""; };
  listen(joy, "pointerdown", (e) => { e.preventDefault(); hand.stick = e.pointerId; capture(joy, hand.stick); tilt(e); }); listen(joy, "pointermove", (e) => { if (e.pointerId === hand.stick) tilt(e); });
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => listen(joy, t, drop));
  const wasStick = start.stair?.stick; // палец остался на джойстике, пока менялся этаж
  ["pointerup", "pointercancel", "pointerleave"].forEach((t) => listen(canvas, t, (e) => { hand.on.delete(e.pointerId); hand.held = null; }));
  listen(canvas, "wheel", (e) => { touched = true; if (indoor()) { e.preventDefault(); gaze.fov = clamp(gaze.fov + e.deltaY * 0.03, 45, 90); } stir(); }, { passive: false });
  listen(window, "keydown", (e) => {
    if (e.code === "Escape" && indoor() && !e.defaultPrevented) return exitRoom();
    if (!walking || e.target.closest?.("input,textarea,select")) return;
    keys.add(e.code); if (e.code.startsWith("Arrow")) e.preventDefault();
  });
  listen(window, "keyup", (e) => keys.delete(e.code)); listen(window, "blur", () => keys.clear());
  controls.addEventListener("change", () => { dirty = true; });

  // ---------- зеркала: отражают, только когда вы в той же комнате и смотрите на них ----------
  const mirrors = []; scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (o.userData.mirror) { const p = V3(0, 0, 0.3).applyMatrix4(new THREE.Matrix4().extractRotation(o.matrixWorld)).add(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)); mirrors.push({ o, plain: o.material, room: roomAt(rooms, p.x, p.z), glass: null }); } });
  const eye2 = new THREE.PerspectiveCamera(), sight = new THREE.Frustum();
  function reflect() {
    if (!mirrors.length) return; ready(); camera.updateMatrixWorld();
    for (const m of mirrors) {
      const { o } = m, n = V3(0, 0, 1).transformDirection(o.matrixWorld), p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).addScaledVector(n, 0.004), eye = p.clone().sub(camera.position);
      const seen = indoor() && m.room === inRoom && eye.dot(n) < 0 && sight.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsObject(o);
      if (!seen) { o.material = m.plain; continue; }
      m.target ||= own(new THREE.WebGLRenderTarget(640, 640, { samples: 2, type: THREE.HalfFloatType }));
      m.glass ||= own(new THREE.ShaderMaterial({ uniforms: { shot: { value: m.target.texture }, turn: { value: new THREE.Matrix4() } },
        vertexShader: "uniform mat4 turn; varying vec4 at; void main() { at = turn * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform sampler2D shot; varying vec4 at; void main() { gl_FragColor = vec4(texture2DProj(shot, at).rgb * vec3(0.9, 0.94, 0.95), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}" }));
      const rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
      eye2.position.copy(eye.reflect(n).negate().add(p)); const to = p.clone().sub(V3(0, 0, -1).applyMatrix4(rot).add(camera.position)).reflect(n).negate().add(p);
      eye2.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); eye2.lookAt(to); eye2.updateMatrixWorld(); eye2.projectionMatrix.copy(camera.projectionMatrix);
      m.glass.uniforms.turn.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye2.projectionMatrix).multiply(eye2.matrixWorldInverse).multiply(o.matrixWorld);
      // всё, что за зеркалом, отсекаем: ближняя плоскость проходит по самому стеклу
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p).applyMatrix4(eye2.matrixWorldInverse), clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), e = eye2.projectionMatrix.elements;
      clip.multiplyScalar(2 / clip.dot(new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]))); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
      o.visible = false; renderer.setRenderTarget(m.target); renderer.clear(); renderer.render(scene, eye2); renderer.setRenderTarget(null); o.visible = true; o.material = m.glass;
    }
  }

  // ---------- два этажа вместе: лестница между первым этажом и подвалом настоящая ----------
  const self = {}, rounded = (v2) => ((v2 || 0) % 360 + 360) % 360;
  let shade = true, brisk = 16, heavy = 0, frameNo = 0, wasMoving = false, joint = false;
  /** Лестница, под которой (или над которой) можно показать соседний этаж: на обоих планах она одного размера и повёрнута одинаково. */
  const link = (() => {
    const s = stairs.find((o) => o.to != null && (cellar ? o.up && floorIndex === plan.floors.length - 2 : plan.floors[o.to].name === "Подвал")), there = s && plan.floors[s.to].items.find((it) => it.type === "stairs");
    return there && plan.floors[s.to].rooms.length && api.onFloor && rounded(there.rot) === rounded(s.it.rot) && Math.abs((there.w || 1) - (s.it.w || 1)) < 0.05 && Math.abs((there.d || 2.4) - (s.it.d || 2.4)) < 0.05 ? { s } : null;
  })();
  self.link = link;
  /** Строим соседний этаж заранее: пока человек дойдёт до лестницы, он уже готов. */
  function join() {
    if (!link || mate || kin.joining) return; kin.joining = true;
    storey(host, plan, link.s.to, api, {}, kin).then((other) => { if (!kin.dead) { mate = other; other.pair(self); stir(); } }).catch((err) => console.warn("[bms] 3D", err));
  }
  self.pair = (other) => { mate = other; };
  const soon = () => { if (link && !mate) { clearTimeout(kin.wait); kin.wait = setTimeout(() => { if (!compact && !dead) join(); }, 1500); } };
  /** Уходим с этажа: он остаётся на экране за проёмом лестницы. */
  function leave() { aside = true; walking = false; inRoom = -1; flight = goal = null; peeked = null; lift = 1; setLift(); showInside(true); refreshLight(); paintPins(); }
  /** Встаём на этот этаж: на ходу с лестницы или в обзор, если нажали на кнопку этажа. */
  function take(onStair) {
    aside = false; kin.now = self; me.path = me.exit = null; W = host.clientWidth || W; Hh = host.clientHeight || Hh; compact = !!api.compact?.(); controls.maxDistance = span * 5 + 10;
    if (onStair) { walking = true; me.s = link.s; place(); inRoom = roomAt(rooms, me.x, me.y); }
    else { me.s = null; me.h = 0; inRoom = -1; lift = 0; setLift(); showInside(false); controls.enabled = true; camera.near = 0.1; camera.fov = 32; camera.updateProjectionMatrix(); home(true); }
    refreshLight(); paintPins(); shade = true;
  }
  const hop = () => { const to = link.s.to; leave(); mate.take(true); api.onFloor(to, { alive: true }); };
  function show(i) {
    if (i === floorIndex) return true; if (!mate || mate.floorIndex !== i) return false;
    if (walking) { stay(); keys.clear(); if (document.pointerLockElement === canvas) document.exitPointerLock(); }
    leave(); mate.take(false); return true;
  }
  /** Мы на другом этаже, а здесь всё живёт: двери, шторы, клавиши. */
  function tick(dt) {
    let alive = false; for (const a of anims) if (a(dt)) alive = true;
    if (moving > 0) { moving--; dirty = true; } if (alive || dirty) shade = true; const any = alive || dirty; dirty = false; return any;
  }
  /** Отдаём материалам лампы этого этажа. */
  const ready = () => { for (const key in worn) worn[key].value = lights[key].value; renderer.toneMappingExposure = exposure; if (shade) { shade = false; renderer.shadowMap.needsUpdate = true; } };
  /** over - поверх уже нарисованного этажа. */
  function draw(over) {
    if (town) { const d = camera.position.distanceTo(sun.target.position) * (1 - lift); scene.fog.near = d + town.fog[0]; scene.fog.far = d + town.fog[1]; if (town.aim(camera, sun.target.position, span / 2, lift)) shade = true; }
    ready(); const back = scene.background; if (over) { scene.background = null; renderer.autoClear = false; }
    renderer.render(scene, camera); scene.background = back; renderer.autoClear = true;
  }
  /** Что видно у проёма: настоящий соседний этаж или нарисованный спуск и шахта. */
  self.open3 = (on) => { const s = link.s; if (s.pit) s.pit.visible = !on; else { s.shaft.visible = !on && indoor(); s.collar.visible = on; capMat.visible = threadMat.visible = !on; } joint = on; shade = true; };
  const well = new THREE.Box3(), eyes = new THREE.Frustum(), shift = V3(0, 0, 0);
  /** Кадр. Внутри дома в проёме лестницы виден соседний этаж: сначала рисуем верхний, поверх него подвал. */
  function picture() {
    const on = !!mate && indoor() && !flight; if (mate && on !== joint) { self.open3(on); mate.open3(on); }
    if (!on) return draw();
    const s = link.s, there = mate.link.s, y = cellar ? RISE : 0; well.makeEmpty(); s.hole.forEach((p) => { well.expandByPoint(shift.set(p.x, y - 0.4, p.y)); well.expandByPoint(shift.set(p.x, y + 0.1, p.y)); });
    camera.updateMatrixWorld(); if (!eyes.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsBox(well) && !me.s) return draw();
    const go = V3(there.it.x - s.it.x, cellar ? -RISE : RISE, there.it.y - s.it.y), other = (over) => { camera.position.add(go); mate.draw(over); camera.position.sub(go); };
    if (cellar) { other(false); renderer.clearDepth(); draw(true); } else { draw(); other(true); }
    camera.updateMatrixWorld();
  }
  /** Подпись под точкой в центре: на что сейчас нажмём. */
  function name3(now) {
    if (cross.hidden || now - (name3.at || 0) < 90) return; name3.at = now; const { say } = under() || {}, text = (typeof say === "function" ? say() : say) || "";
    cross.classList.toggle("p3-hot", !!text); if (aim.textContent !== text) aim.textContent = text; aim.hidden = !text;
  }

  // ---------- показ ----------
  const SHARP = [1.5, 1.25, 1, 0.75].map((r) => Math.min(window.devicePixelRatio || 1, r)).filter((r, i, a) => a.indexOf(r) === i); let sharp = studio.sharp || 0, slow = 0, dead = false, settled = Infinity;
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; W = w; Hh = h; if (aside) return; renderer.setPixelRatio(SHARP[Math.min(sharp, SHARP.length - 1)]); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    pins.forEach((p) => { p.w = 0; }); if (!indoor() && !flight && !touched) home(true); stir();
  };
  animate(() => cut, (v) => { cut = v; setLift(); }, () => (view.low ? 0.3 : 1));
  if (!lead) showInside(true); refresh(); resize(); setLift(); paintPins(); if (start.walk) startWalk(start.from, true);
  if (wasStick) { joy.hidden = false; try { joy.setPointerCapture(wasStick.id); hand.stick = wasStick.id; stick.x = wasStick.x; stick.y = wasStick.y; } catch { drop(); } }
  await Promise.race([renderer.compileAsync(scene, camera), new Promise((f) => setTimeout(f, 20000))]).catch(() => {});
  const release = () => {
    dead = true; town?.dispose(); if (walking) stay(); [kin.tipTimer, kin.wait, peekOff, raysOff].forEach(clearTimeout); clearInterval(timer); if (document.pointerLockElement === canvas) document.exitPointerLock(); observer.disconnect(); listeners.forEach((f) => f()); controls.dispose(); renderer.setAnimationLoop(null);
    scene.traverse((o) => { o.geometry?.dispose(); if (o.isLight) o.dispose?.(); if (o.material && !k.shared(o.material)) o.material.dispose(); }); owned.forEach((m) => m.dispose()); worn.lampCount.value = 0; if (!lead) return; if (canvas.parentNode === host) canvas.remove(); ui.remove(); releaseGpu();
  };
  const timer = setInterval(refresh, 500), observer = new ResizeObserver(resize); observer.observe(host);
  /** Откуда смотрим сейчас: по этому после правки дом строится заново, а взгляд остаётся на месте. */
  const eye = () => { const veil = curtainOf(); veil.style.animation = "none"; return { ...view, veil, eye: { pos: camera.position.toArray(), to: controls.target.toArray(), room: inRoom, gaze: { ...gaze } } }; };
  if (lead && start.eye) {
    const { pos, to, room, gaze: g } = start.eye; if (room >= 0 && rooms[room]) { enterRoom(room); Object.assign(gaze, g); flight.t = 1; roomCamera(0); camera.position.copy(flight ? flight.pos : V3(standOf(room).x, EYE, standOf(room).y)); }
    else { camera.position.fromArray(pos); controls.target.fromArray(to); touched = true; controls.update(); }
  }
  if (editor) mark();
  Object.assign(self, { eye, mark, release, enterRoom, exitRoom, walk: () => startWalk(), set, tell, show, tick, take, draw, loop, floorIndex, stairs, _: { movers, printNow, hit2, tap, scene, camera, renderer, devices, drafts, pretend, refreshLight, boards, openings, windows, me, gaze, keys, free, walkStep, stairs, under } });
  for (const [key, read] of Object.entries({ scenic: () => scenic, room: () => inRoom, walking: () => walking, only: () => view.only, warmth: () => heat.some((lid) => lid.t != null), motors: () => motors.length + devices.filter((d) => d.role === "cover").length })) Object.defineProperty(self, key, { get: read });
  kin.all.push(self); settled = performance.now() + 2500;
  if (!lead) { if (kin.dead) release(); return self; }
  kin.now = self; ui.querySelector(".p3-wait").remove(); host.insertBefore(canvas, ui); if (!compact) soon();
  if (start.veil) { const veil = start.veil; start.veil = null; setTimeout(() => { veil.style.opacity = 0; setTimeout(() => veil.remove(), 600); }, 90); }
  renderer.setAnimationLoop(() => { if (!dead) kin.now.loop(); });
  return self;

  function loop() {
    const now = performance.now(), raw = now - kin.last, dt = Math.min(0.1, raw / 1000); kin.last = now; brisk += (Math.min(60, raw) - brisk) * 0.06; if (brisk > 19) heavy = now + 8000;
    if (goal) { const e = 1 - Math.exp(-dt * 6); camera.position.lerp(goal.p, e); controls.target.lerp(goal.t, e); dirty = true; if (camera.position.distanceTo(goal.p) < 0.01) goal = null; }
    if (walking && !flight && walkStep(dt)) dirty = true;
    if (aside) return kin.now.loop(); // на этом шаге перешли на другой этаж
    if (indoor() || flight) roomCamera(dt); else controls.update();
    if (fall(now)) dirty = true;
    let alive = false; for (const a of anims) if (a(dt)) alive = true;
    if (mate?.tick(dt)) dirty = true;
    if (alive) dirty = true;
    if (moving > 0) { moving--; dirty = true; }
    const turning = alive || !!flight; if (turning ? frameNo++ % (now < heavy || joint ? 3 : 1) === 0 : wasMoving || moving > 0) shade = true; // тени дорогие: если кадры не успевают, каждый третий и последний
    const drew = wasMoving; wasMoving = turning; if (!dirty && !drew) return;
    dirty = false; reflect(); picture(); arrange(); if (walking) name3(now);
    // кадры не успевают: снижаем чёткость на ступень
    if (now > settled && raw < 400) { slow = raw > 40 ? slow + raw : Math.max(0, slow - raw); if (slow > 1200 && sharp < SHARP.length - 1) { studio.sharp = ++sharp; slow = 0; settled = now + 1000; resize(); } }
  }

  /** Сменить вид: см. start в начале файла. */
  function set(next) {
    const top = next.top !== undefined && next.top !== view.top; Object.assign(view, next); delete view.walk;
    if (top || next.home) { if (indoor()) exitRoom(); home(false); } else if (next.low !== undefined || next.mode !== undefined || next.heat) { if (indoor()) exitRoom(); }
    refresh(); paintPins();
    if (next.only && next.only !== "over" && inRoom >= 0 && !pins.length) tell({ light: "В этой комнате нет ламп на плане", openings: "В этой комнате нет штор и моторов. Двери и окна открываются касанием" }[next.only] || "В этой комнате нет приборов на плане", 4000);
  }
}
