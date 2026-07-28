import * as pc from '../lib/playcanvas.min.mjs';
import { loadSet, createPlacer } from './floor-kit.js';

// ---------------------------------------------------------------------------
// Floor 1 — the DCC "First Floor": an underground stone tunnel-CITY built from
// the canon spatial hierarchy — a city made of NEIGHBORHOODS (clusters of rooms),
// joined by arterial corridors, each destined to hold its own boss + characters.
// Snaps the KayKit kit (4-unit grid, 4-tall walls). Seeded → identical each load.
//
// Scaled toward ~20 min of traversal. To survive that many pieces:
//   - static meshes are BATCHED (thousands of tiles → a handful of draw calls)
//   - torch *lights* are ~1 per room (torch *meshes* everywhere, batched decor)
// Returns collision + spawn/exit + neighborhood data (for fog reveal + content).
// ---------------------------------------------------------------------------

const CELL = 4;
const GW = 54, GH = 54;                 // grid cells → 216×216 units (tunable = floor size)
const OX = -(GW * CELL) / 2, OZ = -(GH * CELL) / 2;
const HOODS = 6;                        // neighborhoods (canon: city → boroughs → neighborhoods)
const ROOMS_PER_HOOD = [4, 6];          // min..max rooms per neighborhood
const KIT = 'assets/env/kaykit/';

const PIECES = ['floor_tile_large', 'floor_tile_small', 'wall', 'wall_gated',
  'stairs', 'pillar', 'column', 'torch_mounted', 'chest', 'chest_gold',
  'barrel_large', 'barrel_small', 'crates_stacked'];

// Suburbia re-skin (compressed-suburbia direction, docs/WORLD-VISION.md).
// Hermione's optimized pack lands piece by piece in assets/env/suburbia/;
// anything missing falls back to the KayKit originals so main stays green.
// Floor tiles deliberately NOT swapped (FLOOR RULE: floors stay clean).
const SUB = 'assets/env/suburbia/';
const DRESS_SUBURBIA = {
  guild:    ['guild_fireplace', 'guild_recliner', 'guild_vhs', 'guild_counter',
             'guild_boardgames', 'guild_coatrack', 'guild_phone', 'guild_photos',
             'guild_bed', 'guild_shelf_a', 'guild_shelf_b', 'guild_desk', 'guild_chair'],
  safe:     ['guild_counter', 'guild_recliner', 'safe_cubicle', 'safe_stall', 'safe_dispenser'],
  boss:     ['scrap_totem', 'scrap_brazier', 'scrap_barricade', 'scrap_hoist'],
  combat:   ['debris_car', 'debris_cart', 'debris_vending', 'debris_sofa',
             'debris_tvs', 'debris_washer', 'debris_bicycle', 'scrap_tires'],
  restroom: ['debris_washer', 'debris_gnome'],
};
// pieces placed by special-case (not random scatter): rug flat at room center,
// fountain = safe-room healing landmark, cage = chieftain dressing.
const SUB_SPECIAL = ['guild_rug', 'guild_urn', 'safe_fountain', 'trolley_cage'];
const SUB_PIECES = [...new Set([
  'wall_straight', 'wall_doorway', 'pillar', 'scrap_wall', 'scrap_fence',
  'floor_asphalt', 'floor_guild', 'floor_scrap',
  ...Object.values(DRESS_SUBURBIA).flat(), ...SUB_SPECIAL,
])];
const SCRAP_HOOD = 3; // goblin-scrapyard district: scrap walls instead of siding

// Themed-room dressing — Quaternius Fantasy Props (correct scale). Each room type
// gets a distinct prop set so no two rooms feel the same. Fallback dressing until
// the suburbia set for that type is available.
const DRESS_BY_TYPE = {
  guild:    ['Bookcase_2', 'BookStand', 'Book_Stack_1', 'Workbench', 'Chair_1'],
  safe:     ['Table_Large', 'Chair_1', 'Stool', 'Cauldron', 'Barrel_Apples', 'Bench'],
  boss:     ['Banner_2', 'Anvil', 'CandleStick_Triple'],
  combat:   ['Barrel', 'Crate_Wooden', 'Bucket_Wooden_1'],
  restroom: ['Stool', 'Bucket_Metal'],
};
const DRESS_PIECES = [...new Set(Object.values(DRESS_BY_TYPE).flat())];

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadPieces(app) {
  const list = [
    ...PIECES.map((n) => [n, `${KIT}${n}.gltf`, false]),
    ...DRESS_PIECES.map((n) => [n, `assets/env/props/${n}.gltf`, false]),
    // suburbia pack: optional while Hermione produces it — missing is expected
    ...SUB_PIECES.map((n) => [`sub/${n}`, `${SUB}${n}.glb`, true]),
  ];
  return loadSet(app, list).then((containers) => {
    const missing = SUB_PIECES.filter((n) => !containers[`sub/${n}`]);
    if (missing.length) console.log(`FLOOR1: suburbia pack pending ${missing.length}/${SUB_PIECES.length} pieces (KayKit fallback): ${missing.join(' ')}`);
    return containers;
  });
}

/**
 * @param {pc.Application} app
 * @param {{ seed?: number }} [opts]
 * @returns {Promise<object>} { wallAABBs, floorCells, spawn, exit, key, half, neighborhoods }
 */
export async function buildFloor1(app, { seed = 20260707 } = {}) {
  const root = app.root;
  const rand = mulberry32(seed);
  const containers = await loadPieces(app);
  const { place, finish } = createPlacer(app, containers, 'floor1');

  // Suburbia overlay: swap the skin, keep the bones. Structural pieces alias
  // straight over their KayKit names so every place() call below is untouched;
  // dressing resolves per room type. Collision AABBs, door sink, batching all
  // unchanged (suburbia walls are pre-scaled 4.0-wide drop-ins).
  if (containers['sub/wall_straight']) containers.wall = containers['sub/wall_straight'];
  if (containers['sub/wall_doorway']) containers.wall_gated = containers['sub/wall_doorway'];
  if (containers['sub/pillar']) { containers.pillar = containers['sub/pillar']; containers.column = containers['sub/pillar']; }
  const dressFor = (type) => {
    const subs = (DRESS_SUBURBIA[type] || []).filter((n) => containers[`sub/${n}`]);
    return subs.length ? subs.map((n) => `sub/${n}`) : (DRESS_BY_TYPE[type] || DRESS_BY_TYPE.combat);
  };

  // --- 1. Neighborhood layout ------------------------------------------------
  const floor = new Set();
  const key = (gx, gz) => `${gx},${gz}`;
  const allRooms = [];
  const neighborhoods = [];
  const margin = 5;
  const cols = 3, rows = 2; // 6 neighborhoods spread across the city
  const overlaps = (r) => allRooms.some((o) =>
    r.x - 1 < o.x + o.w && r.x + r.w + 1 > o.x && r.z - 1 < o.z + o.h && r.z + r.h + 1 > o.z);

  for (let i = 0; i < HOODS; i++) {
    const c = i % cols, rw = (i / cols) | 0;
    const hcx = Math.round(margin + (c + 0.5) * (GW - 2 * margin) / cols + (rand() - 0.5) * 6);
    const hcz = Math.round(margin + (rw + 0.5) * (GH - 2 * margin) / rows + (rand() - 0.5) * 6);
    const rooms = [];
    const target = ROOMS_PER_HOOD[0] + Math.floor(rand() * (ROOMS_PER_HOOD[1] - ROOMS_PER_HOOD[0] + 1));
    for (let tries = 0; tries < 80 && rooms.length < target; tries++) {
      const w = 3 + Math.floor(rand() * 4), h = 3 + Math.floor(rand() * 4);
      const x = Math.max(1, Math.min(GW - w - 1, hcx + Math.round((rand() - 0.5) * 14) - (w >> 1)));
      const z = Math.max(1, Math.min(GH - h - 1, hcz + Math.round((rand() - 0.5) * 14) - (h >> 1)));
      const r = { x, z, w, h, cx: x + (w >> 1), cz: z + (h >> 1), hood: i };
      if (!overlaps(r)) { rooms.push(r); allRooms.push(r); }
    }
    neighborhoods.push({ cx: hcx, cz: hcz, rooms, index: i });
  }

  const inRoom = new Set(); // room cells (vs corridor cells) — thresholds get doors
  for (const r of allRooms) for (let gx = r.x; gx < r.x + r.w; gx++) for (let gz = r.z; gz < r.z + r.h; gz++) { floor.add(key(gx, gz)); inRoom.add(key(gx, gz)); }

  const carveH = (x0, x1, gz) => { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) floor.add(key(x, gz)); };
  const carveV = (z0, z1, gx) => { for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) floor.add(key(gx, z)); };
  const connect = (a, b) => { carveH(a.cx, b.cx, a.cz); carveV(a.cz, b.cz, b.cx); };
  // within each neighborhood: hub-and-spoke from room[0] to the rest
  for (const h of neighborhoods) for (let i = 1; i < h.rooms.length; i++) connect(h.rooms[0], h.rooms[i]);
  // arterials: chain neighborhood hubs together (city streets)
  for (let i = 1; i < neighborhoods.length; i++) {
    const a = neighborhoods[i - 1].rooms[0], b = neighborhoods[i].rooms[0];
    if (a && b) connect(a, b);
  }

  // --- 2. Floors + walls + collision -----------------------------------------
  const wallAABBs = [];
  const W = 0.6;
  let wallTick = 0;
  // goblin-scrapyard flavor: cells nearest SCRAP_HOOD's center get scrap walls
  const scrapOk = !!containers['sub/scrap_wall'];
  const nearestHood = (gx, gz) => {
    let best = 0, bd = Infinity;
    for (const h of neighborhoods) {
      const d = (h.cx - gx) * (h.cx - gx) + (h.cz - gz) * (h.cz - gz);
      if (d < bd) { bd = d; best = h.index; }
    }
    return best;
  };
  let scrapTick = 0;
  for (const c of floor) {
    const [gx, gz] = c.split(',').map(Number);
    const wx = gx * CELL + OX, wz = gz * CELL + OZ;
    const scrapHere = scrapOk && nearestHood(gx, gz) === SCRAP_HOOD;
    const edges = [
      [gx, gz - 1, wx, wz - CELL / 2, 0, wx - 2, wx + 2, wz - CELL / 2 - W, wz - CELL / 2 + W],
      [gx, gz + 1, wx, wz + CELL / 2, 0, wx - 2, wx + 2, wz + CELL / 2 - W, wz + CELL / 2 + W],
      [gx - 1, gz, wx - CELL / 2, wz, 90, wx - CELL / 2 - W, wx - CELL / 2 + W, wz - 2, wz + 2],
      [gx + 1, gz, wx + CELL / 2, wz, 90, wx + CELL / 2 - W, wx + CELL / 2 + W, wz - 2, wz + 2],
    ];
    for (const [nx, nz, px, pz, ry, ax0, ax1, az0, az1] of edges) {
      if (floor.has(key(nx, nz))) continue;
      const wp = scrapHere ? (++scrapTick % 4 === 0 && containers['sub/scrap_fence'] ? 'sub/scrap_fence' : 'sub/scrap_wall') : 'wall';
      place(wp, px, 0, pz, ry); // solid perimeter walls (real passages are the open corridor gaps)
      wallAABBs.push({ x0: ax0, x1: ax1, z0: az0, z1: az1 });
      if (++wallTick % 5 === 0) place('torch_mounted', px, 2.4, pz, ry); // batched decor, no light
    }
  }

  // --- Doors: auto-opening gates at room↔corridor thresholds -----------------
  const doors = [];
  const doorAt = new Set();
  for (const c of inRoom) {
    const [gx, gz] = c.split(',').map(Number);
    const wx = gx * CELL + OX, wz = gz * CELL + OZ;
    const de = [
      [0, -1, wx, wz - CELL / 2, 0,  wx - 2, wx + 2, wz - CELL / 2 - 0.6, wz - CELL / 2 + 0.6],
      [0,  1, wx, wz + CELL / 2, 0,  wx - 2, wx + 2, wz + CELL / 2 - 0.6, wz + CELL / 2 + 0.6],
      [-1, 0, wx - CELL / 2, wz, 90, wx - CELL / 2 - 0.6, wx - CELL / 2 + 0.6, wz - 2, wz + 2],
      [1,  0, wx + CELL / 2, wz, 90, wx + CELL / 2 - 0.6, wx + CELL / 2 + 0.6, wz - 2, wz + 2],
    ];
    for (const [dx, dz, px, pz, ry, ax0, ax1, az0, az1] of de) {
      const nk = key(gx + dx, gz + dz);
      if (!floor.has(nk) || inRoom.has(nk)) continue; // only room→corridor thresholds
      const eid = `${Math.round(px)},${Math.round(pz)}`;
      if (doorAt.has(eid)) continue; doorAt.add(eid);
      const mesh = place('wall_gated', px, 0, pz, ry, false); // unbatched — it animates
      if (mesh) doors.push({ mesh, bx: px, bz: pz, cx: px, cz: pz, y: 0, aabb: { x0: ax0, x1: ax1, z0: az0, z1: az1 } });
    }
  }

  // --- 3. POIs (room roles): Floor 1 is a maze of Earth-mimic rooms with scattered
  //     canon locations — Tutorial Guild near entry (Mordecai), Bopca-staffed safe
  //     rooms, restrooms, boss chambers (bosses can't leave them), the stairwell.
  const worldOf = (r) => ({ x: r.cx * CELL + OX, z: r.cz * CELL + OZ });
  const lastHood = neighborhoods[neighborhoods.length - 1];
  const exRoom = lastHood.rooms[0] || allRooms[allRooms.length - 1];
  const ex = { x: exRoom.cx * CELL + OX, z: exRoom.cz * CELL + OZ };
  const pois = [];
  const addPoi = (r, type, name, tier) => {
    if (!r) return; r.poi = { type, name }; r.type = type;
    const w = worldOf(r); pois.push({ type, name, tier: tier || null, x: w.x, z: w.z });
  };
  addPoi(allRooms[0], 'entrance', 'Dungeon Entrance');
  addPoi(allRooms[1], 'guild', 'Tutorial Guild — Mordecai');
  addPoi(exRoom, 'stairs', 'Stairwell Down');
  const used = new Set([allRooms[0], allRooms[1], exRoom]);
  const free = allRooms.filter((r) => !used.has(r));
  for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
  let fi = 0;
  [['Goblin Chieftain', 'neighborhood'], ['The Hoarder', 'neighborhood'], ['The Juicer', 'neighborhood'],
   ['Tuskling Dominatrix', 'neighborhood'], ['Ball of Swine', 'borough']].forEach(([n, t]) => addPoi(free[fi++], 'boss', n, t));
  for (let k = 0; k < 3 && fi < free.length; k++) addPoi(free[fi++], 'safe', 'Safe Room (Bopca-staffed)');
  for (let k = 0; k < 5 && fi < free.length; k++) addPoi(free[fi++], 'restroom', 'Restroom');

  // --- 3b. Floor tiles — per-biome DCC floors (HERMIONE-floor-pack.md contract).
  //     Placed after POI assignment because the biome pick needs room types:
  //     guild/safe -> floor_guild, scrapyard hood -> floor_scrap, else asphalt.
  //     Suburbia floors are flat 2-tri quads at KayKit walk height (y=0.05),
  //     NEVER rotated (the seamless texture carries the variation) and exempt
  //     from the 12% small-tile roll. Fallback chain: biome -> asphalt -> KayKit.
  const F_GUILD  = containers['sub/floor_guild']   ? 'sub/floor_guild'   : null;
  const F_SCRAP  = containers['sub/floor_scrap']   ? 'sub/floor_scrap'   : null;
  const F_ASPHALT = containers['sub/floor_asphalt'] ? 'sub/floor_asphalt' : null;
  const guildish = new Set();
  for (const r of allRooms) {
    if (r.type !== 'guild' && r.type !== 'safe') continue;
    for (let gx = r.x; gx < r.x + r.w; gx++) for (let gz = r.z; gz < r.z + r.h; gz++) guildish.add(key(gx, gz));
  }
  for (const c of floor) {
    const [gx, gz] = c.split(',').map(Number);
    const wx = gx * CELL + OX, wz = gz * CELL + OZ;
    const small = rand() < 0.12; // KayKit variation roll (suburbia floors ignore it)
    let fp = guildish.has(c) ? F_GUILD : (nearestHood(gx, gz) === SCRAP_HOOD ? F_SCRAP : null);
    if (!fp) fp = F_ASPHALT;
    if (fp) place(fp, wx, 0, wz); // walk surface AT y=0 — characters ground here
    else place(small ? 'floor_tile_small' : 'floor_tile_large', wx, 0, wz);
  }

  // --- 4. Dress each room by its type + one warm light per room + stairs ------
  place('stairs', ex.x, 0, ex.z, 0);
  allRooms.forEach((r) => {
    const light = new pc.Entity('room_light');
    light.addComponent('light', { type: 'point', color: new pc.Color(1.0, 0.62, 0.28), intensity: 1.7, range: 12, castShadows: false });
    light.setPosition(r.cx * CELL + OX, 2.8, r.cz * CELL + OZ);
    root.addChild(light);
    const type = r.type || 'combat';
    if (type === 'entrance' || type === 'stairs') return; // keep entry + descent clear
    const ccx = r.cx * CELL + OX, ccz = r.cz * CELL + OZ;
    if (type === 'safe') place('chest_gold', ccx, 0.05, ccz, rand() * 360); // safe-room loot landmark
    // special-placed suburbia pieces (not random scatter): oval rug flat at
    // guild center; healing fountain as the safe-room landmark; the goblin
    // trolley cage dressing the Chieftain's chamber.
    if (type === 'guild' && containers['sub/guild_rug']) place('sub/guild_rug', ccx, 0.02, ccz, 0);
    if (type === 'safe' && containers['sub/safe_fountain']) place('sub/safe_fountain', ccx, 0.02, ccz, 0);
    if (type === 'boss' && /Chieftain/i.test(r.poi?.name || '') && containers['sub/trolley_cage']) {
      place('sub/trolley_cage', (r.x + 1) * CELL + OX, 0.02, (r.z + 1) * CELL + OZ, rand() * 360);
    }
    const dress = dressFor(type);
    const count = (type === 'safe' || type === 'guild') ? 4 : type === 'boss' ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const name = dress[Math.floor(rand() * dress.length)];
      const gx = r.x + 1 + Math.floor(rand() * Math.max(1, r.w - 2));
      const gz = r.z + 1 + Math.floor(rand() * Math.max(1, r.h - 2));
      place(name, gx * CELL + OX, 0.02, gz * CELL + OZ, rand() * 360);
    }
  });

  // --- 4. Generate batches + lighting/fog ------------------------------------
  finish();

  // Warm-neutral ambient (torchlit dungeon): shadows read warm-dark, not navy, so
  // characters keep their albedo where the room point-lights don't reach.
  app.scene.ambientLight = new pc.Color(0.34, 0.29, 0.24);
  const fill = new pc.Entity('dungeonFill');
  fill.addComponent('light', { type: 'directional', color: new pc.Color(0.55, 0.58, 0.7), intensity: 0.55, castShadows: true, shadowBias: 0.25, normalOffsetBias: 0.12, shadowDistance: 80 });
  fill.setEulerAngles(55, 25, 0);
  root.addChild(fill);
  try { app.scene.fog.type = pc.FOG_LINEAR; app.scene.fog.color = new pc.Color(0.04, 0.04, 0.06); app.scene.fog.start = 25; app.scene.fog.end = 70; } catch (_) {}

  const spawn = { x: allRooms[0].cx * CELL + OX, z: allRooms[0].cz * CELL + OZ };
  // room list for entry-narration (grid bounds + type + canon name)
  const rooms = allRooms.map((r) => ({
    type: r.type || 'combat', name: r.poi ? r.poi.name : null,
    x: r.x, z: r.z, w: r.w, h: r.h, cx: r.cx, cz: r.cz,
  }));
  console.log(`FLOOR1: ${HOODS} neighborhoods, ${allRooms.length} rooms, ${floor.size} cells, ${wallAABBs.length} walls`);
  return { wallAABBs, floorCells: floor, spawn, exit: ex, key, half: (GW * CELL) / 2, neighborhoods, pois, doors, rooms, cell: CELL, ox: OX, oz: OZ };
}

/** Resolve a desired position against wall AABBs (per-axis), circle radius r. */
export function collideWalls(px, pz, nx, nz, walls, r = 0.7) {
  const hit = (x, z) => walls.some((w) => x > w.x0 - r && x < w.x1 + r && z > w.z0 - r && z < w.z1 + r);
  let ox = px, oz = pz;
  if (!hit(nx, oz)) ox = nx;
  if (!hit(ox, nz)) oz = nz;
  return { x: ox, z: oz };
}
