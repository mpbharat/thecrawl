// ---------------------------------------------------------------------------
// Touch controls — the Wild Rift scheme, adapted (RectoR 2026-08-03):
//   LEFT half  = FLOATING movement stick: the base appears wherever the thumb
//                lands, drag steers, magnitude > 0.85 = run. Lift = stop.
//   RIGHT side = ability thumb-arc: big A (attack) in the corner, W/E/T on
//                the arc as tap-cast, R (jug) as a mini-stick — TAP throws
//                forward, DRAG aims (release to throw). JUMP above A, F
//                (interact/advance) inside the arc.
// Buttons fire synthetic KeyboardEvents (keyCode set), so every existing
// keyboard path — combat, dialogue advance, interact — works untouched.
// Only movement (analog) and R's aim vector flow through touchState.
// Active on touch devices, or force with ?touch=1 for desktop testing.
// ---------------------------------------------------------------------------

let _tcRoot = null;
let _tcShown = true;
/** Scenes own the screen: hide the arc during the gate/comic, show in play. */
export function setControlsVisible(v) {
  if (!_tcRoot || _tcShown === !!v) return;
  _tcShown = !!v;
  _tcRoot.style.display = v ? 'block' : 'none';
}

export const touchState = {
  active: false,      // module enabled (touch device)
  moveActive: false,  // stick currently held
  moveX: 0, moveZ: 0, // screen-space direction, same convention as arrows
  running: false,     // stick pushed past the run ring
  aimR: null,         // {x, z} screen-space aim for the jug throw, one-shot
};

const KEY = { A: 65, W: 87, E: 69, R: 82, T: 84, F: 70, SPACE: 32 };
const press = (code) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: code, which: code }));
  setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { keyCode: code, which: code })), 60);
};

const STICK_R = 58;    // px, knob travel radius
const RUN_AT = 0.85;   // magnitude threshold: walk below, run past
const AIM_DEAD = 26;   // px before an R drag counts as aiming

export function initTouchControls() {
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  const forced = new URLSearchParams(location.search).get('touch') === '1';
  if (!isTouch && !forced) return null;
  touchState.active = true;

  const css = document.createElement('style');
  css.textContent = `
  #tc { position: fixed; inset: 0; z-index: 920; pointer-events: none;
    font-family: 'Trebuchet MS', sans-serif; -webkit-user-select: none; user-select: none; }
  #tc * { touch-action: none; }
  #tc .zone-left { position: absolute; left: 0; top: 15%; width: 46%; height: 85%;
    pointer-events: auto; }
  #tc .stick-base { position: absolute; width: ${STICK_R * 2 + 28}px; height: ${STICK_R * 2 + 28}px;
    border-radius: 50%; border: 2px solid rgba(232,220,200,0.35);
    background: radial-gradient(circle, rgba(20,16,13,0.25), rgba(20,16,13,0.5));
    transform: translate(-50%,-50%); display: none; }
  #tc .stick-knob { position: absolute; width: 54px; height: 54px; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, rgba(240,230,210,0.9), rgba(150,130,105,0.85));
    border: 1px solid #0008; box-shadow: 0 3px 10px rgba(0,0,0,0.5);
    transform: translate(-50%,-50%); display: none; }
  #tc .btn { position: absolute; border-radius: 50%; pointer-events: auto;
    display: flex; align-items: center; justify-content: center;
    color: #e8dcc8; font-weight: bold; text-shadow: 0 1px 2px #000;
    background: radial-gradient(circle at 35% 30%, rgba(60,48,38,0.85), rgba(22,17,14,0.9));
    border: 2px solid rgba(232,183,74,0.45); box-shadow: 0 4px 14px rgba(0,0,0,0.55); }
  #tc .btn:active, #tc .btn.held { border-color: #e8b74a;
    background: radial-gradient(circle at 35% 30%, rgba(96,74,50,0.95), rgba(40,30,22,0.95)); }
  #tc .btn .k { position: absolute; top: 4px; right: 9px; font-size: 10px; color: #e8b74a; }
  #tc .aim-line { position: absolute; height: 3px; background: linear-gradient(90deg, rgba(232,183,74,0.9), rgba(232,183,74,0.1));
    transform-origin: 0 50%; display: none; border-radius: 2px; }
  @media (min-width: 900px) { #tc .btn { transform: scale(1.0); } }
  `;
  document.head.appendChild(css);

  const root = document.createElement('div');
  root.id = 'tc';
  document.body.appendChild(root);
  _tcRoot = root;

  // --- floating movement stick (left half) ----------------------------------
  const zone = document.createElement('div'); zone.className = 'zone-left'; root.appendChild(zone);
  const base = document.createElement('div'); base.className = 'stick-base'; root.appendChild(base);
  const knob = document.createElement('div'); knob.className = 'stick-knob'; root.appendChild(knob);
  let stickId = null, ox = 0, oy = 0;

  const setStick = (dx, dy) => {
    const len = Math.hypot(dx, dy);
    const cl = Math.min(len, STICK_R);
    const nx = len > 0.001 ? dx / len : 0, ny = len > 0.001 ? dy / len : 0;
    knob.style.left = (ox + nx * cl) + 'px';
    knob.style.top = (oy + ny * cl) + 'px';
    const mag = cl / STICK_R;
    touchState.moveX = nx * (mag > 0.15 ? 1 : 0);   // screen-space, same as arrow keys
    touchState.moveZ = ny * (mag > 0.15 ? 1 : 0);
    touchState.running = mag > RUN_AT;
    touchState.moveActive = mag > 0.15;
  };
  zone.addEventListener('touchstart', (e) => {
    if (stickId !== null) return;
    const t = e.changedTouches[0];
    stickId = t.identifier; ox = t.clientX; oy = t.clientY;
    base.style.left = ox + 'px'; base.style.top = oy + 'px';
    base.style.display = 'block'; knob.style.display = 'block';
    setStick(0, 0);
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) { setStick(t.clientX - ox, t.clientY - oy); e.preventDefault(); }
    }
  }, { passive: false });
  const endStick = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) {
        stickId = null;
        base.style.display = 'none'; knob.style.display = 'none';
        touchState.moveActive = false; touchState.moveX = 0; touchState.moveZ = 0; touchState.running = false;
      }
    }
  };
  window.addEventListener('touchend', endStick);
  window.addEventListener('touchcancel', endStick);

  // --- right thumb-arc: A big in the corner, abilities on the arc ------------
  // Positions in px from the bottom-right corner (landscape thumb reach).
  const BTNS = [
    { k: 'A', label: '⚔', size: 84, x: 78, y: 78 },                 // attack — the anchor
    { k: 'SPACE', label: '⤴', size: 56, x: 66, y: 188, tag: 'JUMP' },
    { k: 'W', label: 'W', size: 60, x: 178, y: 64 },
    { k: 'E', label: 'E', size: 60, x: 208, y: 152 },
    { k: 'T', label: 'T', size: 56, x: 292, y: 90, tag: 'T' },
    { k: 'F', label: '✋', size: 56, x: 156, y: 236, tag: 'F' },
  ];
  for (const b of BTNS) {
    const el = document.createElement('div');
    el.className = 'btn';
    el.style.cssText += `right:${b.x - b.size / 2}px; bottom:${b.y - b.size / 2}px; width:${b.size}px; height:${b.size}px; font-size:${b.size * 0.4}px;`;
    el.innerHTML = b.label + (b.tag && b.tag.length === 1 ? '' : '');
    if (b.k.length === 1) el.innerHTML += `<span class="k">${b.k}</span>`;
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('held'); press(KEY[b.k]); }, { passive: false });
    el.addEventListener('touchend', () => el.classList.remove('held'));
    root.appendChild(el);
  }

  // --- R: the jug — tap throws forward, DRAG aims (Wild Rift mini-stick) -----
  const rBtn = document.createElement('div');
  rBtn.className = 'btn';
  const RS = 68;
  rBtn.style.cssText += `right:${248 - RS / 2}px; bottom:${212 - RS / 2}px; width:${RS}px; height:${RS}px; font-size:26px;`;
  rBtn.innerHTML = '🍾<span class="k">R</span>';
  root.appendChild(rBtn);
  const aimLine = document.createElement('div'); aimLine.className = 'aim-line'; root.appendChild(aimLine);
  let rId = null, rx = 0, ry = 0;
  rBtn.addEventListener('touchstart', (e) => {
    e.preventDefault(); e.stopPropagation();
    const t = e.changedTouches[0];
    rId = t.identifier; rx = t.clientX; ry = t.clientY;
    rBtn.classList.add('held');
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== rId) continue;
      const dx = t.clientX - rx, dy = t.clientY - ry;
      if (Math.hypot(dx, dy) > AIM_DEAD) {
        const ang = Math.atan2(dy, dx);
        aimLine.style.display = 'block';
        aimLine.style.left = rx + 'px'; aimLine.style.top = ry + 'px';
        aimLine.style.width = Math.min(Math.hypot(dx, dy) * 1.6, 180) + 'px';
        aimLine.style.transform = `rotate(${ang}rad)`;
      } else aimLine.style.display = 'none';
      e.preventDefault();
    }
  }, { passive: false });
  const endR = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== rId) continue;
      const dx = t.clientX - rx, dy = t.clientY - ry;
      rId = null; rBtn.classList.remove('held'); aimLine.style.display = 'none';
      if (Math.hypot(dx, dy) > AIM_DEAD) {
        const l = Math.hypot(dx, dy);
        touchState.aimR = { x: dx / l, z: dy / l }; // screen-space; carl-player rotates by camera yaw
      } else touchState.aimR = null;
      press(KEY.R); // fires the existing R path; aimR (if set) steers it
    }
  };
  window.addEventListener('touchend', endR);
  window.addEventListener('touchcancel', endR);

  // suppress iOS long-press/callout jank inside the game
  document.addEventListener('contextmenu', (e) => { if (touchState.active) e.preventDefault(); });
  console.log('TOUCH: Wild Rift scheme active (floating stick + ability arc)');
  return touchState;
}
