import * as pc from '../lib/playcanvas.min.mjs';

// ---------------------------------------------------------------------------
// Input binding: WASD/arrows + Shift/Space dash; virtual joystick for touch.
//
// Touch layout:
//   Left half  → virtual joystick (outer ring + inner nub appear on touchstart)
//   Right half → tap anywhere = dash
//
// Both overlay divs carry class 'vjoy' so headless tests can count them.
// ---------------------------------------------------------------------------

const JOY_RADIUS = 60; // px — outer ring radius

/**
 * Bind keyboard and touch input to a player controller.
 * @param {pc.Application} app
 * @param {{ move(dx:number, dz:number): void, dash(): void }} player
 */
export function bindInput(app, player) {
  const kb = app.keyboard;

  // -------------------------------------------------------------------------
  // Virtual joystick DOM overlay
  // -------------------------------------------------------------------------
  const joyOuter = document.createElement('div');
  joyOuter.className = 'vjoy';
  Object.assign(joyOuter.style, {
    position:      'fixed',
    width:         JOY_RADIUS * 2 + 'px',
    height:        JOY_RADIUS * 2 + 'px',
    borderRadius:  '50%',
    border:        '2px solid rgba(255,255,255,0.35)',
    background:    'rgba(255,255,255,0.10)',
    pointerEvents: 'none',
    display:       'none',
    transform:     'translate(-50%, -50%)',
    zIndex:        '200',
    boxSizing:     'border-box',
  });

  const joyNub = document.createElement('div');
  joyNub.className = 'vjoy';
  Object.assign(joyNub.style, {
    position:      'absolute',
    width:         '38px',
    height:        '38px',
    borderRadius:  '50%',
    background:    'rgba(255,255,255,0.45)',
    top:           '50%',
    left:          '50%',
    transform:     'translate(-50%, -50%)',
    pointerEvents: 'none',
  });

  joyOuter.appendChild(joyNub);
  document.body.appendChild(joyOuter);

  // -------------------------------------------------------------------------
  // Touch state
  // -------------------------------------------------------------------------
  let joyActive  = false;
  let joyTouchId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  // Normalised joystick direction (-1..1), updated in touchmove
  let touchDX    = 0;
  let touchDZ    = 0;

  function showJoy(cx, cy) {
    joyOuter.style.left    = cx + 'px';
    joyOuter.style.top     = cy + 'px';
    joyOuter.style.display = 'block';
    setNub(0, 0);
  }

  function hideJoy() {
    joyOuter.style.display = 'none';
    joyActive              = false;
    joyTouchId             = null;
    touchDX                = 0;
    touchDZ                = 0;
  }

  function setNub(nx, ny) {
    // nx/ny are -1..1 within the ring
    const pctX = 50 + nx * 50;
    const pctY = 50 + ny * 50;
    joyNub.style.left      = pctX + '%';
    joyNub.style.top       = pctY + '%';
    joyNub.style.transform = 'translate(-50%, -50%)';
  }

  // -------------------------------------------------------------------------
  // Touch event listeners (passive:false allows preventDefault)
  // -------------------------------------------------------------------------
  document.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      if (t.clientX < window.innerWidth * 0.5) {
        // Left half: joystick
        if (!joyActive) {
          joyActive  = true;
          joyTouchId = t.identifier;
          joyOriginX = t.clientX;
          joyOriginY = t.clientY;
          showJoy(joyOriginX, joyOriginY);
        }
      } else {
        // Right half: dash
        player.dash();
      }
    }
    e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== joyTouchId) continue;
      const dx   = t.clientX - joyOriginX;
      const dz   = t.clientY - joyOriginY;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const cap  = Math.min(dist, JOY_RADIUS);
      const ang  = Math.atan2(dz, dx);
      touchDX    = (cap / JOY_RADIUS) * Math.cos(ang); // screen-right → player rawX
      touchDZ    = (cap / JOY_RADIUS) * Math.sin(ang); // screen-down  → player rawZ
      setNub(touchDX, touchDZ);
    }
    e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) hideJoy();
    }
    e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchcancel', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) hideJoy();
    }
  });

  // -------------------------------------------------------------------------
  // Single per-frame keyboard poll
  // -------------------------------------------------------------------------
  app.on('update', () => {
    // --- Movement ---
    let kbX = 0;
    let kbZ = 0;
    if (kb) {
      if (kb.isPressed(pc.KEY_W) || kb.isPressed(pc.KEY_UP))    kbZ -= 1;
      if (kb.isPressed(pc.KEY_S) || kb.isPressed(pc.KEY_DOWN))  kbZ += 1;
      if (kb.isPressed(pc.KEY_A) || kb.isPressed(pc.KEY_LEFT))  kbX -= 1;
      if (kb.isPressed(pc.KEY_D) || kb.isPressed(pc.KEY_RIGHT)) kbX += 1;
    }

    if (kbX !== 0 || kbZ !== 0) {
      // Keyboard takes priority
      player.move(kbX, kbZ);
    } else if (joyActive) {
      // Use touch joystick values (updated by touchmove)
      player.move(touchDX, touchDZ);
    } else {
      player.move(0, 0);
    }

    // --- Dash ---
    if (kb && (kb.wasPressed(pc.KEY_SHIFT) || kb.wasPressed(pc.KEY_SPACE))) {
      player.dash();
    }
  });
}
