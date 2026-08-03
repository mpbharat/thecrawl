// ---------------------------------------------------------------------------
// Director — the cutscene / set-piece engine. Sequences are plain async
// functions authored against the `d` context: `await d.say(...)`, `await
// d.move(...)`, `await d.wait(...)`. Every helper is skip-aware: pressing
// Escape skips the sequence, and each helper APPLIES ITS FINAL STATE before
// resolving (actors teleport to their destinations, fades complete, cards
// still fire) so a skipped scene never leaves the game inconsistent.
//
// The player controller checks isInputLocked() and ignores movement/combat
// input while a sequence holds the stage.
// ---------------------------------------------------------------------------

let inputLocked = false;
let playing = false;

export function isInputLocked() { return inputLocked; }
export function isPlaying() { return playing; }

export function initDirector(app, ctx = {}) {
  // ctx: { camera, anchor, hud, system, audio, dialogue, panels }
  const tweens = new Set();
  app.on('update', (dt) => {
    for (const t of tweens) {
      t.t = Math.min(1, t.t + dt / t.dur);
      const e = t.ease ? (t.t < 0.5 ? 2 * t.t * t.t : 1 - Math.pow(-2 * t.t + 2, 2) / 2) : t.t;
      t.step(e);
      if (t.t >= 1) { tweens.delete(t); t.resolve(); }
    }
  });

  // --- skip machinery ------------------------------------------------------
  let skipRequested = false;
  const skipWaiters = new Set();
  function requestSkip() {
    if (!playing || skipRequested) return;
    skipRequested = true;
    if (ctx.dialogue) ctx.dialogue.cancelAll();
    if (ctx.panels) ctx.panels.cancelAll();
    for (const w of [...skipWaiters]) w();
    skipWaiters.clear();
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') requestSkip(); });

  /** Race a promise against skip. On skip, run `finalize` (apply end state). */
  function skippable(promise, finalize) {
    if (skipRequested) { if (finalize) finalize(); return Promise.resolve(); }
    return new Promise((resolve) => {
      let done = false;
      const onSkip = () => { if (done) return; done = true; if (finalize) finalize(); resolve(); };
      skipWaiters.add(onSkip);
      promise.then(() => { if (done) return; done = true; skipWaiters.delete(onSkip); resolve(); });
    });
  }

  // --- overlay chrome (fade + letterbox + skip hint) ------------------------
  const style = document.createElement('style');
  style.textContent = `
    #dcc-fade { position: fixed; inset: 0; background: #000; opacity: 0; z-index: 970;
      pointer-events: none; transition: opacity 0.6s ease; }
    .dcc-lbar { position: fixed; left: 0; right: 0; height: 0; background: #000; z-index: 960;
      transition: height 0.5s cubic-bezier(.4,0,.2,1); pointer-events: none; }
    #dcc-lbar-t { top: 0; } #dcc-lbar-b { bottom: 0; }
    #dcc-skiphint { position: fixed; top: 12px; right: 16px; z-index: 985; color: #8a97a5;
      font: 11px 'Trebuchet MS', sans-serif; letter-spacing: 1px; opacity: 0;
      transition: opacity 0.4s; pointer-events: none; text-shadow: 0 1px 2px #000; }
  `;
  document.head.appendChild(style);
  const fadeEl = document.createElement('div'); fadeEl.id = 'dcc-fade';
  const lbT = document.createElement('div'); lbT.className = 'dcc-lbar'; lbT.id = 'dcc-lbar-t';
  const lbB = document.createElement('div'); lbB.className = 'dcc-lbar'; lbB.id = 'dcc-lbar-b';
  const hint = document.createElement('div'); hint.id = 'dcc-skiphint';
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  hint.textContent = coarse ? '✕ SKIP' : 'ESC — SKIP';
  // touch skip parity: the hint IS the skip button on phones
  hint.style.pointerEvents = 'auto';
  hint.style.cursor = 'pointer';
  hint.addEventListener('pointerdown', (e) => { e.stopPropagation(); requestSkip(); });
  document.body.append(fadeEl, lbT, lbB, hint);

  // --- the directing context ------------------------------------------------
  const d = {
    get skipped() { return skipRequested; },
    ctx,

    /** Pause for `s` seconds (instant when skipped). */
    wait(s) {
      return skippable(new Promise((r) => setTimeout(r, s * 1000)));
    },

    /** Wait until `pred()` is true (checked every frame). */
    waitFor(pred) {
      return skippable(new Promise((r) => {
        const h = () => { if (pred()) { app.off('update', h); r(); } };
        app.on('update', h);
      }));
    },

    /** Wait for a click / space / enter from the player. */
    waitInput() {
      return skippable(new Promise((r) => {
        const done = () => { cleanup(); r(); };
        const onKey = (e) => { if (e.key === ' ' || e.key === 'Enter') done(); };
        const cleanup = () => { window.removeEventListener('pointerdown', done); window.removeEventListener('keydown', onKey); };
        window.addEventListener('pointerdown', done);
        window.addEventListener('keydown', onKey);
      }));
    },

    /** Fade the screen to black (a=1) or back (a=0). */
    fade(a, s = 0.6) {
      fadeEl.style.transition = `opacity ${s}s ease`;
      fadeEl.style.opacity = String(a);
      return d.wait(s);
    },

    /** Cinematic letterbox bars on/off. */
    letterbox(on) {
      const h = on ? Math.round(window.innerHeight * 0.11) : 0;
      lbT.style.height = h + 'px'; lbB.style.height = h + 'px';
      return d.wait(0.5);
    },

    /** Tween helper: dur seconds, step(eased01). */
    tween(dur, step, ease = true) {
      return skippable(
        new Promise((resolve) => tweens.add({ t: 0, dur: Math.max(dur, 0.0001), step, ease, resolve })),
        () => step(1)
      );
    },

    /** Walk/drive an entity to (x, z) at `speed` u/s, facing its heading. */
    move(entity, x, z, speed = 2.5, { anim = null, face = true } = {}) {
      const p0 = entity.getPosition().clone();
      const dist = Math.hypot(x - p0.x, z - p0.z);
      if (dist < 0.01) return Promise.resolve();
      if (anim && entity.anim?.baseLayer) { try { entity.anim.baseLayer.transition(anim, 0.15); } catch (_) {} }
      if (face) {
        const yaw = Math.atan2(x - p0.x, z - p0.z) * 180 / Math.PI;
        entity.setEulerAngles(0, yaw, 0);
      }
      return d.tween(dist / speed, (e) => {
        entity.setPosition(p0.x + (x - p0.x) * e, p0.y, p0.z + (z - p0.z) * e);
      }, false);
    },

    /** Face an entity toward a world point or yaw degrees. */
    face(entity, xOrDeg, z) {
      if (z === undefined) { entity.setEulerAngles(0, xOrDeg, 0); return; }
      const p = entity.getPosition();
      entity.setEulerAngles(0, Math.atan2(xOrDeg - p.x, z - p.z) * 180 / Math.PI, 0);
    },

    /** Play an anim state on an entity (fire and forget). */
    anim(entity, state, blend = 0.12) {
      if (entity.anim?.baseLayer) { try { entity.anim.baseLayer.transition(state, blend); } catch (_) {} }
    },

    /** Camera: follow an entity/point (null = player), optional zoom mult. */
    cam(target, zoom, seconds = 0.8) {
      if (ctx.camera?.follow) ctx.camera.follow(target);
      if (zoom !== undefined && ctx.camera?.setZoom) ctx.camera.setZoom(zoom, seconds);
    },

    /** Dialogue line (needs ctx.dialogue). */
    say(speaker, text, opts) {
      if (!ctx.dialogue) return Promise.resolve();
      return skippable(ctx.dialogue.say(speaker, text, opts));
    },

    /** Dialogue choice → resolves to picked index (0 default on skip). */
    choice(speaker, text, options) {
      if (!ctx.dialogue) return Promise.resolve(0);
      return skipRequested ? Promise.resolve(0) : ctx.dialogue.choice(speaker, text, options);
    },

    /** System announcer card (fire and forget). */
    card(type, title, body) { if (ctx.system) ctx.system.notify({ type, title, body }); },

    /** Carl inner-voice subtitle (fire and forget). */
    innerVoice(text, ttl) { if (ctx.system) ctx.system.carl(text, ttl); },

    /** Motion-comic panel sequence (needs ctx.panels). */
    panels(list, opts) {
      if (!ctx.panels) return Promise.resolve();
      return skippable(ctx.panels.play(list, opts), () => ctx.panels.hide());
    },

    sfx(name, opts) { if (ctx.audio) ctx.audio.play(name, opts); },

    /** Run arbitrary sync work (state mutations that must happen even on skip). */
    run(fn) { fn(); },
  };

  return {
    d,
    isPlaying: () => playing,
    /** Play a sequence: an async function receiving the directing context. */
    async play(seqFn, { lockInput = true, showSkipHint = true } = {}) {
      if (playing) { console.warn('[director] sequence already playing'); return; }
      playing = true; skipRequested = false;
      if (lockInput) inputLocked = true;
      if (showSkipHint) hint.style.opacity = '1';
      try {
        await seqFn(d);
      } catch (e) {
        console.error('[director] sequence error:', e);
      } finally {
        playing = false; inputLocked = false;
        hint.style.opacity = '0';
        // restore stage defaults
        d.cam(null, 1, 0.6);
        lbT.style.height = '0px'; lbB.style.height = '0px';
        fadeEl.style.opacity = '0';
      }
    },
  };
}
