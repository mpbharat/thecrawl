import * as pc from '../lib/playcanvas.min.mjs';
import { loadSet, createPlacer, addFlame, worldAABB } from './floor-kit.js';

// ---------------------------------------------------------------------------
// SLICE MAP — the authored Act 1–4 stage (docs/specs/SLICE-MAP-SPEC.md).
// Topology per ACT2-SPEC §2: descent streets → T-junction → wide thoroughfare
// → scout arena → chase leg A → 3-way junction (straight death run / thin
// bait hall / std leg B) → final straight with guild-door recess → guild
// chamber. Returns the SAME floorData contract as buildFloor1 so the camera,
// HUD, collision, narration and the Donut companion work unchanged.
// Location-scout round: zero enemies; combat/dozer land on this stage in M1.
// ---------------------------------------------------------------------------

const CELL = 4;
const GW = 28, GH = 50;
const OX = -(GW * CELL) / 2, OZ = -(GH * CELL) / 2;
const SUB = 'assets/env/suburbia/';
const KIT = 'assets/env/kaykit/';

// --- Route rects (cells). Disjoint; adjacency = connectivity. -------------
const RECTS = [
  { x: 4,  z: 2,  w: 3, h: 3,  zone: 'entrance' },     // stair chamber (Act 1)
  { x: 7,  z: 2,  w: 6, h: 2,  zone: 'street' },       // descent street, east leg
  { x: 11, z: 4,  w: 2, h: 5,  zone: 'street' },       // descent street, north leg
  { x: 9,  z: 9,  w: 5, h: 3,  zone: 'tjunction' },    // the T
  { x: 6,  z: 10, w: 3, h: 2,  zone: 'stub_w' },       // dead street stub (garage door)
  { x: 14, z: 10, w: 3, h: 2,  zone: 'stub_e' },       // dead street stub (garage door)
  { x: 10, z: 12, w: 3, h: 10, zone: 'thoroughfare' }, // WIDE main tunnel, 10 cells
  { x: 9,  z: 22, w: 4, h: 4,  zone: 'arena' },        // scout fight arena (scrap mouth)
  { x: 10, z: 26, w: 3, h: 8,  zone: 'lega' },         // chase leg A, WIDE 8 cells
  { x: 10, z: 34, w: 3, h: 3,  zone: 'junction' },     // the 3-way
  { x: 10, z: 37, w: 3, h: 12, zone: 'straight' },     // straight = 12-cell death run
  { x: 4,  z: 35, w: 6, h: 1,  zone: 'thin' },         // THIN dark bait hall, 6 cells
  { x: 1,  z: 34, w: 3, h: 3,  zone: 'pocket' },       // ambush pocket 3x3
  { x: 13, z: 34, w: 7, h: 2,  zone: 'legb' },         // STD leg B, 7 cells east
  { x: 18, z: 36, w: 2, h: 6,  zone: 'legb' },         // leg B turns north
  { x: 17, z: 42, w: 3, h: 6,  zone: 'final' },        // final straight, recess at cell 5
  { x: 20, z: 46, w: 1, h: 1,  zone: 'recess' },       // guild-door recess (1 deep)
  { x: 21, z: 44, w: 6, h: 5,  zone: 'guild' },        // Mordecai's guild (Acts 3–4)
];
const SUBURB_ZONES = new Set(['entrance', 'street', 'tjunction', 'stub_w', 'stub_e', 'thoroughfare']);

// --- Authored dressing: [piece, gx, gz, ry, dx, dz, (y)] -------------------
// Offsets push props toward walls so the play path stays clear (FLOOR RULE).
const DRESS = [
  // descent streets: Earth chewed into the maze
  ['debris_bicycle', 8, 2, 70, 0, -1.2], ['debris_car', 9, 3, 20, 0, 1.1],
  ['debris_cart', 11, 2, -35, 0, -1.1], ['debris_vending', 11, 6, 90, -1.2, 0],
  ['debris_sofa', 12, 5, 100, 1.1, 0], ['debris_washer', 12, 7, -80, 1.2, 0],
  // T-junction + stubs (the street that was)
  ['debris_tvs', 13, 9, 15, 1.0, -1.0], ['debris_car', 7, 10, -15, 0, 0.6],
  // thoroughfare: sparse, transition tease (density pass 2 — RectoR: "a bit empty")
  ['debris_sofa', 10, 13, -70, -1.1, 0], ['debris_cart', 10, 15, 160, -1.0, 0],
  ['debris_tvs', 12, 16, 140, 1.1, 0], ['scrap_tires', 12, 19, 0, 1.1, 0],
  ['debris_tvs', 10, 20, -25, -1.1, 0], ['debris_washer', 12, 21, 75, 1.2, 0],
  // scout arena: goblin fort staging
  ['scrap_barricade', 9, 22, 90, -1.2, 0], ['scrap_barricade', 12, 22, -90, 1.2, 0],
  ['scrap_totem', 9, 24, 45, -1.0, 0], ['scrap_brazier', 10, 22, 0, 0, -1.0],
  ['scrap_brazier', 12, 25, 0, 1.0, 0], ['scrap_tires', 12, 24, 30, 1.1, 0],
  // leg A: steam pipes along the walls
  ['scrap_pipes', 12, 28, 90, 1.7, 0], ['scrap_pipes', 10, 31, 90, -1.7, 0],
  ['scrap_tires', 10, 27, -30, -1.1, 0], ['debris_car', 12, 32, -110, 1.0, 0],
  // mid-lane cart: Carl dodges it, the dozer doesn't — the first visible scar
  ['debris_cart', 11, 29, 40, 0.3, 0],
  // the straight death run: junk hugs the walls, the middle stays a clean lane
  ['debris_car', 10, 40, 15, -1.1, 0], ['scrap_tires', 12, 43, 60, 1.1, 0],
  ['debris_cart', 10, 45, -140, -1.1, 0], ['scrap_barricade', 11, 48, 0, 0, 1.2],
  // junction + pocket + leg B
  ['scrap_hoist', 10, 36, 0, -1.2, 0.8],
  ['scrap_barricade', 1, 35, 90, -1.0, 0], ['scrap_tires', 2, 34, 0, 0, -1.0],
  ['scrap_workbench', 2, 36, 180, 0, 1.0],
  ['scrap_pipes', 15, 34, 0, 0, -1.7], ['debris_washer', 14, 35, 40, 0, 1.2],
  ['scrap_pipes', 19, 38, 90, 1.7, 0], ['scrap_tires', 17, 35, 100, 0, 1.1],
  ['debris_bicycle', 18, 40, -50, -1.1, 0],
  // final straight: crash-wall-to-be
  ['scrap_workbench', 17, 43, 90, -1.2, 0],
  ['scrap_barricade', 17, 47, 0, 0, 1.2], ['scrap_barricade', 18, 47, 20, 0.5, 1.2],
  // guild chamber — Mordecai's room, Book 1 ch.3 canon layout: a fireplace
  // and bed dominate the north side; shelves dot the walls (shelf_b carries
  // the skyfowl-family portrait); the south half is the study — oval gray
  // carpet, an empty desk, a half-dozen scattered chairs. Hoarded Earth junk
  // fills the perimeter. Center + door approach (west, gz46) kept walkable.
  ['guild_chandelier', 23, 46, 0, 0, 0, 2.6],
  // north side: hearth + bed
  ['guild_fireplace', 23, 48, 180, 0, 1.3], ['guild_bed', 25, 48, 90, 0.4, 1.1],
  // shelves on the walls (shelf_b = the bird-family photo)
  ['guild_shelf_a', 21, 48, 180, -0.2, 1.3], ['guild_shelf_b', 26, 47, -90, 1.3, 0],
  ['guild_urn', 26, 47, 0, 1.0, -0.7], // the ashes urn — Donut's running-gag crime scene
  // south half: the study — oval carpet, empty desk, scattered chairs
  ['guild_rug', 23, 45, 0, 0, 0.2, 0.02],
  ['guild_desk', 25, 44, 180, 0.4, -1.2],
  ['guild_chair', 22, 45, 35, -0.2, 0.5], ['guild_chair', 24, 45, -50, 0.4, 0.3],
  ['guild_chair', 23, 44, 120, -0.4, -0.6], ['guild_chair', 24, 44, 205, 0.6, -0.7],
  ['guild_chair', 22, 46, 65, -1.0, 0.3], ['guild_chair', 23, 45, -25, 0.9, -0.4],
  // hoarded Earth junk hugging the perimeter
  ['guild_counter', 21, 44, 45, -0.8, -0.8], ['guild_coatrack', 21, 47, 0, -1.3, 0],
  ['guild_recliner', 25, 46, -120, 1.0, 0], ['debris_recliner', 25, 45, 140, 1.0, 0.3],
  ['guild_boardgames', 22, 44, 10, 0.4, -0.9], ['guild_vhs', 24, 47, 0, 0, 1.2],
  ['guild_photos', 26, 45, -90, 1.3, 0], ['guild_phone', 26, 44, -90, 1.2, -0.3],
];

// --- Lights: [gx, gz, y, r, g, b, intensity, range, mode] -------------------
//     mode: 0 steady · 1 dying-fluorescent stutter (leg B story beat) ·
//           2 flame (organic layered flicker — torches, braziers, hearth).
//     Warm pools run softer + wider than v1 so the toon bands read as
//     firelight falloff, not stage spotlights (RectoR feedback).
const LIGHTS = [
  [5, 3, 3.0, 0.55, 0.65, 1.00, 1.3, 12],        // entrance: cold blue
  [9, 2, 2.8, 1.00, 0.62, 0.28, 1.2, 12, 2],     // streets: torch flame
  [12, 6, 2.8, 1.00, 0.62, 0.28, 1.2, 12, 2],
  [11, 10, 2.8, 1.00, 0.62, 0.28, 1.35, 14, 2],  // T-junction
  [11, 14, 3.0, 0.80, 0.80, 0.85, 0.95, 13],     // thoroughfare: neutral
  [11, 18, 3.0, 0.80, 0.80, 0.85, 0.95, 13],
  [10, 22, 2.2, 1.00, 0.50, 0.15, 1.5, 12, 2],   // arena braziers: open fire
  [12, 25, 2.2, 1.00, 0.50, 0.15, 1.5, 12, 2],
  [11, 30, 3.0, 0.85, 0.82, 0.80, 0.9, 12],      // leg A
  [11, 35, 2.8, 0.90, 0.85, 0.80, 1.15, 13],     // junction
  [2, 35, 2.2, 0.50, 0.12, 0.10, 0.8, 9, 2],     // pocket: dim red embers
  [16, 34, 3.0, 0.70, 0.80, 0.90, 1.3, 10, 1],   // leg B: dying fluorescents
  [18, 39, 3.0, 0.70, 0.80, 0.90, 1.3, 10, 1],
  [18, 44, 3.0, 0.95, 0.80, 0.60, 1.05, 13, 2],  // final straight
  [23, 46, 2.6, 1.00, 0.72, 0.38, 2.1, 17, 2],   // guild hearth: the only true warmth
  [25, 44, 2.4, 1.00, 0.72, 0.38, 1.05, 10, 2],
  // red RECORDING glints tracking the chase (steady — they're camera LEDs)
  [12, 30, 2.6, 1.00, 0.10, 0.10, 0.5, 3], [10, 38, 2.6, 1.00, 0.10, 0.10, 0.5, 3],
  [19, 40, 2.6, 1.00, 0.10, 0.10, 0.5, 3], [18, 45, 2.6, 1.00, 0.10, 0.10, 0.5, 3],
];

// --- Act-beat zone cards (ORIGINAL in-voice stubs, no book text) -----------
const ZONE_CARDS = [
  { zone: 'street', title: 'ACT 1 — The Descent', body: 'Learn the streets. They used to be yours.',
    carl: "Stairs behind me. A whole neighborhood chewed up and spat out down here. Okay, Carl. One step at a time." },
  // wonder beat at the crushed-living-room cluster (ACT1-SPEC §1.7); FINAL VO.
  // Explicit rect — the cluster sits inside the street rect's cells.
  { zone: 'wonder1', rect: { x: 11, z: 5, w: 2, h: 3 }, expr: 'tired',
    carl: "That's somebody's living room. That was somebody's living room.", vo: 'vo_a1_carl_wonder1' },
  { zone: 'tjunction', carl: "This was somebody's street. There's still a garage door. What did they DO with the houses?" },
  { zone: 'arena', title: 'ACT 2 — First Blood', body: 'Combat staging area. The scouts will find you here.',
    carl: 'Scrap walls now. Something built a fort out of washing machines and bad intentions.' },
  { zone: 'junction', carl: "Three ways. The dark little shortcut practically has a welcome mat. Yeah. No. Nothing down here is free." },
  { zone: 'thin', title: 'Totally Safe', body: 'This corridor is absolutely safe. A sign nearby says so.' },
  { zone: 'legb', carl: 'Tighter in here. The pipes are sweating steam. Keep moving.' },
  { zone: 'final', carl: "Light under a door up ahead. That's either salvation or a very good trap." },
  { zone: 'guild', title: 'ACT 3 — Da Tutorial Guild', body: 'The real one. Mind the innkeeper.', vo: 'vo_a3_sys_safezone',
    carl: 'Centuries of hoarded junk and a chandelier. Whoever lives here raided every living room on Earth.' },
];

const PIECES = [
  // KayKit core (fallback skin + stairs placeholder until Harry's iron stairs)
  ['floor_tile_large', `${KIT}floor_tile_large.gltf`], ['floor_tile_small', `${KIT}floor_tile_small.gltf`],
  ['wall', `${KIT}wall.gltf`], ['wall_gated', `${KIT}wall_gated.gltf`],
  ['stairs', `${KIT}stairs.gltf`], ['torch_mounted', `${KIT}torch_mounted.gltf`],
  // suburbia pack (optional: missing pieces fall back, main stays green)
  ...['wall_straight', 'wall_doorway', 'wall_garage', 'arch', 'scrap_wall', 'scrap_fence',
    'scrap_pipes', 'floor_asphalt', 'floor_guild', 'floor_scrap',
    'debris_bicycle', 'debris_car', 'debris_cart', 'debris_vending', 'debris_sofa',
    'debris_washer', 'debris_tvs', 'debris_recliner', 'scrap_barricade', 'scrap_totem',
    'scrap_brazier', 'scrap_tires', 'scrap_hoist', 'scrap_workbench',
    'guild_chandelier', 'guild_fireplace', 'guild_counter', 'guild_recliner',
    'guild_boardgames', 'guild_vhs', 'guild_coatrack', 'guild_photos', 'guild_phone',
    // Book 1 ch.3 canon furniture (Hermione guild delivery 2026-07-24)
    'guild_bed', 'guild_shelf_a', 'guild_shelf_b', 'guild_desk', 'guild_chair',
    'guild_urn', 'guild_rug',
    // bespoke actors + Act-2 scar pairs (Hermione bespoke delivery)
    'hero_guild_door_frame', 'hero_guild_door_leaf', 'loot_box_base', 'loot_box_lid',
    'crushed_car', 'crushed_cart', 'crushed_sofa',
  ].map((n) => [`sub/${n}`, `${SUB}${n}.glb`, true]),
];

export async function buildSlice(app) {
  const root = app.root;
  const containers = await loadSet(app, PIECES);
  const missing = PIECES.filter(([n]) => n.startsWith('sub/') && !containers[n]).map(([n]) => n.slice(4));
  if (missing.length) console.log(`SLICE: suburbia pieces pending (${missing.length}): ${missing.join(' ')}`);
  // structural aliases (same overlay pattern as floor1.js)
  if (containers['sub/wall_straight']) containers.wall = containers['sub/wall_straight'];
  if (containers['sub/wall_doorway']) containers.wall_gated = containers['sub/wall_doorway'];
  const { place, finish } = createPlacer(app, containers, 'slice');

  // --- Cells + zone map ------------------------------------------------------
  const key = (gx, gz) => `${gx},${gz}`;
  const floor = new Set();
  const zoneAt = new Map();
  for (const r of RECTS) {
    for (let gx = r.x; gx < r.x + r.w; gx++) for (let gz = r.z; gz < r.z + r.h; gz++) {
      floor.add(key(gx, gz));
      if (!zoneAt.has(key(gx, gz))) zoneAt.set(key(gx, gz), r.zone);
    }
  }
  const wx = (gx) => gx * CELL + OX, wz = (gz) => gz * CELL + OZ;

  // --- Floors (per-biome, y=0.05 quads, never rotated; FLOOR RULE) -----------
  const F = {
    asphalt: containers['sub/floor_asphalt'] ? 'sub/floor_asphalt' : null,
    scrap:   containers['sub/floor_scrap']   ? 'sub/floor_scrap'   : null,
    guild:   containers['sub/floor_guild']   ? 'sub/floor_guild'   : null,
  };
  for (const c of floor) {
    const [gx, gz] = c.split(',').map(Number);
    const zone = zoneAt.get(c);
    let fp = zone === 'guild' ? F.guild : (SUBURB_ZONES.has(zone) ? F.asphalt : F.scrap);
    if (!fp) fp = F.asphalt;
    if (fp) place(fp, wx(gx), 0, wz(gz)); // walk surface AT y=0 — characters ground here
    else place('floor_tile_large', wx(gx), 0, wz(gz));
  }

  // --- Walls + collision (edge algorithm from floor1, piece by zone) ---------
  // garage-door walls close the two dead street stubs
  const garageEdges = new Set(['6,10,2', '6,11,2', '16,10,3', '16,11,3']); // gx,gz,edgeIndex (2=west,3=east)
  const wallAABBs = [];
  const W = 0.6;
  let wallTick = 0, scrapTick = 0;
  for (const c of floor) {
    const [gx, gz] = c.split(',').map(Number);
    const zone = zoneAt.get(c);
    const cx = wx(gx), cz = wz(gz);
    const edges = [
      [gx, gz - 1, cx, cz - CELL / 2, 0,  cx - 2, cx + 2, cz - CELL / 2 - W, cz - CELL / 2 + W, 0],
      [gx, gz + 1, cx, cz + CELL / 2, 0,  cx - 2, cx + 2, cz + CELL / 2 - W, cz + CELL / 2 + W, 1],
      [gx - 1, gz, cx - CELL / 2, cz, 90, cx - CELL / 2 - W, cx - CELL / 2 + W, cz - 2, cz + 2, 2],
      [gx + 1, gz, cx + CELL / 2, cz, 90, cx + CELL / 2 - W, cx + CELL / 2 + W, cz - 2, cz + 2, 3],
    ];
    for (const [nx, nz, px, pz, ry, ax0, ax1, az0, az1, ei] of edges) {
      if (floor.has(key(nx, nz))) continue;
      let wp = 'wall';
      if (garageEdges.has(`${gx},${gz},${ei}`) && containers['sub/wall_garage']) wp = 'sub/wall_garage';
      else if (!SUBURB_ZONES.has(zone) && zone !== 'guild' && zone !== 'recess' && containers['sub/scrap_wall']) {
        wp = (++scrapTick % 5 === 0 && containers['sub/scrap_fence']) ? 'sub/scrap_fence' : 'sub/scrap_wall';
      }
      place(wp, px, 0, pz, ry);
      wallAABBs.push({ x0: ax0, x1: ax1, z0: az0, z1: az1 });
      // torches only in the suburb half; the scrap side lights with braziers.
      // Hug the corridor face of the wall (suburbia walls are thinner than
      // KayKit) and put an actual burning flame at the bowl.
      if (SUBURB_ZONES.has(zone) && ++wallTick % 5 === 0) {
        const inx = Math.sign(cx - px), inz = Math.sign(cz - pz); // toward cell interior
        const tx = px + inx * 0.28, tz = pz + inz * 0.28;
        const torch = place('torch_mounted', tx, 1.9, tz, ry);
        if (torch) {
          // flame at the measured bowl (AABB top center) — the sconce's bowl
          // is offset from the entity origin and swings with each wall's ry
          const bb = worldAABB(torch);
          if (bb) addFlame(app, bb.center.x, bb.center.y + bb.halfExtents.y - 0.04, bb.center.z, 0.5);
          else addFlame(app, tx, 2.42, tz, 0.5);
        }
      }
    }
  }

  // --- The guild door: the REAL Act-3 door (Hermione bespoke) — frame is a
  //     wall-family drop-in at the recess boundary, leaf hinges on its left
  //     jamb (origin ON the hinge line; negative local yaw opens INWARD).
  //     Falls back to the wall_gated sink-door if the hero pieces are absent.
  const doors = [];
  {
    const px = wx(21) - CELL / 2, pz = wz(46); // boundary recess(20,46) | guild(21,46)
    if (containers['sub/hero_guild_door_frame'] && containers['sub/hero_guild_door_leaf']) {
      const frame = place('sub/hero_guild_door_frame', px, 0, pz, 90); // static, batched
      const leaf = containers['sub/hero_guild_door_leaf'].instantiateRenderEntity();
      frame.addChild(leaf); // parent rotation carries world placement
      leaf.setLocalPosition(-1.32, 0, 0); // hinge line per contract
      doors.push({ mesh: leaf, hinge: true, a: 0, bx: px, bz: pz, cx: px, cz: pz, y: 0,
                   aabb: { x0: px - 0.6, x1: px + 0.6, z0: pz - 2, z1: pz + 2 } });
    } else {
      const mesh = place('wall_gated', px, 0, pz, 90, false);
      if (mesh) doors.push({ mesh, bx: px, bz: pz, cx: px, cz: pz, y: 0, aabb: { x0: px - 0.6, x1: px + 0.6, z0: pz - 2, z1: pz + 2 } });
    }
  }

  // --- Loot box: staged CLOSED by the guild counter — the Act-3 ceremony prop.
  //     Lid is a live child on its back-hinge origin (rotate -X to flip open);
  //     director finds it by name. Tiers = material tints later, one box.
  if (containers['sub/loot_box_base'] && containers['sub/loot_box_lid']) {
    const box = place('sub/loot_box_base', wx(21) + 0.5, 0.01, wz(45) - 0.4, 25, false);
    if (box) {
      box.name = 'loot_box';
      const lid = containers['sub/loot_box_lid'].instantiateRenderEntity();
      box.addChild(lid);
      lid.setLocalPosition(0, 0.27, 0.45); // back hinge edge per contract
      lid.name = 'loot_box_lid';
    }
  }

  // --- Gateway at the thoroughfare mouth: ONE arch over the center lane,
  //     walls closing the side lanes — a clean funnel instead of the messy
  //     colonnade (RectoR feedback round 2). Posts get collision boxes.
  if (containers['sub/arch']) {
    const pz = wz(12) - CELL / 2;
    place('sub/arch', wx(11), 0, pz, 0);
    place('wall', wx(10), 0, pz, 0);
    place('wall', wx(12), 0, pz, 0);
    wallAABBs.push({ x0: wx(10) - 2, x1: wx(10) + 2, z0: pz - W, z1: pz + W });
    wallAABBs.push({ x0: wx(12) - 2, x1: wx(12) + 2, z0: pz - W, z1: pz + W });
    for (const px of [wx(11) - 2, wx(11) + 2]) {
      wallAABBs.push({ x0: px - 0.45, x1: px + 0.45, z0: pz - 0.45, z1: pz + 0.45 });
    }
  }

  // --- Stairs (KayKit placeholder until Harry's iron stairs) — north edge of
  //     the chamber so the spawn floor stays open and it reads as the way down.
  place('stairs', wx(5), 0, wz(4), 180);
  // Act-2 scar pairs: these intact props can be PLOWED by the dozer — their
  // crushed siblings share origin/footprint 1:1, so the swap is same-transform.
  const SWAPPABLE = { debris_car: 'crushed_car', debris_cart: 'crushed_cart', debris_sofa: 'crushed_sofa' };
  const swappables = [];
  for (const [name, gx, gz, ry, dx = 0, dz = 0, y = null] of DRESS) {
    const piece = containers[`sub/${name}`] ? `sub/${name}` : null;
    if (!piece) continue;
    const px = wx(gx) + dx, pz = wz(gz) + dz;
    const crushedName = SWAPPABLE[name];
    const swappable = crushedName && containers[`sub/${crushedName}`];
    // swappable props stay UNBATCHED so they can be destroyed at plow time
    const ent = place(piece, px, y !== null ? y : 0.01, pz, ry, !swappable);
    if (swappable && ent) swappables.push({ ent, crushed: `sub/${crushedName}`, x: px, z: pz, ry, plowed: false });
    // real fire where fire belongs
    if (name === 'scrap_brazier') addFlame(app, px, 1.05, pz, 0.9);
    if (name === 'guild_fireplace') addFlame(app, px, 0.65, pz - 0.5, 1.5);
  }
  // the dozer calls this: intact prop out, crushed sibling in, same transform
  const plow = (sw) => {
    if (sw.plowed) return;
    sw.plowed = true;
    try { sw.ent.destroy(); } catch (_) {}
    place(sw.crushed, sw.x, 0.01, sw.z, sw.ry, false);
  };
  addFlame(app, wx(2), 0.35, wz(35), 0.55); // ambush-pocket embers

  const animLights = [];
  for (const [gx, gz, y, r, g, b, intensity, range, mode] of LIGHTS) {
    const e = new pc.Entity('slice_light');
    e.addComponent('light', { type: 'point', color: new pc.Color(r, g, b), intensity, range, castShadows: false });
    e.setPosition(wx(gx), y, wz(gz));
    root.addChild(e);
    if (mode) animLights.push({ light: e.light, base: intensity, mode, seed: animLights.length * 2.13, walk: 0 });
  }
  if (animLights.length) {
    let t = 0;
    app.on('update', (dt) => {
      t += dt;
      for (const f of animLights) {
        if (f.mode === 1) {
          // dying fluorescent: harsh stutter — deliberate, leg B only
          f.light.intensity = Math.random() < 0.05
            ? f.base * 0.12
            : f.base * (0.82 + 0.22 * Math.sin(t * 7 + f.seed));
        } else {
          // flame: two slow sines + a bounded random walk — breathes, never strobes
          f.walk = Math.max(-0.08, Math.min(0.08, f.walk + (Math.random() - 0.5) * dt * 1.6));
          f.light.intensity = f.base * (0.93
            + 0.07 * Math.sin(t * 5.3 + f.seed)
            + 0.04 * Math.sin(t * 11.1 + f.seed * 1.7)
            + f.walk);
        }
      }
    });
  }

  finish();

  // --- Ambient / fill / fog (same baseline mood as floor1) -------------------
  app.scene.ambientLight = new pc.Color(0.34, 0.29, 0.24);
  const fill = new pc.Entity('sliceFill');
  // shadowBias raised + normalOffsetBias added: the flat floor quads stripe
  // with shadow acne at the fill light's glancing angle on the old 0.05 bias
  // (KayKit slabs masked it; Hermione's quads are innocent).
  fill.addComponent('light', { type: 'directional', color: new pc.Color(0.55, 0.58, 0.7), intensity: 0.55, castShadows: true, shadowBias: 0.25, normalOffsetBias: 0.12, shadowDistance: 80 });
  fill.setEulerAngles(55, 25, 0);
  root.addChild(fill);
  try { app.scene.fog.type = pc.FOG_LINEAR; app.scene.fog.color = new pc.Color(0.04, 0.04, 0.06); app.scene.fog.start = 25; app.scene.fog.end = 70; } catch (_) {}

  // --- floorData contract ------------------------------------------------------
  const rectWorld = (r) => ({ x0: wx(r.x) - CELL / 2, z0: wz(r.z) - CELL / 2, x1: wx(r.x + r.w - 1) + CELL / 2, z1: wz(r.z + r.h - 1) + CELL / 2 });
  const zones = ZONE_CARDS.map((zc) => {
    const rs = (zc.rect ? [zc.rect] : RECTS.filter((r) => r.zone === zc.zone)).map(rectWorld);
    return { x0: Math.min(...rs.map((r) => r.x0)), z0: Math.min(...rs.map((r) => r.z0)),
             x1: Math.max(...rs.map((r) => r.x1)), z1: Math.max(...rs.map((r) => r.z1)),
             title: zc.title || null, body: zc.body || null, carl: zc.carl || null,
             vo: zc.vo || null, expr: zc.expr || null, seen: false };
  });
  const rooms = RECTS.map((r) => ({
    type: r.zone === 'entrance' ? 'entrance' : 'combat', name: null,
    x: r.x, z: r.z, w: r.w, h: r.h, cx: r.x + (r.w >> 1), cz: r.z + (r.h >> 1),
  }));
  const spawn = { x: wx(5), z: wz(2) };
  const guildC = { x: wx(23), z: wz(46) };
  const pois = [
    { type: 'entrance', name: 'Dungeon Entrance', tier: null, x: wx(5), z: wz(3) },
    { type: 'guild', name: 'Da Tutorial Guild — Mordecai', tier: null, x: guildC.x, z: guildC.z },
  ];
  console.log(`SLICE: ${floor.size} cells, ${wallAABBs.length} walls, ${zones.length} act zones`);
  return {
    wallAABBs, floorCells: floor, spawn, exit: guildC, key,
    half: (GH * CELL) / 2, neighborhoods: [], pois, doors, rooms, zones,
    // ACT 2 scout fight: three goblins staged in the arena (hp per ACT2-SPEC)
    spawns: [
      { x: wx(10), z: wz(24), hp: 30 }, { x: wx(12), z: wz(23), hp: 30 },
      { x: wx(11), z: wz(25), hp: 30 },
    ],
    mordecai: { x: wx(22) + 1.6, z: wz(47) - 0.8, ry: -95 }, // by the hearth, facing the door
    swappables, plow, // Act-2 scars: dozer plows intact debris -> crushed siblings persist
    cell: CELL, ox: OX, oz: OZ,
  };
}
