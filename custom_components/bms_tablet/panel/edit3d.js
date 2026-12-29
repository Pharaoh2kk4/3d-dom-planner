/**
 * Правка чертежа прямо в 3D: нажали на вещь - она выбрана, потянули - поехала. Сам чертёж меняет plan.js,
 * здесь только «на что нажали», «куда тянут» и рамка вокруг выбранного.
 *
 * api.edit: on(), tool(), sel(), at(ref) - где вещь сейчас, pick(ref), grab(ref, точка), move(точка), drop(), put(точка).
 * ref - как в plan.js: {kind: "item"|"device"|"fix"|"room", id, body?}. Точка - {x, y} в метрах чертежа.
 */
const VERSION = new URL(import.meta.url).search;
const { OPENING, roomAt } = await import(`./plan-geo.js${VERSION}`);
const { bodies } = await import(`./fixtures.js${VERSION}`);

/** c: THREE, scene, camera, floor, rooms, bodies3 (Map номер предмета -> группа), clickable, boards, walls(), indoor(), room() - в какой комнате стоим, hidden(зона), tall() - высота стен. */
export function editing(c) {
  const { THREE, scene, camera, floor, rooms, bodies3, clickable, boards } = c, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const same = (a, b) => !!a && !!b && a.kind === b.kind && a.id === b.id && (a.body || 0) === (b.body || 0);
  const fixtures = floor.fixtures || [];

  /** Какой вещи чертежа принадлежит зона нажатия. */
  function refOf(m) {
    const d = m.userData.d, board = !d && boards.find((b) => b.fix && b.g === m.parent), fix = d?.fix || board?.fix;
    if (fix) {
      const id = fixtures.indexOf(fix); if (id < 0) return null;
      const p = m.getWorldPosition(V3()), near = bodies(fix).map((b, i) => [Math.hypot(b.x - p.x, b.y - p.z), i]).sort((a, b) => a[0] - b[0])[0]; return { kind: "fix", id, body: near[1] };
    }
    if (!d?.id) return null; if (floor.devices[d.id]) return { kind: "device", id: d.id };
    const item = floor.items.findIndex((it) => it.entity === d.id), own = fixtures.findIndex((f) => f.entity === d.id);
    return item >= 0 ? { kind: "item", id: item } : own >= 0 ? { kind: "fix", id: own, body: 0 } : null;
  }

  /** Двери, окна и лестницы: короб по чертежу. */
  function hole(it) {
    const w = it.type === "stairs" ? it.w || 1 : it.w || OPENING[it.type], d = it.type === "stairs" ? it.d || 2.4 : 0.26, a = (it.rot || 0) * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a)), x = (w * cos + d * sin) / 2, z = (w * sin + d * cos) / 2, k = c.tall() / 1.45;
    const [y0, y1] = it.type === "stairs" ? [0, 0.5] : it.type === "window" && it.kind !== "balcony" ? [0.5 * k, 1.22 * k] : [0, 1.38 * k];
    return new THREE.Box3(V3(it.x - x, y0, it.y - z), V3(it.x + x, y1, it.y + z));
  }
  const boxes = (ref) => {
    if (ref.kind === "room") return null; const out = new THREE.Box3();
    if (ref.kind === "item") {
      const it = floor.items[ref.id], g = bodies3.get(ref.id); if (!it) return null; if (OPENING[it.type] || it.type === "stairs") return hole(it); if (!g) return null;
      g.updateWorldMatrix(true, true); return out.setFromObject(g);
    }
    for (const m of clickable) { const r = refOf(m); if (r && same(r, ref)) { m.updateWorldMatrix(true, false); out.union(new THREE.Box3().setFromObject(m)); } }
    if (out.isEmpty()) { const f = ref.kind === "fix" ? bodies(fixtures[ref.id] || { x: 0, y: 0, type: "socket" })[ref.body || 0] : floor.devices[ref.id]; if (!f) return null; out.setFromCenterAndSize(V3(f.x, 0.6, f.y), V3(0.3, 0.3, 0.3)); }
    return out;
  };

  /** Первая вещь на луче. Ковёр берём, только если на нём ничего нет, а то, что за стеной, не берём вовсе. */
  function pick(ray) {
    const hits = [];
    for (const [id, g] of bodies3) { if (!g.visible) continue; const h = ray.intersectObject(g, true).find((x) => !x.object.isSprite); if (h) hits.push({ ref: { kind: "item", id }, at: h.point, far: h.distance, rug: floor.items[id]?.type === "rug" }); }
    for (const h of ray.intersectObjects(clickable.filter((m) => !c.hidden(m)), false)) { const ref = refOf(h.object); if (ref) hits.push({ ref, at: h.point, far: h.distance - (ref.kind === "fix" ? 0.05 : 0) }); }
    floor.items.forEach((it, id) => { if (!OPENING[it.type] && it.type !== "stairs") return; const p = ray.ray.intersectBox(hole(it), V3()); if (p) hits.push({ ref: { kind: "item", id }, at: p, far: p.distanceTo(ray.ray.origin), hole: true }); });
    const wall = ray.intersectObjects(c.walls(), false)[0]?.distance ?? Infinity;
    const past = (h) => { if (h.hole) return 0.4; const o = c.room() >= 0 && c.edit.at(h.ref); return o && roomAt(rooms, o.x, o.y) !== c.room() ? 0 : 0.15; }; // мебель соседней комнаты сквозь стену не берём
    const seen = hits.filter((h) => h.far < wall + past(h)).sort((a, b) => a.far - b.far); return seen.find((h) => !h.rug) || seen[0] || null;
  }

  /** Точка чертежа под лучом: стена, пол или потолок, что ближе. y - высота, на которой тянут вещь. */
  const plane = new THREE.Plane(V3(0, 1, 0), 0);
  function onFloor(ray, y) { plane.constant = -y; const p = ray.ray.intersectPlane(plane, V3()); return p && p.distanceTo(ray.ray.origin) < (c.indoor() ? 14 : 400) ? { x: p.x, y: p.z, far: p.distanceTo(ray.ray.origin) } : null; }
  const onWall = (ray) => { const h = ray.intersectObjects(c.walls(), false)[0]; return h ? { x: h.point.x, y: h.point.z, far: h.distance } : null; };
  const onGlass = (ray) => floor.items.filter((it) => it.type === "window").map((it) => ray.ray.intersectBox(hole(it), V3())).filter(Boolean).map((p) => ({ x: p.x, y: p.z, far: p.distanceTo(ray.ray.origin) })).sort((a, b) => a.far - b.far)[0]; // сквозь стекло на улицу ничего не ставим
  function spot(ray) { return [onWall(ray), onFloor(ray, 0), c.indoor() ? onGlass(ray) : null, c.indoor() ? onFloor(ray, c.tall()) : null].filter(Boolean).sort((a, b) => a.far - b.far)[0] || null; }

  // ---------- рамка ----------
  const line = new THREE.LineBasicMaterial({ color: 0xffa62b, depthTest: false, transparent: true, toneMapped: false }), frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), line);
  const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffa62b, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false }));
  frame.renderOrder = 70; fill.renderOrder = 69; const mark = new THREE.Group(); mark.add(frame, fill); mark.visible = false; scene.add(mark);
  let shown = null, home = null, rest = null; // home - где вещь стояла по чертежу, rest - где стояла её модель
  /** Обвести выбранное: зовём и после подъёма стен, тогда вещи меняют высоту. */
  function show(ref) {
    shown = ref; const box = ref && boxes(ref); mark.visible = !!box && !box.isEmpty(); if (!mark.visible) return;
    const size = box.getSize(V3()).addScalar(0.05), at = box.getCenter(V3()); frame.scale.copy(size); fill.scale.copy(size); mark.position.copy(at);
    const p = c.edit.at(ref); home = p && { x: p.x, y: p.y }; const g = ref.kind === "item" ? bodies3.get(ref.id) : null; rest = { mark: at.clone(), g, at: g?.position.clone() };
  }
  /** Вещь едет за пальцем: модель и рамка сдвигаются вместе с точкой на чертеже. */
  function follow() {
    const p = shown && c.edit.at(shown); if (!p || !home || !rest) return; const dx = p.x - home.x, dz = p.y - home.y;
    mark.position.set(rest.mark.x + dx, rest.mark.y, rest.mark.z + dz); if (rest.g) rest.g.position.set(rest.at.x + dx, rest.at.y, rest.at.z + dz);
  }

  // ---------- палец ----------
  let drag = null;
  const pointOf = (ray) => (drag.wall && onWall(ray)) || onFloor(ray, drag.y);
  return {
    show, get busy() { return !!drag; }, get ref() { return shown; }, pick, boxes,
    /** Взялись за выбранную вещь? Тогда дальше тянем её, а не камеру. */
    down(ray) {
      if (c.edit.tool() !== "move" || !shown) return false; const h = pick(ray); if (!h || !same(h.ref, shown)) return false;
      const it = h.ref.kind === "item" ? floor.items[h.ref.id] : null; drag = { y: h.at.y, wall: c.indoor() && (it ? !!OPENING[it.type] || c.hung(it.type) : h.at.y < c.tall() - 0.25) };
      const from = pointOf(ray); if (!from) { drag = null; return false; } c.edit.grab(shown, from); return true;
    },
    move(ray) { const p = drag && pointOf(ray); if (!p) return; drag.moved = true; c.edit.move(p); follow(); },
    up() { if (!drag) return; drag = null; c.edit.drop(); },
    /** Короткое нажатие: выбрать вещь, а инструментом - поставить новую. Возвращает номер комнаты, если нажали на пустой пол. */
    tap(ray) {
      if (c.edit.tool() !== "move") { const p = spot(ray); if (p) c.edit.put(p); return -1; }
      const h = pick(ray); if (h) { c.edit.pick(h.ref); return -1; }
      const p = spot(ray), i = p ? roomAt(rooms, p.x, p.y) : -1; c.edit.pick(i >= 0 ? { kind: "room", id: i } : null); return i;
    },
  };
}
