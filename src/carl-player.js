import * as pc from '../lib/playcanvas.min.mjs';
import { buildFloor1, collideWalls } from './floor1.js';
import { buildSlice } from './floor1-slice.js';
import { makeIsoCamera } from './camera.js';
import { toonifyEntity } from './style.js';
import { startDebugHud } from './debug-hud.js';
import { initHud } from './hud.js';
import { initSystem } from './system.js';
import { initCombat } from './combat.js';
import { initEquipment } from './equipment.js';
import { initAudio } from './audio.js';
import { initFx, shake, hitStop, kick, setShakeScale } from './fx.js';
import { initDirector, isInputLocked, isPlaying } from './director.js';
import { initDialogue } from './dialogue.js';
import { initPanels } from './panels.js';
import { initAchievements } from './achievements.js';
import { introSequence } from './sequences/intro.js';
import { startAct1Audio } from './sequences/act1-audio.js';
import { createDonutCompanion } from './donut-companion.js';
import { createMordecai } from './mordecai-npc.js';
import { createDozer } from './dozer.js';
import { createDrone } from './drone.js';
import { runAct3Guild } from './sequences/act3-guild.js';
import { runAct4Donut } from './sequences/act4-donut.js';
import { initTouchControls, touchState, setControlsVisible } from './touch-controls.js';

// ---------------------------------------------------------------------------
// Carl animated scene — idle/run/punch/throw state machine, WASD movement,
// cel-shaded texture, isometric camera.
// ---------------------------------------------------------------------------

// Locomotion speeds matched to each clip's natural stride so the feet don't slide.
// carl_run.glb measured natural speed = 5.72 u/s at the in-game scale (×100). Driving
// slower than that makes the run cycle skate over the ground.
const RUN_SPEED  = 5.7;  // matched to carl_run.glb
const WALK_SPEED = 1.7;  // matched to carl_walk.glb (measured natural stride 1.73 u/s)
const BOUNDS     = 14;   // legacy clamp fallback (dungeon walls bound Carl now)
const TURN_RATE  = 18;   // facing rotation responsiveness (high = snappy turn, less moonwalk)
const JUMP_V     = 7;    // initial jump velocity (units/s up)
const GRAVITY    = 22;   // downward accel (units/s²) — code-driven jump arc

// Camera yaw = 45° — transform screen-space WASD into world-space direction
const _SIN45 = Math.sin(Math.PI / 4); // ≈ 0.7071
const _COS45 = Math.cos(Math.PI / 4); // ≈ 0.7071
const _pos   = new pc.Vec3();          // allocation-free scratch

/**
 * Apply carl_texture.png diffuseMap to every non-outline material on entity.
 * Called twice: once when texture is first ready, once after toonify so the
 * recompile preserves the map.
 */
function applyTexture(entity, tex) {
  const seen = new Set();
  entity.findComponents('render').forEach((r) => {
    r.meshInstances.forEach((mi) => {
      if (!mi.material) return;
      if (seen.has(mi.material)) return;
      if (mi.material.cull === pc.CULLFACE_FRONT) return; // skip outline hull mats
      seen.add(mi.material);
      mi.material.diffuseMap  = tex;
      mi.material.diffuse     = new pc.Color(1, 1, 1);
      mi.material.useLighting = true;
      mi.material.update();
    });
  });
  console.log('CARL: texture applied');
}

/**
 * Strip baked-in horizontal root motion from an AnimTrack in place.
 * These Mixamo clips were exported with "In Place" OFF, so the hips bone translates
 * forward within the clip. Since code drives Carl's position (the anchor), that baked
 * translation makes the mesh drift ahead of the anchor and snap back every loop — the
 * "jumping around". We pin the hips localPosition X/Z to the first keyframe across the
 * whole curve, leaving Y untouched so the vertical bob survives.
 */
function stripRootMotion(track, pinY = false) {
  const curves  = track._curves  || track.curves;
  const outputs = track._outputs || track.outputs;
  if (!curves || !outputs) return;
  for (const c of curves) {
    const paths = c._paths || c.paths || [];
    const pathStr = JSON.stringify(paths).toLowerCase();
    if (!pathStr.includes('hips') || !pathStr.includes('position')) continue;
    const oi = c._output != null ? c._output : c.output;
    const od = outputs[oi];
    if (!od) continue;
    const comps = od._components || od.components;
    const data  = od._data || od.data;
    if (!data || comps < 3) continue;
    // Pin horizontal (X/Z) always. For jumps, also pin Y — code drives the arc,
    // so keeping the clip's vertical rise would double the jump height.
    const x0 = data[0], y0 = data[1], z0 = data[2];
    for (let i = 0; i < data.length; i += comps) {
      data[i] = x0; data[i + 2] = z0; if (pinY) data[i + 1] = y0;
    }
  }
}

export function startCarlScene(canvas) {
  const app = new pc.Application(canvas, {
    mouse:    new pc.Mouse(canvas),
    keyboard: new pc.Keyboard(window),
  });
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  // phones: 3x device pixels melt batteries for no visible gain at game zoom
  try { app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2); } catch (_) {}
  window.addEventListener('resize', () => app.resizeCanvas());

  // Wild Rift-style touch controls (floating stick + ability arc); buttons
  // fire synthetic key events so every keyboard path below works untouched.
  const touch = initTouchControls();

  // -- Floor: authored Act 1-4 slice map by default (SLICE-MAP-SPEC);
  //    ?sandbox=1 keeps the procedural dungeon for combat/dev testing.
  let floorData = null;
  let act1Audio = null;   // set when the slice resolves; triggered after Act-0 + Enter
  let donut = null; // Donut companion — spawned once the floor resolves
  let mordecai = null; // guild NPC (talk with F when near)
  let chatBusy = false;
  let parleyDone = false; // first-goblin conversation beat (once per run)
  let dozer = null; // Act 2 set piece — armed after the scout fight
  let drone = null; // watching-show layer — orbits Carl, lens tracks him
  let doorBeatDone = false; // Mordecai yells through the door mid-chase
  let act3Ran = false;      // the guild scene fires once
  let lootBoxEnt = null;    // the guild hero box (F to open, post-ceremony)
  let boxBusy = false;
  const sandbox = new URLSearchParams(location.search).get('sandbox') === '1';
  (sandbox ? buildFloor1(app) : buildSlice(app)).then((fd) => {
    floorData = fd;
    anchor.setPosition(fd.spawn.x, 0, fd.spawn.z);
    hud.setPois(fd.pois, fd.half);
    hud.setFloorMap(fd);
    combat.setWalls(fd.wallAABBs);
    combat.setCarl(() => anchor.getPosition());
    // Spawn skeleton enemies in non-POI combat rooms
    let spawned = 0;
    for (const r of fd.neighborhoods.flatMap((h) => h.rooms)) {
      if (spawned >= 18 || r.poi) continue;
      if (Math.random() < 0.5) {
        const n = 1 + Math.floor(Math.random() * 2);
        for (let k = 0; k < n; k++) {
          combat.spawn(r.cx * fd.cell + fd.ox + (Math.random() - 0.5) * 4,
                       r.cz * fd.cell + fd.oz + (Math.random() - 0.5) * 4, 40);
          spawned++;
        }
      }
    }
    console.log('COMBAT: spawned', spawned, 'enemies');
    // Authored spawns (slice map): the ACT 2 scout fight
    if (fd.spawns) fd.spawns.forEach((s) => combat.spawn(s.x, s.z, s.hp));
    // The Goblin Chieftain holds his boss chamber (sandbox POI)
    const bossPoi = fd.pois.find((p) => p.type === 'boss' && /Chieftain/i.test(p.name || ''));
    if (bossPoi) combat.spawnBoss(bossPoi.x, bossPoi.z);
    // Mordecai mans the Tutorial Guild on both maps
    const guildPoi = fd.pois.find((p) => p.type === 'guild');
    if (guildPoi) mordecai = createMordecai(app, fd.mordecai || { x: guildPoi.x + 1.5, z: guildPoi.z - 1.5, ry: 160 });
    donut = createDonutCompanion(app, { anchor, getFloor: () => floorData, getCarl: () => carlEntity });
    // Act 1 audio flow (announcer -> movement -> barrage -> interface -> Carl).
    // Captured, NOT self-armed: the director triggers it after the fan-game
    // screen + Enter (see director ctx `startAct1`), so it never plays under
    // the Act-0 comic.
    if (!sandbox) act1Audio = startAct1Audio({ system, audio, anchor, dialogue, combat, achievements });
    // Mobs hold their aggro until the first-encounter parley beat has played
    if (!sandbox) combat.setAggroHeld(true);
    // THE MURDER DOZER (Act 2 set piece, slice only) — armed, waits for the
    // scout fight to clear; caught = the regular faint path, then it re-arms.
    if (!sandbox) dozer = createDozer(app, { anchor, audio, system, dialogue, getFloor: () => floorData, onCatch: () => faint() });
    // the show is always filming (WORLD-VISION #8)
    if (!sandbox) drone = createDrone(app, { anchor });
    lootBoxEnt = app.root.findByName('loot_box'); // F-interactable
  });

  // -- Carl anchor: camera follows this; movement drives this position
  const anchor = new pc.Entity('carlAnchor');
  anchor.setPosition(0, 0, 0);
  app.root.addChild(anchor);

  // -- Isometric camera (pitch -35°, yaw 45°, FOV 25°, lerp-follow)
  const camera = makeIsoCamera(app, anchor);
  app.root.addChild(camera);

  // -- FX: camera shake decay loop + particle pools (shake() is inert without this)
  initFx(app);

  // -- Debug HUD: live coords/velocity/dt + world gizmos. Toggle with backtick.
  startDebugHud(app, { target: anchor, camera, bounds: BOUNDS, getState: () => animState });

  // -- Audio: looping dungeon ambience + combat/UI SFX (unlocks on first input).
  const audio = initAudio();
  window.__audio = audio; // let hud.js / system.js fire UI + notification sounds
  audio.loadBarks('assets/audio/barks/carl/manifest.json'); // Ian combat barks (RON-act0-vo)

  // -- Game HUD (Dota-style): minimap, portrait, bars, W/E/R/T skills, items, gold.
  const hud = initHud();

  // -- The System: sardonic AI announcer (blue notification cards + Floor-1 intro)
  const system = initSystem();

  // -- Equipment: attach looted gear to a crawler's skeleton bones (crawler-only)
  const equipment = initEquipment(app);

  // -- Cinematic stack: dialogue (portraits), panels (motion comics), and the
  //    director that scripts them together with camera + actors + audio.
  const dialogue = initDialogue();
  const panels = initPanels(audio);
  const achievements = initAchievements(system, audio);
  const director = initDirector(app, { camera, anchor, hud, system, audio, dialogue, panels, achievements,
    startAct1: () => act1Audio?.begin() });

  // Episode-1 cold open is the DEFAULT entry (RectoR 2026-07-24: motion comic →
  // gameplay is the game's beginning). Skippable (ESC); ?sandbox=1 boots dev
  // straight to the dungeon.
  // AUTOPLAY POLICY: the AudioContext is suspended until a user gesture, and
  // audio.voice() no-ops while suspended — so an auto-started comic would race
  // silently and then pop audio in mid-sequence (the desync RectoR hit). Gate
  // the start behind a one-tap "begin" so the gesture unlocks audio FIRST; the
  // comic then plays with its VO, then the title, then Act-1 sounds, in order.
  const _q = new URLSearchParams(location.search);
  if (_q.get('sandbox') !== '1' && _q.get('intro') !== '0') {
    // Raise the ambient-narration gate NOW (first update frame would otherwise
    // fire the spawn-room callout at ~0.4s, under the begin gate/comic).
    window.__act1 = { started: false, flowDone: false };
    showBeginGate(async () => {
      // The gesture unlocks audio — but NEVER let the unlock gate the show:
      // on iOS, resume() from the wrong gesture class can hang forever, and
      // an unresolved await here was the straight-into-the-world bug (the
      // comic never started, the built world sat underneath). Race a 1.5s
      // timeout; if audio is still locked the comic runs and the standing
      // unlock listeners (audio.js) catch the next tap.
      try {
        if (audio?.ctx && audio.ctx.state !== 'running') {
          await Promise.race([audio.ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
        }
      } catch (_) {}
      director.play(introSequence);
    });
  } else {
    // Sandbox / no-intro boot: the Act-0 director path is skipped, so fire the
    // Floor-1 announcements directly (they no longer auto-run in system.js).
    system.floorIntro();
  }

  function showBeginGate(onBegin) {
    const g = document.createElement('div');
    g.id = 'dcc-begin';
    g.innerHTML = '<div class="bt">DUNGEON CRAWLER CARL</div>' +
      '<div class="bp">▸ CLICK TO BEGIN THE BROADCAST</div>';
    g.style.cssText = 'position:fixed;inset:0;z-index:990;background:#000;display:flex;' +
      'flex-direction:column;align-items:center;justify-content:center;gap:20px;cursor:pointer;' +
      'font-family:Impact,\'Arial Black\',sans-serif;transition:opacity .5s';
    const st = document.createElement('style');
    st.textContent = '#dcc-begin .bt{color:#e8352a;font-size:3rem;letter-spacing:16px;' +
      'text-shadow:0 0 30px rgba(232,53,42,0.5)} #dcc-begin .bp{color:#8a97a5;font-size:0.8rem;' +
      "letter-spacing:5px;font-family:'Trebuchet MS',sans-serif;animation:dccBlink 1.4s ease-in-out infinite}" +
      '@keyframes dccBlink{50%{opacity:0.3}}';
    document.head.appendChild(st); document.body.appendChild(g);
    let started = false;
    const begin = () => {
      if (started) return; started = true;
      // MOBILE ONLY: ride the trusted gesture into fullscreen + landscape
      // lock. Lock succeeds on Android in fullscreen; rejects silently on
      // iOS/desktop (expected — iOS gets the CSS rotate overlay instead).
      // Fire-and-forget: a rejection must never break the start flow.
      if (window.matchMedia('(pointer: coarse)').matches) {
        try {
          const el = document.documentElement;
          const fs = el.requestFullscreen ? el.requestFullscreen()
            : (el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null);
          Promise.resolve(fs)
            .then(() => (screen.orientation && screen.orientation.lock) ? screen.orientation.lock('landscape') : null)
            .catch(() => {});
        } catch (_) {}
      }
      g.style.opacity = '0';
      setTimeout(() => { g.remove(); st.remove(); }, 500);
      onBegin();
    };
    // 'click' (not pointerdown): it fires after touchend, which is the
    // gesture class iOS reliably counts as user activation for fullscreen +
    // WebAudio — and it can't bleed into listeners the comic adds later.
    g.addEventListener('click', begin);
    window.addEventListener('keydown', function k() { window.removeEventListener('keydown', k); begin(); });
  }

  // -- Combat: enemies Carl can damage + kill; enemies fight back; Carl can faint.
  let kills = 0;
  let fainting = false;
  // red hit-flash + fade-to-black overlays
  const flashEl = document.createElement('div');
  flashEl.style.cssText = 'position:fixed;inset:0;background:#c00;opacity:0;pointer-events:none;z-index:960;transition:opacity .09s';
  document.body.appendChild(flashEl);
  const fadeEl = document.createElement('div');
  fadeEl.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:970;transition:opacity .5s';
  document.body.appendChild(fadeEl);
  // white kill-flash (boss-stop) — distinct from the red damage flash
  const killFlashEl = document.createElement('div');
  killFlashEl.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:960;transition:opacity .12s';
  document.body.appendChild(killFlashEl);
  const screenFlash = () => { flashEl.style.opacity = '0.32'; setTimeout(() => { flashEl.style.opacity = '0'; }, 90); };

  function faint() {
    if (fainting) return;
    fainting = true;
    // show the collapse: stunned wobble loop while the screen fades
    if (carlReady && mixamoClips.stunned && mixamoClips.stunned.assigned) {
      try { carlEntity.anim.baseLayer.transition('stunned', 0.15); animState = 'stunned'; } catch (_) {}
    }
    audio.bark('death', { force: true });
    audio.play('slam_boom', { vol: 0.4, rate: 0.55 }); // faint.m4a says '10.' (numbered sample) — low boom stand-in
    system.warning('You fainted', 'Donut drags you to the nearest safe room…');
    fadeEl.style.opacity = '1';
    setTimeout(() => {
      // Souls-clean: keep levels + loot, wake at the nearest safe room.
      let dest = floorData ? floorData.spawn : { x: 0, z: 0 };
      if (floorData) {
        const cp = anchor.getPosition();
        const safes = floorData.pois.filter((q) => q.type === 'safe');
        if (safes.length) { safes.sort((a, b) => Math.hypot(a.x - cp.x, a.z - cp.z) - Math.hypot(b.x - cp.x, b.z - cp.z)); dest = safes[0]; }
      }
      anchor.setPosition(dest.x, 0, dest.z);
      // canon: Donut drags him there — she arrives WITH him, never left behind
      // (fixes her vanishing when the respawn teleport out-ranged the follower)
      if (donut && donut.root) { donut.root.setPosition(dest.x + 0.8, 0, dest.z - 0.8); donut.release(); }
      hud.setHealth(hud.state.hpMax);
      carlY = 0; jumping = false; jumpVelY = 0;
      setTimeout(() => {
        fadeEl.style.opacity = '0'; fainting = false;
        try { carlEntity.anim.baseLayer.transition('idle', 0.3); animState = 'idle'; } catch (_) {}
        dialogue.chip('carl', 'Okay. Round two.', { expr: 'tired', vo: 'vo_carl_wake', audio });
      }, 450);
    }, 950);
  }

  const combat = initCombat(app, camera, {
    onKill: (en) => {
      kills++;
      // BOSS-STOP (Sakurai, "Stop for Big Moments"): boss kills earn a longer
      // freeze + flash than ordinary hit-stop — the big moment must land.
      if (en.boss) {
        hitStop(app, 280, 0.03);
        shake(0.24, 0.32);
        killFlashEl.style.opacity = '0.55';
        setTimeout(() => { killFlashEl.style.opacity = '0'; }, 130);
      }
      audio.play('enemy_death', { vol: 0.8 });
      audio.play('coin', { vol: 0.5 });
      system.notify({ type: 'system', title: '+40 XP', body: 'Skeleton down.' });
      achievements.unlock('first_kill');
      achievements.unlock('bare_hands');
      if (en?.finished) achievements.unlock('podophile'); // stomped a downed enemy
      if (kills % 5 === 0) { system.achievement('Killing Spree', `${kills} down and counting.`); audio.bark('battlecry'); }
    },
    onHitCarl: (dmg) => {
      if (fainting) return;
      hitStop(app, 60, 0.1); // taking damage registers too (Sakurai)
      audio.bark('hurt');
      // hurt.m4a is a voice-numbered library sample (whisper: 'one.') — the
      // 'one one' RectoR kept hearing. Pitched-down melee impact stands in
      // until Harry ships a real body-hit SFX under the id.
      audio.play('hit_melee', { vol: 0.55, rate: 0.78 });
      const hp = Math.max(0, hud.state.hp - dmg);
      hud.setHealth(hp);
      screenFlash();
      if (hp <= 0) faint();
    },
  });
  // Notifications defer to the inbox while a fight is live (system.js)
  system.setCombatCheck(() => combat.inCombat());

  // -- Room-entry narration (Carl's inner voice + the System announcer) --------
  // Hades model (RectoR, 2026-07-23): Carl REACTS, the System describes.
  // Short takes, text mirrors the recorded vo_carl_room_* files exactly.
  const ROOM_LINES = {
    guild:    { carl: 'Somebody actually set up shop down here.', expr: 'smirk', vo: 'vo_carl_room_guild', sys: 'Tutorial Guild discovered.' },
    safe:     { carl: 'Finally. A breather.', expr: 'tired', vo: 'vo_carl_room_safe', sys: "Safe Room reached — enemies can't follow you in." },
    restroom: { carl: 'No cameras in here. Small mercies.', expr: 'wink', vo: 'vo_carl_room_restroom', sys: 'Restroom — a moment out of sight.' },
    boss:     { carl: 'Yeah. Something big lives here.', expr: 'serious', vo: 'vo_carl_room_boss', sys: 'Boss chamber — a neighborhood boss lurks within.' },
    entrance: { carl: 'Nowhere to go but down.', expr: 'neutral', vo: 'vo_carl_room_entrance', sys: null },
    stairs:   { carl: "There's the way down.", expr: 'neutral', vo: 'vo_carl_room_stairs', sys: 'Stairwell down located.' },
  };
  let curRoom = -1;
  const roomSeen = new Set();

  // Safe-room options panel (compact, top-center; buttons are the only clickable bit)
  const safePanel = document.createElement('div');
  safePanel.style.cssText = 'position:fixed;left:50%;top:96px;transform:translateX(-50%);z-index:955;display:none;background:linear-gradient(180deg,rgba(12,18,14,.96),rgba(7,11,8,.98));border:1px solid #3a5a3a;border-radius:8px;padding:12px 16px;color:#dfe8f2;font-family:Trebuchet MS,sans-serif;min-width:240px;box-shadow:0 8px 26px rgba(0,0,0,.7);pointer-events:none';
  safePanel.innerHTML = '<div style="font-size:13px;font-weight:bold;color:#8fffa8;letter-spacing:2px">SAFE ROOM</div><div style="font-size:11px;color:#9fb;margin:2px 0 10px">A Bopca protector minds the counter. Enemies stay out.</div><div id="safe-opts"></div>';
  document.body.appendChild(safePanel);
  const optsEl = safePanel.querySelector('#safe-opts');
  [['\u{1F6CF}️  Rest & Heal', () => { hud.setHealth(hud.state.hpMax); hud.setMana(hud.state.manaMax); system.message('Rested. HP and mana restored.'); }],
   ['\u{1F372}  Order from the barman', () => dialogue.chip('carl', 'Smells better than it looks.', { expr: 'smirk', vo: 'vo_carl_barman', audio })]]
    .forEach(([label, fn]) => {
      const bt = document.createElement('button');
      bt.textContent = label;
      bt.style.cssText = 'display:block;width:100%;text-align:left;margin:4px 0;padding:7px 10px;background:rgba(255,255,255,.05);border:1px solid #2c3a2c;border-radius:5px;color:#dfe8f2;cursor:pointer;font:inherit;pointer-events:auto';
      bt.onmouseenter = () => { bt.style.borderColor = '#8fffa8'; };
      bt.onmouseleave = () => { bt.style.borderColor = '#2c3a2c'; };
      bt.onclick = fn;
      optsEl.appendChild(bt);
    });
  const setSafe = (on) => { safePanel.style.display = on ? 'block' : 'none'; };

  // "F — Talk" interact hint (shown near a conversable NPC)
  const talkHint = document.createElement('div');
  talkHint.style.cssText = 'position:fixed;left:50%;bottom:170px;transform:translateX(-50%);z-index:940;display:none;color:#e8dcc8;font:13px Trebuchet MS,sans-serif;letter-spacing:1px;background:rgba(10,7,5,0.85);border:1px solid #3a2f28;border-radius:5px;padding:6px 14px;pointer-events:none;text-shadow:0 1px 2px #000';
  talkHint.innerHTML = '<b style="color:#e8b74a">F</b> — Talk to Mordecai';
  document.body.appendChild(talkHint);

  // Post-scene F-talk: junk-aside flavor pool (ACT3-SPEC hotspot lines).
  // The old demo lines graduated into the Act 3 scene itself; this is the
  // "poke around his hoard" loop — one aside per press, chip presentation.
  const MOR_ASIDES = [
    ['Three hundred years of your movies down here. The tapes survived your whole civilization. Think about that.', 'weary'],
    ["Pretty, right? Your species made a color that means 'stop' and then mostly ignored it.", 'sly'],
    ["That chair's older than your country. Don't put your feet on it.", 'stern'],
  ];
  // F on the guild loot box: sealed before the ceremony, an empty-box gag after
  async function openLootBox() {
    if (boxBusy) return;
    boxBusy = true;
    try {
      const lid = app.root.findByName('loot_box_lid');
      if (!act3Ran) {
        system.notify({ type: 'system', title: 'Sealed', body: 'Property of the ceremony. It picks its own moment.', ttl: 3800 });
        return;
      }
      if (lid) { for (let a = 0; a <= 100; a += 10) { lid.setLocalEulerAngles(-a, 0, 0); await new Promise((r) => setTimeout(r, 16)); } }
      audio.play('ui_open', { vol: 0.6 });
      system.notify({ type: 'loot', title: 'Empty', body: 'He looted everything. Everything.', ttl: 3600 });
      await new Promise((r) => setTimeout(r, 1600));
      if (lid) {
        for (let a = 100; a >= 0; a -= 12) { lid.setLocalEulerAngles(-a, 0, 0); await new Promise((r) => setTimeout(r, 14)); }
        lid.setLocalEulerAngles(0, 0, 0);
      }
    } finally { boxBusy = false; }
  }

  let asideIdx = Math.floor(Math.random() * MOR_ASIDES.length);
  function mordecaiChat() {
    if (chatBusy) return;
    asideIdx = (asideIdx + 1) % MOR_ASIDES.length;
    const [line, expr] = MOR_ASIDES[asideIdx];
    if (window.__mordecai) window.__mordecai.gesture(expr === 'sly' ? 'cocky' : 'talk');
    dialogue.chip('mordecai', line, { expr });
  }

  // Melee strike: hit a point `reach` ahead of Carl's facing, ~180ms into the
  // swing (matches the anim contact frame). ALL impact juice fires at hit time,
  // and only if something connected: hit-stop freeze, camera shake, crunch SFX,
  // knockback (heavier for heavy strikes). A whiff plays nothing but the swing.
  function meleeStrike(reach, radius, dmg, { heavy = false } = {}) {
    const yaw = currentYaw * Math.PI / 180;
    const p = anchor.getPosition();
    const hx = p.x + Math.sin(yaw) * reach, hz = p.z + Math.cos(yaw) * reach;
    setTimeout(() => {
      const r = combat.damageAt(hx, hz, radius, dmg, { kb: heavy ? 9 : 5, heavy });
      if (r.hits > 0) {
        audio.play('hit_melee', { vol: heavy ? 0.95 : 0.7 });
        shake(heavy ? 0.16 : 0.09, heavy ? 0.22 : 0.14);
        kick(Math.sin(yaw), Math.cos(yaw), heavy ? 0.16 : 0.09); // camera recoils opposite the swing
        hitStop(app, heavy ? 90 : 55);
      }
    }, 180);
  }

  // -- Protective Shell VFX: translucent blue bubble around Carl, shown for 3s on cast.
  const shell = new pc.Entity('protectiveShell');
  shell.addComponent('render', { type: 'sphere' });
  const shellMat = new pc.StandardMaterial();
  shellMat.blendType = pc.BLEND_NORMAL;
  shellMat.opacity   = 0.22;
  shellMat.diffuse   = new pc.Color(0.30, 0.60, 1.00);
  shellMat.emissive  = new pc.Color(0.15, 0.40, 0.90);
  shellMat.update();
  shell.render.material = shellMat;
  shell.setLocalScale(2.6, 2.6, 2.6);
  shell.setLocalPosition(0, 1.0, 0);
  shell.enabled = false;
  anchor.addChild(shell);
  let shellReady = true; // Protective Shell famously has a long cooldown

  // ---------------------------------------------------------------------------
  // Mutable scene state
  // ---------------------------------------------------------------------------
  let rawX = 0;        // screen-space input X (-1..1)
  let rawZ = 0;        // screen-space input Z (-1..1)
  let currentYaw  = 0; // current facing angle (degrees, world Y)
  let animState   = 'idle'; // 'idle' | 'walk' | 'run' | 'punch' | 'throw'
  let actionLock  = false;  // true while one-shot anim (punch/throw/stomp) is playing
  let walkSpeed   = WALK_SPEED; // may drop to RUN_SPEED if carl_walk.glb is absent (see onAllLoaded)
  let jumping     = false;  // true mid-jump (allows air movement; separate from actionLock)
  let jabToggle   = false;  // A alternates jab / kick
  let carlY       = 0;      // vertical offset driven by the jump arc
  let jumpVelY    = 0;      // current vertical velocity

  // Set async once GLB/texture load
  let carlEntity  = null;
  let texResource = null;

  // Per-setup flags
  let scaled       = false;
  let footPlanted  = false;
  let styleApplied = false;
  let carlReady    = false;

  // ---------------------------------------------------------------------------
  // Animation resources — collected as each GLB loads
  // ---------------------------------------------------------------------------
  const loadedAnims = {}; // { idle, walk, run, punch, throw, throw2, stomp, attack1..4 }
  let   loadPending = 13; // countdown to onAllLoaded

  function onAnimLoaded(name, resource) {
    loadedAnims[name] = resource;
    loadPending--;
    if (loadPending === 0) onAllLoaded();
  }

  function onAllLoaded() {
    // carlEntity may not be instantiated yet if idle GLB loads last
    if (!carlEntity) {
      setTimeout(onAllLoaded, 50);
      return;
    }

    // Drive the skinned mesh from 4 external clips via component-level assignAnimation —
    // the documented, robust path. It auto-creates one state per clip, links them, and
    // boots the first (idle) playing because activate:true. States are entered only after
    // their clip exists, so each state's duration is computed correctly.
    //
    // We deliberately do NOT hand-build an AnimStateGraph with a START state and call
    // loadStateGraph(): that enters the default state synchronously, before any clip is
    // assigned, caching the state duration as 0. A zero duration freezes the controller's
    // time-stepping — the clip never advances (frozen bind pose) and one-shot punch/throw
    // never report completion. assignAnimation avoids that ordering trap entirely.
    //
    // assignAnimation(nodePath, animTrack, layerName?, speed=1, loop=true):
    //   idle + run loop; punch + throw are one-shots (loop=false) so activeStateProgress
    //   reaches 1 and the update loop can hand control back to idle/run.
    // Walk clip is optional: if carl_walk.glb is absent, walk gear reuses the run clip
    // at RUN_SPEED so nothing slides — running is fixed regardless. Drop in carl_walk.glb
    // and walk becomes a distinct gear with no code change.
    if (!loadedAnims.walk) {
      loadedAnims.walk = loadedAnims.run;
      walkSpeed = RUN_SPEED;
      console.warn('CARL: no carl_walk.glb — walk gear falls back to run clip at RUN_SPEED');
    }

    // Remove baked-in forward root motion so the mesh stays on the code-driven anchor.
    for (const k of Object.keys(loadedAnims)) {
      if (loadedAnims[k]) stripRootMotion(loadedAnims[k], k.startsWith('jump'));
    }

    carlEntity.addComponent('anim', { activate: true });
    const anim = carlEntity.anim;
    if (loadedAnims.idle)   anim.assignAnimation('idle',   loadedAnims.idle);
    if (loadedAnims.walk)   anim.assignAnimation('walk',   loadedAnims.walk);
    if (loadedAnims.run)    anim.assignAnimation('run',    loadedAnims.run);
    if (loadedAnims.punch)  anim.assignAnimation('punch',  loadedAnims.punch,  undefined, 1, false);
    if (loadedAnims.throw)  anim.assignAnimation('throw',  loadedAnims.throw,  undefined, 1, false);
    if (loadedAnims.throw2) anim.assignAnimation('throw2', loadedAnims.throw2, undefined, 1, false);
    if (loadedAnims.stomp)  anim.assignAnimation('stomp',  loadedAnims.stomp,  undefined, 1, false);
    if (loadedAnims.jumpShort) anim.assignAnimation('jumpShort', loadedAnims.jumpShort, undefined, 1, false);
    if (loadedAnims.jumpLong)  anim.assignAnimation('jumpLong',  loadedAnims.jumpLong,  undefined, 1, false);
    // Auto-attack mixture (Pugilism / Unarmed Combat): 4 melee clips, A picks one at random
    for (let i = 1; i <= 4; i++) {
      if (loadedAnims['attack' + i]) {
        anim.assignAnimation('attack' + i, loadedAnims['attack' + i], undefined, 1, false);
      }
    }

    animState = 'idle';
    carlReady = true;
    tryAssignMixamo(); // bonus clips may have loaded before the core set
    console.log('CARL: anim state machine ready');
  }

  // -- Base Carl rigged mesh (Mixamo auto-rig of the boxers-only base). This is the
  //    skinned mesh the game drives; gear (bandanna/cape/vest/gauntlet/knee-pads)
  //    attaches to its bones via the equipment system. Animations come from the clip
  //    GLBs below — base Carl shares the standard mixamorig skeleton, so the existing
  //    13 clips retarget onto him by bone name (his extra finger joints just rest).
  app.assets.loadFromUrl('assets/carl_base_rigged.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] base rigged load failed:', err); return; }
    carlEntity = asset.resource.instantiateRenderEntity();
    anchor.addChild(carlEntity);
    console.log('CARL: base rigged mesh instantiated');
  });

  // -- Resting idle: relaxed "Breathing/Idle" stance from the Action Adventure Pack
  //    (FBX2glTF). Replaces the old Fighting Idle as Carl's default idle. The Fighting
  //    Idle GLB stays on disk for a future "combat stance when enemies are near".
  app.assets.loadFromUrl('assets/carl_idle_relaxed.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] idle load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_idle_relaxed anims=${anims.length}`);
    onAnimLoaded('idle', anims[0]?.resource ?? null);
  });

  // -- Load animation-only GLBs (mesh not used — just grab animations[0].resource)
  app.assets.loadFromUrl('assets/carl_run.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] run load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_run anims=${anims.length}`);
    onAnimLoaded('run', anims[0]?.resource ?? null);
  });

  // -- Load carl_walk.glb if present. Optional: on 404 we still resolve (null) so the
  //    load countdown completes; onAllLoaded falls back to the run clip for the walk gear.
  app.assets.loadFromUrl('assets/carl_walk.glb', 'container', (err, asset) => {
    if (err) { console.warn('[carl] no carl_walk.glb yet (walk falls back to run)'); onAnimLoaded('walk', null); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_walk anims=${anims.length}`);
    onAnimLoaded('walk', anims[0]?.resource ?? null);
  });

  app.assets.loadFromUrl('assets/carl_punch.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] punch load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_punch anims=${anims.length}`);
    onAnimLoaded('punch', anims[0]?.resource ?? null);
  });

  app.assets.loadFromUrl('assets/carl_throw.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] throw load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_throw anims=${anims.length}`);
    onAnimLoaded('throw', anims[0]?.resource ?? null);
  });

  app.assets.loadFromUrl('assets/carl_throw2.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] throw2 load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_throw2 anims=${anims.length}`);
    onAnimLoaded('throw2', anims[0]?.resource ?? null);
  });

  app.assets.loadFromUrl('assets/carl_stomp.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] stomp load failed:', err); return; }
    const anims = asset.resource.animations || [];
    console.log(`CARL: carl_stomp anims=${anims.length}`);
    onAnimLoaded('stomp', anims[0]?.resource ?? null);
  });

  app.assets.loadFromUrl('assets/carl_jump_short.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] jump_short failed:', err); onAnimLoaded('jumpShort', null); return; }
    onAnimLoaded('jumpShort', (asset.resource.animations || [])[0]?.resource ?? null);
  });
  app.assets.loadFromUrl('assets/carl_jump_long.glb', 'container', (err, asset) => {
    if (err) { console.error('[carl] jump_long failed:', err); onAnimLoaded('jumpLong', null); return; }
    onAnimLoaded('jumpLong', (asset.resource.animations || [])[0]?.resource ?? null);
  });

  // -- Auto-attack mixture clips (Fist Fight / Boxing / Hook Punch / Punching Bag)
  for (let i = 1; i <= 4; i++) {
    app.assets.loadFromUrl(`assets/carl_attack${i}.glb`, 'container', (err, asset) => {
      if (err) { console.error(`[carl] attack${i} load failed:`, err); onAnimLoaded('attack' + i, null); return; }
      const anims = asset.resource.animations || [];
      console.log(`CARL: carl_attack${i} anims=${anims.length}`);
      onAnimLoaded('attack' + i, anims[0]?.resource ?? null);
    });
  }

  // -- Bonus clips from the carl_mixamo pack (RON-mob-roster: current Carl
  //    stays LOCKED; these tracks retarget by mixamorig bone name exactly like
  //    the original 13). jab/kick = the snappy A-attacks; stunned = the faint.
  const mixamoClips = {};
  function tryAssignMixamo() {
    if (!carlReady || !carlEntity || !carlEntity.anim) return;
    for (const [state, c] of Object.entries(mixamoClips)) {
      if (c.assigned) continue;
      carlEntity.anim.assignAnimation(state, c.track, undefined, c.speed, c.loop);
      c.assigned = true;
    }
  }
  app.assets.loadFromUrl('assets/models/carl_mixamo_rigged.glb', 'container', (err, asset) => {
    if (err) { console.warn('[carl] mixamo pack missing — A falls back to the attack mixture'); return; }
    const by = {};
    (asset.resource.animations || []).forEach((a) => { by[a.resource.name] = a.resource; });
    const add = (state, clip, speed, loop) => {
      if (!by[clip]) { console.warn(`[carl] mixamo clip ${clip} not found`); return; }
      stripRootMotion(by[clip]);
      mixamoClips[state] = { track: by[clip], speed, loop, assigned: false };
    };
    add('jab',     'hook_punch_1', 2.4, false); // short sharp hook — the basic A
    add('kick',    'kicking',      2.2, false); // alternates with the jab
    add('stunned', 'stunned',      1.0, true);  // the faint loop
    console.log('CARL: mixamo bonus clips loaded (jab/kick/stunned)');
    tryAssignMixamo();
  });

  // -- Load and apply base Carl's albedo (extracted from the Tripo mesh; the Mixamo
  //    rig preserved UVs so it maps cleanly onto the rigged mesh).
  const texAsset = new pc.Asset('carltex', 'texture', { url: 'assets/carl_base_texture.jpg' });
  app.assets.add(texAsset);
  app.assets.load(texAsset);
  texAsset.ready(() => {
    texResource = texAsset.resource;
    console.log('CARL: texture loaded');
    if (carlEntity) applyTexture(carlEntity, texResource);
  });


  // --- First goblin encounter: a parley beat before the fight -----------------
  // The dungeon's mobs are showmen too — the scouts get one exchange in the
  // Hades dialogue box before they swing (RectoR 2026-07-29). Aggro is held
  // (combat.setAggroHeld) until this resolves; damage still wakes them early.
  async function runGoblinParley() {
    chatBusy = true;
    try {
      await dialogue.say('goblin', 'Fresh meat on the floor, lads! And it brought SNACKS!',
        { vo: 'vo_a2_gob_taunt1', audio });
      await dialogue.say('carl', "Nobody's eating the cat.",
        { expr: 'serious', vo: 'vo_a2_carl_nocat', audio });
      await dialogue.say('goblin', 'Stick him! Stick him quick, before the big lads want a share!',
        { vo: 'vo_a2_gob_taunt3', audio });
    } finally {
      dialogue.hide();
      chatBusy = false;
      combat.setAggroHeld(false);
      // the scouts commit — everyone in earshot joins the opening rush
      const cp = anchor.getPosition();
      for (const en of combat.enemies) {
        if (en.alive && !en.boss && Math.hypot(en.x - cp.x, en.z - cp.z) < 14) en.aggroed = true;
      }
      audio.bark('battlecry');
    }
  }

  // While the Act-0 comic or the Act-1 audio conductor is on stage, ambient
  // narration (room callouts, zone chips) must NOT speak — each voice() call
  // cuts the current line, which shredded the opening into parallel chaos
  // (RectoR 2026-07-29). Deferred, not dropped: seen-flags stay unset while
  // gated, so the same trigger fires normally once the stage is free.
  const stageBusy = () => isPlaying() || dialogue.isOpen() ||
    (typeof window !== 'undefined' && window.__act1 && !window.__act1.flowDone);

  // ---------------------------------------------------------------------------
  // Per-frame update
  // ---------------------------------------------------------------------------
  app.on('update', (dt) => {
    if (donut) donut.update(dt); // companion heels Carl independently of his state
    if (dozer) dozer.update(Math.min(dt, 0.05)); // the freight train keeps rolling
    if (drone) drone.update(Math.min(dt, 0.05)); // the camera never stops rolling either
    // touch arc only during actual play — never over the gate or the comic.
    // NOT gated on stageBusy(): the Act-1 conductor talks over free movement
    // (the spec's joke — input unlocks mid-barrage), controls must be there.
    if (touch) setControlsVisible(!isPlaying() && !document.getElementById('dcc-begin'));
    combat.update(dt); // enemies update independently of Carl
    if (!carlEntity) return;
    if (fainting) return; // frozen during the faint → respawn sequence

    // Clamp delta-time for gameplay. If the tab stalls (loses focus, GC hitch) the
    // browser resumes with one huge dt; `pos += dir * SPEED * dt` would then teleport
    // Carl across the room ("jumping around"). Capping at 50ms keeps a hitch to a small
    // step instead of a leap. Standard fixed-ceiling game-loop guard.
    const mdt = Math.min(dt, 0.05);

    // Step 1 — Scale on first frame.
    // Mixamo GLBs are in centimeters (~0.018 units tall). Scale to 1.8 units.
    if (!scaled) {
      const mis = [];
      carlEntity.findComponents('render').forEach((r) =>
        r.meshInstances.forEach((m) => mis.push(m)));
      if (mis.length > 0) {
        const b = mis[0].aabb.clone();
        for (let i = 1; i < mis.length; i++) b.add(mis[i].aabb);
        const h = b.halfExtents.y * 2;
        if (h > 0.0001) {
          carlEntity.setLocalScale(1.8 / h, 1.8 / h, 1.8 / h);
          scaled = true;
          console.log(`CARL: scaled from h=${h.toFixed(4)} → 1.8`);
          // Apply texture now if already loaded (tex may arrive before or after GLB)
          if (texResource) applyTexture(carlEntity, texResource);
        }
      }
      return; // wait one frame for AABB to settle before applying style
    }

    // Step 1b — Plant feet on the floor (once, the frame after scaling so the AABB
    // reflects the new scale). Different meshes carry different origins; the FBX2glTF
    // base Carl sits a touch low. Measure his post-scale world footline and lift the
    // visual mesh so the bottom rests at the anchor's ground height (Y rotation only,
    // so world Y == local Y). Constant offset — jumps still move the anchor.
    if (!footPlanted) {
      const mis = [];
      carlEntity.findComponents('render').forEach((r) =>
        r.meshInstances.forEach((m) => mis.push(m)));
      if (mis.length > 0) {
        const b = mis[0].aabb.clone();
        for (let i = 1; i < mis.length; i++) b.add(mis[i].aabb);
        const worldMinY = b.center.y - b.halfExtents.y;
        const gap = anchor.getPosition().y - worldMinY;
        const cur = carlEntity.getLocalPosition();
        carlEntity.setLocalPosition(cur.x, cur.y + gap, cur.z);
        footPlanted = true;
        console.log(`CARL: feet planted (lifted ${gap.toFixed(3)}u)`);
      }
    }

    // Step 2 — Toon shader + outline (once, after scaling)
    if (!styleApplied) {
      toonifyEntity(carlEntity);
      // NOTE: no inverted-hull outline here. addOutline() clones mesh instances
      // without a skinInstance, so on an animated character the hull renders in
      // the static bind pose and detaches as a black blob. Toon banding alone keeps
      // the cel look; a proper skinned outline would need vertex-normal inflation.
      // Re-apply texture after toonify: material.update() recompiles the shader, so
      // the diffuseMap must be set again to survive the recompile.
      if (texResource) applyTexture(carlEntity, texResource);
      styleApplied = true;
      console.log('CARL: cel-shaded (toon bands)');
    }

    // -- Keyboard input. Movement is ARROW KEYS only — WASD is freed for abilities
    //    (Dota-style hotkeys W/E/R/T handled below).
    // While the director holds the stage (cutscene / set-piece), player input is
    // ignored entirely — the sequence drives Carl.
    const kb = isInputLocked() ? null : app.keyboard;
    rawX = 0; rawZ = 0;
    if (kb) {
      if (kb.isPressed(pc.KEY_UP))    rawZ -= 1;
      if (kb.isPressed(pc.KEY_DOWN))  rawZ += 1;
      if (kb.isPressed(pc.KEY_LEFT))  rawX -= 1;
      if (kb.isPressed(pc.KEY_RIGHT)) rawX += 1;
      // touch stick overrides arrows when held (analog, screen-space)
      if (touch && touchState.moveActive) { rawX = touchState.moveX; rawZ = touchState.moveZ; }
    }

    // Rotate screen-space WASD by camera yaw=45° into world-space direction
    const worldX =  rawX * _COS45 + rawZ * _SIN45;
    const worldZ = -rawX * _SIN45 + rawZ * _COS45;
    const len    = Math.sqrt(worldX * worldX + worldZ * worldZ);
    const moving = len > 0.01;

    // -- Gear: hold Shift to run, otherwise walk. Speed is matched to the active clip's
    //    natural stride so the feet track the ground (no ice-skating).
    const running   = !!(kb && kb.isPressed(pc.KEY_SHIFT)) || !!(touch && touchState.running);
    const moveSpeed = running ? RUN_SPEED : walkSpeed;
    const locoState = running ? 'run' : 'walk';

    // -- Move anchor
    const p = anchor.getPosition();
    _pos.set(p.x, p.y, p.z);

    // -- Doors: auto-open (sink into the floor) when Carl is near; toggle collision.
    if (floorData && floorData.doors) {
      for (const d of floorData.doors) {
        const near = Math.hypot(d.cx - p.x, d.cz - p.z) < 3.8;
        if (d.hinge) {
          // hero door: leaf swings on its jamb (negative yaw opens INWARD per
          // the asset contract). d.y stays as the blocking proxy so every
          // closed-door filter (Carl, Donut, minimap) works unchanged.
          const ta = near ? -104 : 0;
          d.a += (ta - d.a) * Math.min(1, 7 * mdt);
          d.mesh.setLocalEulerAngles(0, d.a, 0);
          d.y = d.a < -50 ? -4 : 0;
        } else {
          const ty = near ? -4 : 0;
          d.y += (ty - d.y) * Math.min(1, 9 * mdt);
          d.mesh.setPosition(d.bx, d.y, d.bz);
        }
      }
    }

    if (moving && !actionLock) {
      const nx = worldX / len;
      const nz = worldZ / len;
      // Rotate Carl to face the move direction first.
      const targetYaw = Math.atan2(nx, nz) * (180 / Math.PI);
      let diff = targetYaw - currentYaw;
      while (diff >  180) diff -= 360;
      while (diff < -180) diff += 360;
      currentYaw += diff * (1 - Math.exp(-TURN_RATE * mdt));
      anchor.setEulerAngles(0, currentYaw, 0);
      // Only advance in proportion to how much he already faces the move direction.
      // align = 1 when facing it, 0 once >=90° off — kills the "step backward"
      // moonwalk when reversing from a standstill (he pivots, then accelerates in).
      const align = Math.max(0, Math.cos(diff * Math.PI / 180));
      const step  = moveSpeed * align * mdt;
      const dx = _pos.x + nx * step, dz = _pos.z + nz * step;
      if (floorData) {
        // resolve against dungeon walls (per-axis slide)
        // closed doors (not yet sunk) still block; add their AABBs to the wall set
        const closed = floorData.doors ? floorData.doors.filter((d) => d.y > -2).map((d) => d.aabb) : [];
        const walls = closed.length ? floorData.wallAABBs.concat(closed) : floorData.wallAABBs;
        const r = collideWalls(_pos.x, _pos.z, dx, dz, walls, 0.7);
        _pos.x = r.x; _pos.z = r.z;
      } else {
        _pos.x = dx; _pos.z = dz;
      }
    }

    // -- Vertical jump physics: code drives the gravity arc (anim is just the pose).
    let landed = false;
    if (jumping) {
      carlY += jumpVelY * mdt;
      jumpVelY -= GRAVITY * mdt;
      if (carlY <= 0) { carlY = 0; jumping = false; landed = true; }
    }
    _pos.y = carlY;

    anchor.setPosition(_pos);
    hud.setMinimap(_pos.x, _pos.z, floorData ? floorData.half : BOUNDS);
    if (floorData) hud.revealAt(_pos.x, _pos.z, floorData.half); // fog reveal as Carl explores

    // Room-entry narration + safe-room panel
    if (floorData && floorData.rooms) {
      const rgx = Math.round((_pos.x - floorData.ox) / floorData.cell);
      const rgz = Math.round((_pos.z - floorData.oz) / floorData.cell);
      const idx = floorData.rooms.findIndex((rm) => rgx >= rm.x && rgx < rm.x + rm.w && rgz >= rm.z && rgz < rm.z + rm.h);
      if (idx !== curRoom) {
        const rm = idx >= 0 ? floorData.rooms[idx] : null;
        if (stageBusy()) {
          // Cutscene / Act-1 conductor on stage: hold the narration (curRoom
          // stays stale on purpose so this fires again once the stage frees)
          // but keep the safe-room state correct.
          setSafe(!!(rm && rm.type === 'safe'));
        } else {
          curRoom = idx;
          if (rm && !roomSeen.has(idx)) {
            roomSeen.add(idx);
            const line = ROOM_LINES[rm.type];
            if (line) {
              dialogue.chip('carl', line.carl, { expr: line.expr, vo: line.vo || null, audio });
              if (line.sys) setTimeout(() => system.notify({ type: 'system', title: line.sys }), 700);
            }
            // boss rooms keep their ominous sting; ordinary discovery is SILENT
            // (RectoR 2026-07-24: no chimes on area entry)
            if (rm.type === 'boss') audio.play('stinger_boss', { vol: 0.7, throttle: 500 });
          }
          setSafe(!!(rm && rm.type === 'safe'));
        }
      }
    }


    // First-encounter parley trigger: nearest living scout within earshot,
    // stage free, no other conversation running (once per run).
    if (!sandbox && !parleyDone && !chatBusy && floorData && !isPlaying() && !dialogue.isOpen()) {
      for (const en of combat.enemies) {
        if (!en.alive || en.boss) continue;
        if (Math.hypot(en.x - _pos.x, en.z - _pos.z) < 8) {
          parleyDone = true;
          // a fight in your face outranks the broadcast: cut the Act-1
          // conductor mid-line if it's still going (RectoR 2026-07-29)
          if (act1Audio && window.__act1 && !window.__act1.flowDone) act1Audio.interrupt();
          runGoblinParley();
          break;
        }
      }
    }

    // Dozer reveal: the scout fight is over, Carl is catching his breath in
    // the arena — then the sound: engine, metal on stone, getting louder.
    if (dozer && dozer.isArmed() && dozer.isReady() && parleyDone && !chatBusy &&
        !stageBusy() && combat.liveCount() === 0 && _pos.z > -16) {
      dozer.trigger();
    }

    // Door beat: Carl reaches the RECESS mid-chase — Mordecai through the
    // chain (recess only: yelling "get IN" at someone already inside is farce)
    if (!doorBeatDone && dozer && dozer.getState() === 'chase' && _pos.x > 22 && _pos.x < 27 && _pos.z > 80 && _pos.z < 90) {
      doorBeatDone = true;
      dialogue.chip('mordecai', "Get your creature and get IN, kid! If they find out I let a crawler sneak in, it's MY hide!", { expr: 'alarm', vo: 'vo_a3_mor_door', audio });
    }

    // ACT 3: the dozer is a wall ornament and Carl is inside the guild.
    if (!act3Ran && dozer && dozer.getState() === 'wedged' && !chatBusy && !stageBusy() &&
        _pos.x > 26 && _pos.x < 50 && _pos.z > 74 && _pos.z < 94) {
      act3Ran = true;
      chatBusy = true; // no F-flavor over the scene
      runAct3Guild({ app, system, audio, dialogue, achievements, mordecai, donut, anchor })
        .catch((e) => console.warn('[act3] scene error:', e))
        .finally(() => {
          chatBusy = false;
          // ACT 4 follows after the putter beat (she's cooking)
          const putter = (typeof window !== 'undefined' && window.__act4fast) ? 1500 : 9000;
          setTimeout(() => {
            chatBusy = true;
            runAct4Donut({ app, system, audio, dialogue, achievements, mordecai, donut, anchor })
              .catch((e) => console.warn('[act4] scene error:', e))
              .finally(() => { chatBusy = false; });
          }, putter);
        });
    }

    // Act-beat zone cards (slice map): once per zone, Carl's read then the card.
    // Deferred while the stage is busy (zn.seen stays false → fires right
    // after the conductor finishes if Carl is still inside the zone).
    if (floorData && floorData.zones && !stageBusy()) {
      for (const zn of floorData.zones) {
        if (zn.seen || _pos.x < zn.x0 || _pos.x > zn.x1 || _pos.z < zn.z0 || _pos.z > zn.z1) continue;
        zn.seen = true;
        // ALL Carl lines are portrait chips now — the floating italic
        // subtitle is retired (RectoR 2026-08-03: "no need for these")
        if (zn.carl) dialogue.chip('carl', zn.carl, { expr: zn.expr || 'neutral', vo: zn.vo || null, audio });
        else if (zn.vo) audio.voice(zn.vo);
        if (zn.title) setTimeout(() => system.notify({ type: 'system', title: zn.title, body: zn.body || undefined }), zn.carl ? 800 : 0);
      }
    }

    // -- Animation state machine
    if (!carlReady) return;
    const layer = carlEntity.anim.baseLayer;
    if (!layer) return;

    // Land → return to idle/loco
    if (landed) {
      const next = moving ? locoState : 'idle';
      try { layer.transition(next, 0.12); } catch (_) {}
      animState = next;
    }

    // Detect one-shot animation completion (punch / throw)
    if (actionLock) {
      const progress = layer.activeStateProgress;
      if (progress >= 0.99) {
        actionLock = false;
        const next = moving ? locoState : 'idle';
        try { layer.transition(next, 0.15); } catch (_) { /* ignore stale transition */ }
        animState = next;
      }
    }

    // Locomotion switching: idle ↔ walk ↔ run (only when not in a one-shot action).
    // Covers walk→run / run→walk when Shift is pressed or released mid-move.
    if (!actionLock && !jumping) {
      if (moving && animState !== locoState) {
        try { layer.transition(locoState, 0.15); } catch (_) {}
        animState = locoState;
      } else if (!moving && animState !== 'idle') {
        try { layer.transition('idle', 0.2); } catch (_) {}
        animState = 'idle';
      }
    }

    // Ability hotkeys (Dota-style; names canon-verified in the KB):
    //   A = melee attack (Pugilism/Unarmed Combat mixture — will auto-fire vs enemies later)
    //   W = Talon Strike, E = Smush, R = hob-lobber, T = Protective Shell
    // (throw2 'toss & dive' clip stays loaded for later; H = inventory, handled in hud.js)
    if (kb) {
      // Space = jump. Long jump if moving, short (standing) jump otherwise.
      if (kb.wasPressed(pc.KEY_SPACE) && !jumping && !actionLock && !dialogue.isOpen()) {
        jumping  = true;
        jumpVelY = JUMP_V;
        const j  = moving ? 'jumpLong' : 'jumpShort';
        try { layer.transition(j, 0.08); } catch (_) {}
        animState = j;
        console.log('CARL: jump ' + j);
      }
      if (kb.wasPressed(pc.KEY_A) && !actionLock) {
        // Finisher first: a downed enemy in reach gets the stomp (canon: Carl's
        // bare feet are the murder weapon of Floor 1).
        const p0 = anchor.getPosition();
        const dn = combat.finishableAt(p0.x, p0.z, 2.3);
        if (dn) {
          try { layer.transition('stomp', 0.08); } catch (_) {}
          animState  = 'stomp';
          actionLock = true;
          setTimeout(() => {
            if (combat.finish(dn)) {
              audio.play('enemy_death', { vol: 0.95 });
              shake(0.2, 0.26);
              hitStop(app, 110);
            }
          }, 240);
          console.log('CARL: FINISHER');
        } else {
          // snappy jab/kick alternation (mixamo pack); old mixture as fallback
          let pick;
          if (mixamoClips.jab && mixamoClips.jab.assigned) {
            jabToggle = !jabToggle;
            pick = (jabToggle && mixamoClips.kick && mixamoClips.kick.assigned) ? 'kick' : 'jab';
          } else {
            pick = 'attack' + (1 + Math.floor(Math.random() * 4));
          }
          try { layer.transition(pick, 0.06); } catch (_) {}
          animState  = pick;
          actionLock = true;
          audio.bark('effort');
          meleeStrike(2.0, 2.0, 16);       // basic melee
          console.log('CARL: melee ' + pick);
        }
      }
      if (kb.wasPressed(pc.KEY_W) && !actionLock) {
        try { layer.transition('punch', 0.1); } catch (_) {}
        animState  = 'punch';
        actionLock = true;
        hud.flashSkill('W');
        audio.bark('effort');
        meleeStrike(2.2, 2.2, 34, { heavy: true });  // Powerful Strike (heavy — can floor enemies)
        audio.play('skill_blade', { vol: 0.85 });
        console.log('CARL: Talon Strike');
      }
      if (kb.wasPressed(pc.KEY_E) && !actionLock) {
        try { layer.transition('stomp', 0.1); } catch (_) {}
        animState  = 'stomp';
        actionLock = true;
        hud.flashSkill('E');
        meleeStrike(1.6, 2.8, 26, { heavy: true });  // Smush stomp (short reach, wide AoE, floors)
        audio.play('skill_stomp', { vol: 0.9 });
        console.log('CARL: Smush');
      }
      if (kb.wasPressed(pc.KEY_R) && !actionLock) {
        if (hud.useAmmo()) { // Jug O'Boom stock gate
          try { layer.transition('throw', 0.1); } catch (_) {}
          animState  = 'throw';
          actionLock = true;
          hud.flashSkill('R');
          // touch drag-aim: rotate the screen-space aim by the camera's 45°
          // into world space and face the throw before it leaves the hand
          if (touch && touchState.aimR) {
            const ax = touchState.aimR.x * _COS45 + touchState.aimR.z * _SIN45;
            const az = -touchState.aimR.x * _SIN45 + touchState.aimR.z * _COS45;
            currentYaw = Math.atan2(ax, az) * (180 / Math.PI);
            anchor.setEulerAngles(0, currentYaw, 0);
            touchState.aimR = null;
          }
          // throw the jug ~9 units ahead of Carl's facing; it arcs, lands, booms (AoE)
          const yaw = currentYaw * Math.PI / 180;
          const p = anchor.getPosition();
          const tx = p.x + Math.sin(yaw) * 9, tz = p.z + Math.cos(yaw) * 9;
          setTimeout(() => combat.throwBomb(p.x + Math.sin(yaw) * 1, p.z + Math.cos(yaw) * 1, tx, tz, 45, 4.5), 260);
          console.log('CARL: Jug O’Boom thrown, stock=' + hud.state.ammo);
        } else {
          console.log('CARL: out of jugs');
          system.warning('Out of Jugs', 'No moonshine left. Improvise.');
        }
      }
      // F — THE interact key (RectoR 2026-08-03): talk, open, use. Nearest
      // interactable wins; the hint says what F will do right now.
      let fHint = null, fAction = null, fDist = 99;
      if (!chatBusy && !dialogue.isOpen()) {
        if (mordecai && mordecai.isReady() &&
            (sandbox || (typeof window !== 'undefined' && window.__act3 && window.__act3.done))) {
          const mp = mordecai.entity.getPosition();
          const d = Math.hypot(mp.x - _pos.x, mp.z - _pos.z);
          if (d < 3.4 && d < fDist) { fDist = d; fHint = '<b style="color:#e8b74a">F</b> — Talk to Mordecai'; fAction = mordecaiChat; }
        }
        if (lootBoxEnt) {
          const bp = lootBoxEnt.getPosition();
          const d = Math.hypot(bp.x - _pos.x, bp.z - _pos.z);
          if (d < 2.4 && d < fDist) { fDist = d; fHint = '<b style="color:#e8b74a">F</b> — Open loot box'; fAction = openLootBox; }
        }
      }
      if (fHint) { talkHint.innerHTML = fHint; talkHint.style.display = 'block'; }
      else talkHint.style.display = 'none';
      if (fAction && kb.wasPressed(pc.KEY_F)) fAction();

      // Protective Shell: a buff, not an attack — no actionLock, Carl keeps moving.
      if (kb.wasPressed(pc.KEY_T) && shellReady) {
        if (hud.useMana(50)) {
          shellReady = false;
          shell.enabled = true;
          hud.flashSkill('T');
          hud.setCooldown('T', 10);
          setTimeout(() => { shell.enabled = false; }, 3000);
          setTimeout(() => { shellReady = true; }, 10000);
          console.log('CARL: Protective Shell up, mana=' + hud.state.mana);
        } else {
          console.log('CARL: not enough mana for Protective Shell');
        }
      }
    }
  });

  app.start();

  // Expose for headless capture harness
  if (typeof window !== 'undefined') {
    // triggerAction: test API for headless capture (bypasses keyboard event timing)
    function triggerAction(action) {
      if (!carlReady || actionLock) return false;
      if (!carlEntity || !carlEntity.anim) return false;
      const layer = carlEntity.anim.baseLayer;
      if (!layer) return false;
      try {
        layer.transition(action, 0.05);
        animState  = action;
        actionLock = true;
        console.log('CARL: ' + action + ' triggered (api)');
        return true;
      } catch (e) {
        console.error('CARL: triggerAction failed:', e.message);
        return false;
      }
    }

    window.__carl = {
      app,
      anchor,
      getEntity:    () => carlEntity,
      getAnimState: () => animState,
      getReady:     () => carlReady,
      triggerPunch: () => triggerAction('punch'),
      triggerThrow: () => triggerAction('throw'),
      triggerThrow2: () => triggerAction('throw2'),
      triggerStomp: () => triggerAction('stomp'),
      hud,
      system,
      combat,
      equipment,
      director,
      dialogue,
      panels,
      achievements,
      playIntro: () => director.play(introSequence),
      // Equip an item onto Carl by bone socket. opts: {url,bone,slot,offset,euler,scale}
      equipItem:   (opts) => carlEntity && equipment.equip(carlEntity, opts),
      unequip:     (slot) => equipment.unequip(slot),
      getFloor: () => floorData,
      setShakeScale, // accessibility: 0 disables all shake/kick, 1 default
    };
  }

  return { app, anchor };
}
