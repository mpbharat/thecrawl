// ---------------------------------------------------------------------------
// Panels — the motion-comic cinematic player. Plays a list of panel specs as a
// Ken Burns sequence inside an optional "Borant broadcast" frame (letterbox,
// scanlines, LIVE bug, chyron — all rendered in code so text stays crisp and
// the art stays clean). Panels advance on VO end + hold, on a timer, or on
// click. The director wraps play() so Escape skips the whole sequence.
//
// Panel spec:
//   { img: 'assets/cine/act0_01.png',   // image path (missing → placeholder)
//     vo: 'vo_act0_01',                 // audio.js voice line (optional)
//     hold: 2.2,                        // seconds after VO (or total if no VO)
//     from: {x:0, y:0, s:1.0},          // Ken Burns start (x/y = % offset)
//     to:   {x:-4, y:-2, s:1.12},       // Ken Burns end
//     chyron: 'CRAWLER #4,122 — "CARL"',// broadcast caption (optional)
//     boom: {text:'SLAM.', at:0.4, size:9}, // onomatopoeia pop (optional)
//     flash: true,                      // white impact flash on entry
//     shake: 0.5,                       // screen shake seconds on entry
//     placeholder: 'The city collapses' // label when img is missing
//   }
// play(list, { broadcast: true, music: null }) → Promise
// ---------------------------------------------------------------------------

const CSS = `
/* z 972: above the director's fade layer (970) so cinematics play over a held
   black fade; below the title card (975) and skip hint (985). */
#dcc-panels { position: fixed; inset: 0; z-index: 972; background: #000; display: none;
  overflow: hidden; user-select: none; cursor: pointer; }
#dcc-panels.on { display: block; }
#dcc-panels .stage { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; }
#dcc-panels .panel { position: absolute; inset: -8%; background-size: cover;
  background-position: center; will-change: transform; transform-origin: center; }
#dcc-panels .panel.ph { display: flex; align-items: center; justify-content: center; }
#dcc-panels .panel.ph::after { content: attr(data-label);
  color: #7a8794; font: italic 22px Georgia, serif; letter-spacing: 1px;
  border: 1px dashed #46525e; padding: 18px 34px; border-radius: 4px; }
#dcc-panels .flash { position: absolute; inset: 0; background: #fff; opacity: 0;
  pointer-events: none; }
#dcc-panels .boom { position: absolute; left: 50%; top: 42%; transform: translate(-50%,-50%)
  rotate(-7deg) scale(0.2); opacity: 0; color: #f4ede0; z-index: 5; pointer-events: none;
  font-family: Impact, 'Arial Black', sans-serif; font-weight: 900; letter-spacing: 2px;
  -webkit-text-stroke: 3px #14100d; text-shadow: 0 6px 0 rgba(0,0,0,0.45), 0 0 40px rgba(0,0,0,0.6); }
#dcc-panels .boom.pop { animation: dccBoomPop 0.42s cubic-bezier(.2,1.4,.4,1) forwards; }
@keyframes dccBoomPop { 60% { transform: translate(-50%,-50%) rotate(-7deg) scale(1.12); opacity: 1; }
  100% { transform: translate(-50%,-50%) rotate(-7deg) scale(1); opacity: 1; } }
/* --- Borant broadcast chrome (all code, no baked art) --- */
#dcc-panels .scan { position: absolute; inset: 0; z-index: 4; pointer-events: none; opacity: 0.5;
  background: repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0 1px, transparent 1px 3px); }
#dcc-panels .vig { position: absolute; inset: 0; z-index: 3; pointer-events: none;
  background: radial-gradient(ellipse at center, transparent 58%, rgba(0,0,10,0.42) 100%); }
#dcc-panels .live { position: absolute; top: 26px; left: 30px; z-index: 6; display: flex;
  align-items: center; gap: 7px; color: #e8eef4; font: bold 12px 'Trebuchet MS', sans-serif;
  letter-spacing: 3px; text-shadow: 0 1px 3px #000; }
#dcc-panels .live::before { content: ''; width: 9px; height: 9px; border-radius: 50%;
  background: #ff2a1a; box-shadow: 0 0 8px #ff2a1a; animation: dccLive 1.2s ease-in-out infinite; }
@keyframes dccLive { 50% { opacity: 0.35; } }
#dcc-panels .chyron { position: absolute; left: 50%; bottom: 5.5%; transform: translateX(-50%);
  z-index: 6; max-width: 72%; padding: 7px 22px; color: #cfe4ff;
  font: bold 13px 'Trebuchet MS', sans-serif; letter-spacing: 2.5px; white-space: nowrap;
  background: linear-gradient(180deg, rgba(8,18,32,0.88), rgba(4,9,18,0.94));
  border: 1px solid rgba(63,169,255,0.5); border-radius: 2px;
  box-shadow: 0 0 18px rgba(63,169,255,0.25); text-shadow: 0 0 8px rgba(63,169,255,0.6);
  opacity: 0; transition: opacity 0.35s; }
#dcc-panels .adv { position: absolute; right: 28px; bottom: 22px; z-index: 6; color: #8a97a5;
  font: 11px 'Trebuchet MS', sans-serif; letter-spacing: 1px; opacity: 0.7;
  animation: dccLive 1.6s ease-in-out infinite; }
#dcc-panels .sub { position: absolute; left: 50%; bottom: 12%; transform: translateX(-50%);
  z-index: 6; max-width: 66%; text-align: center; color: #e6ddcf;
  font: 17px/1.55 Georgia, serif; text-shadow: 0 2px 4px #000, 0 0 14px #000;
  opacity: 0; transition: opacity 0.3s; }
#dcc-panels .sub.voice { color: #bfe0ff; font-style: italic; letter-spacing: 0.4px; }
`;

export function initPanels(audio) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'dcc-panels';
  root.innerHTML = `
    <div class="stage"></div>
    <div class="vig"></div><div class="scan"></div>
    <div class="live" style="display:none">LIVE</div>
    <div class="chyron"></div>
    <div class="sub"></div>
    <div class="flash"></div>
    <div class="adv" style="display:none">CLICK ▸</div>`;
  document.body.appendChild(root);
  const stage = root.querySelector('.stage');
  const chyronEl = root.querySelector('.chyron');
  const liveEl = root.querySelector('.live');
  const flashEl = root.querySelector('.flash');
  const advEl = root.querySelector('.adv');
  const subEl = root.querySelector('.sub');

  let cancelled = false;
  let clickResolve = null;
  let cineHandles = [];            // live cinematic tracks (bed/overlay) — killed on hide
  let bedMain = null;              // the comic's score (ducked under overlays)
  let keepBedOnEnd = false;        // let the score ride through the title screen
  let tapNext = null;   // auto-mode tap-advance (phones have no Enter)
  let tapped = false;
  root.addEventListener('pointerdown', () => {
    if (clickResolve) { const r = clickResolve; clickResolve = null; r(); }
    if (tapNext) { tapped = true; const t = tapNext; tapNext = null; t(); }
  });

  const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

  function showPanel(spec, index) {
    stage.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'panel';
    if (spec.img) {
      el.style.backgroundImage = `url('${spec.img}')`;
      // fall back to placeholder if the image 404s
      const probe = new Image();
      probe.onerror = () => { el.style.backgroundImage = ''; el.classList.add('ph'); el.dataset.label = spec.placeholder || `Panel ${index + 1}`; el.style.background = '#0d1117'; };
      probe.src = spec.img;
    } else {
      el.classList.add('ph');
      el.dataset.label = spec.placeholder || `Panel ${index + 1}`;
      el.style.background = '#0d1117';
    }
    const f = spec.from || { x: 0, y: 0, s: 1.04 };
    const t = spec.to || { x: 0, y: 0, s: 1.14 };
    el.style.transform = `translate(${f.x || 0}%, ${f.y || 0}%) scale(${f.s || 1})`;
    stage.appendChild(el);
    // kick the Ken Burns drift on the next frame so the transition engages
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transition = `transform ${spec.dur || 6}s linear`;
      el.style.transform = `translate(${t.x || 0}%, ${t.y || 0}%) scale(${t.s || 1})`;
    }));
    // entry effects
    if (spec.flash) {
      flashEl.style.transition = 'none'; flashEl.style.opacity = '0.9';
      requestAnimationFrame(() => { flashEl.style.transition = 'opacity 0.5s'; flashEl.style.opacity = '0'; });
    }
    chyronEl.style.opacity = spec.chyron ? '1' : '0';
    if (spec.chyron) chyronEl.textContent = spec.chyron;
    // subtitle: `sub` = narration/caption; `voSub` = the spoken VO line (styled as voice)
    const sub = spec.voSub || spec.sub;
    subEl.textContent = sub || '';
    subEl.classList.toggle('voice', !!spec.voSub);
    subEl.style.opacity = sub ? '1' : '0';
    if (spec.boom) {
      const b = document.createElement('div');
      b.className = 'boom';
      b.textContent = spec.boom.text;
      b.style.fontSize = `${spec.boom.size || 8}rem`;
      if (spec.boom.x != null) b.style.left = spec.boom.x + '%';
      if (spec.boom.y != null) b.style.top = spec.boom.y + '%';
      stage.appendChild(b);
      setTimeout(() => b.classList.add('pop'), (spec.boom.at || 0.2) * 1000);
    }
  }

  async function play(list, { broadcast = true, advance = 'auto', keepBed = false } = {}) {
    keepBedOnEnd = keepBed;
    cancelled = false;
    root.classList.add('on');
    liveEl.style.display = broadcast ? 'flex' : 'none';
    root.querySelector('.scan').style.display = broadcast ? 'block' : 'none';
    advEl.style.display = advance === 'click' ? 'block' : 'none';

    for (let i = 0; i < list.length; i++) {
      if (cancelled) break;
      const spec = list[i];
      showPanel(spec, i);
      if (spec.sfx && audio) audio.play(spec.sfx, { vol: spec.sfxVol ?? 0.9 });
      // background bed starting on this panel (one score under the whole comic)
      if (spec.bed && audio?.playCine) {
        bedMain = audio.playCine(spec.bed, spec.bedOpts || { vol: 0.6 });
        cineHandles.push(bedMain);
      }
      // overlay hit on this panel (e.g. the SLAM boom): duck the bed under it,
      // play the overlay, restore the bed once the overlay has landed
      if (spec.overlay && audio?.playCine) {
        const ov = spec.overlay;
        const o = audio.playCine(ov.name, { vol: ov.vol ?? 0.95 });
        cineHandles.push(o);
        if (bedMain) {
          bedMain.setVol(ov.duckTo ?? 0.06, 0.12);
          const backAt = ((o.duration || 2) + (ov.tail ?? 0.4)) * 1000;
          setTimeout(() => { if (!cancelled && bedMain) bedMain.setVol(ov.restore ?? 0.6, ov.restoreRamp ?? 1.2); }, backAt);
        }
      }

      // Panel lifetime: VO length (if any) + hold, or manual click, or fixed hold.
      // Unrecorded VO lines hold for reading time of the subtitle instead.
      let voDone = Promise.resolve();
      if (spec.vo && audio?.voice) {
        const readTime = spec.voSub ? Math.max(2, spec.voSub.length / 15) : 2.2;
        voDone = audio.voice(spec.vo, { placeholderSec: readTime });
      }
      if (advance === 'click') {
        await Promise.race([
          new Promise((r) => { clickResolve = r; }),
          new Promise((r) => { const c = setInterval(() => { if (cancelled) { clearInterval(c); r(); } }, 100); }),
        ]);
      } else {
        // TAP-ADVANCE PARITY (RectoR 2026-08-03): auto mode still advances by
        // itself, but a tap/click ends the current panel early — the phone's
        // Enter. The tap also cuts the line so the next panel starts clean.
        tapped = false;
        const tapP = new Promise((r) => { tapNext = r; });
        await Promise.race([voDone, tapP]);
        if (tapped && audio?.stopVoice) audio.stopVoice();
        const hold = spec.hold ?? 2.4;
        // If the NEXT panel declares a lead track (e.g. the cinematic boom that
        // must DETONATE right as that panel appears), start it `lead.by`
        // seconds before this panel ends — and fade the current bed under it.
        const lead = list[i + 1] && list[i + 1].lead;
        const pre = lead ? Math.max(0, hold - lead.by) : hold;
        for (let elapsed = 0; elapsed < pre && !cancelled && !tapped; elapsed += 0.1) await sleep(0.1);
        if (lead && !cancelled && audio?.playCine) {
          if (lead.fadeBed) { cineHandles.forEach((h) => h.stop(lead.fadeBed)); cineHandles = []; }
          cineHandles.push(audio.playCine(lead.name, lead.opts || {}));
          for (let elapsed = 0; elapsed < hold - pre && !cancelled && !tapped; elapsed += 0.1) await sleep(0.1);
        }
        tapNext = null;
      }
    }
    hide();
  }

  function hide() {
    // natural end with keepBed: the score rides on (through the title screen,
    // tension held until Enter) — a cancel/skip still kills everything.
    const spare = keepBedOnEnd && !cancelled ? bedMain : null;
    cineHandles.forEach((h) => { if (h !== spare) h.stop(0.5); });
    cineHandles = spare ? [spare] : [];
    bedMain = spare;
    root.classList.remove('on');
    stage.innerHTML = '';
    chyronEl.style.opacity = '0';
    subEl.style.opacity = '0';
  }

  return {
    play,
    hide,
    /** Fade out the surviving score (called when the player presses Enter). */
    stopBed(fade = 1.0) { if (bedMain) { bedMain.stop(fade); bedMain = null; cineHandles = []; } },
    cancelAll() { cancelled = true; if (clickResolve) { const r = clickResolve; clickResolve = null; r(); } hide(); },
  };
}
