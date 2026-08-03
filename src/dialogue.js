// ---------------------------------------------------------------------------
// Dialogue — two presentations (RectoR design, 2026-07-24):
//
// 1. AMBIENT CHIP — dialogue.chip(speaker, text, {expr, vo, audio}): a
//    portrait card that slides into the LEFT notification rail alongside the
//    System cards. Zero modality: captures no input, auto-dismisses, Space
//    stays jump. For Carl's free-roam reaction beats.
//
// 2. CONVERSATION — await dialogue.say(...) inside scripted 1-on-1 scenes:
//    BIG portrait mid-screen, running conversation thread top-middle.
//    Click/Space advances (scenes lock gameplay input anyway).
//
// Expression art: assets/portraits/<speaker>_<expr>.png (256px, display
// ≤2x per Harry's sizing note). Missing art falls back to a monogram.
// ---------------------------------------------------------------------------

const SPEAKERS = {
  carl:     { name: 'Carl',            color: '#c96a3b' },
  donut:    { name: 'Princess Donut',  color: '#e8b74a' },
  mordecai: { name: 'Mordecai',        color: '#8a7fd0' },
  system:   { name: 'The System',      color: '#3fa9ff' },
  goblin:   { name: 'Goblin',          color: '#6aa84f' },
  borant:   { name: 'Borant Liaison',  color: '#d05a8a' },
};

const CSS = `
/* --- ambient portrait chip (lives in the #dcc-system left rail) ---------- */
.dlg-chip { display: flex; gap: 10px; align-items: flex-start; min-width: 250px;
  max-width: 380px; padding: 8px 12px 9px;
  background: linear-gradient(180deg, rgba(22,17,14,0.95), rgba(11,8,6,0.97));
  border: 1px solid var(--acc); border-left: 4px solid var(--acc); border-radius: 4px;
  box-shadow: 0 4px 14px rgba(0,0,0,0.6); opacity: 0; transform: translateX(-26px);
  animation: sysIn 0.4s cubic-bezier(.16,1,.3,1) forwards;
  font-family: 'Trebuchet MS','Segoe UI',sans-serif; pointer-events: none; }
.dlg-chip.out { animation: sysOut 0.45s ease-in forwards; }
.dlg-chip .cport { width: 52px; height: 52px; flex: 0 0 auto; border-radius: 4px;
  border: 1px solid #000; overflow: hidden; background: #14100d;
  display: flex; align-items: center; justify-content: center; }
.dlg-chip .cport img { width: 100%; height: 100%; object-fit: cover; display: none; }
.dlg-chip .cport .mono { font: bold 22px Georgia, serif; color: #0a0705; width: 36px;
  height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
.dlg-chip .cname { font-size: 11px; font-weight: bold; letter-spacing: 2px;
  text-transform: uppercase; color: var(--acc); margin-bottom: 2px; }
.dlg-chip .ctext { color: #ded5c8; font-size: 13px; line-height: 1.4; }

/* --- 1-on-1 conversation: portrait upper-left, thread to its right ------- */
#dcc-convo { position: fixed; inset: 0; z-index: 958; display: none; pointer-events: auto;
  cursor: pointer; font-family: 'Trebuchet MS','Segoe UI',sans-serif; }
#dcc-convo.on { display: block; }
#dcc-convo .bigport { position: absolute; left: 150px; top: 84px;
  width: 210px; height: 210px; border-radius: 8px; border: 2px solid #000; overflow: hidden;
  background: #14100d; box-shadow: 0 0 0 1px #3a2f28 inset, 0 18px 50px rgba(0,0,0,0.85);
  display: flex; align-items: center; justify-content: center; }
#dcc-convo .bigport img { width: 100%; height: 100%; object-fit: cover; display: none; }
#dcc-convo .bigport .mono { font: bold 80px Georgia, serif; color: #0a0705; width: 140px;
  height: 140px; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
#dcc-convo .bigname { position: absolute; left: 150px; top: 300px; width: 210px; text-align: center;
  font-size: 15px; font-weight: bold; letter-spacing: 3px;
  text-transform: uppercase; text-shadow: 0 1px 3px #000; }
#dcc-convo .thread { position: absolute; left: 384px; top: 92px;
  width: min(640px, calc(100vw - 430px)); display: flex; flex-direction: column; gap: 7px; }
#dcc-convo .thread .line { padding: 8px 14px 9px; border-radius: 5px;
  background: linear-gradient(180deg, rgba(22,17,14,0.93), rgba(11,8,6,0.96));
  border: 1px solid #2a2320; border-left: 3px solid var(--acc);
  color: #b9ae9f; font-size: 13px; line-height: 1.45; text-shadow: 0 1px 2px #000; }
#dcc-convo .thread .line b { color: var(--acc); letter-spacing: 1.5px; font-size: 11px;
  text-transform: uppercase; margin-right: 8px; }
#dcc-convo .thread .line.cur { color: #ece2d2; border-color: #3a2f28; font-size: 14px; }
#dcc-convo .more { position: absolute; left: 150px; top: 326px; width: 210px; text-align: center;
  color: #8a97a5; font-size: 13px; animation: dccMore 1.3s ease-in-out infinite; }
@keyframes dccMore { 50% { opacity: 0.25; transform: translateY(2px); } }
#dcc-convo .opts { position: absolute; left: 384px; bottom: 210px;
  display: none; flex-direction: column; gap: 6px; width: min(420px, 50vw); }
#dcc-convo .opts button { all: unset; padding: 9px 16px; border-radius: 4px; cursor: pointer;
  color: #e8dcc8; font: 14px 'Trebuchet MS', sans-serif; background: rgba(12,9,7,0.92);
  border: 1px solid #3a2f28; box-shadow: 0 0 0 1px #000 inset; text-align: center; }
#dcc-convo .opts button:hover { border-color: #b0402c; background: rgba(176,64,44,0.2); }
`;

export function initDialogue() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const convo = document.createElement('div');
  convo.id = 'dcc-convo';
  convo.innerHTML = `
    <div class="thread"></div>
    <div class="bigport"><img alt=""><div class="mono"></div></div>
    <div class="bigname"></div>
    <div class="more">▼</div>
    <div class="opts"></div>`;
  document.body.appendChild(convo);

  const portImg  = convo.querySelector('.bigport img');
  const monoEl   = convo.querySelector('.bigport .mono');
  const nameEl   = convo.querySelector('.bigname');
  const threadEl = convo.querySelector('.thread');
  const moreEl   = convo.querySelector('.more');
  const optsEl   = convo.querySelector('.opts');

  let typer = null;
  let advanceFn = null;
  let cancelled = false;
  let curLineEl = null;

  const speakerOf = (id) => SPEAKERS[id] || { name: id, color: '#9a8f82' };

  // during a 1-on-1 the left rail (System cards + bell) would clutter the
  // portrait corner — fade it out for the scene, restore on close
  function setRailHidden(hidden) {
    for (const id of ['dcc-system', 'sys-bell']) {
      const el = document.getElementById(id);
      if (el) { el.style.transition = 'opacity 0.2s'; el.style.opacity = hidden ? '0' : ''; }
    }
  }

  function loadPortrait(imgEl, monoNode, id, expr) {
    const s = speakerOf(id);
    imgEl.style.display = 'none';
    monoNode.style.display = 'flex';
    monoNode.style.background = s.color;
    monoNode.textContent = s.name[0];
    const url = `assets/portraits/${id}_${expr}.png`;
    const probe = new Image();
    probe.onload = () => { imgEl.src = url; imgEl.style.display = 'block'; monoNode.style.display = 'none'; };
    probe.src = url;
  }

  // --- ambient chip: portrait card in the left System rail -------------------
  function chip(speaker, text, { expr = 'neutral', vo = null, audio = null, ttl = 5600 } = {}) {
    const s = speakerOf(speaker);
    const rail = document.getElementById('dcc-system') || document.body;
    const el = document.createElement('div');
    el.className = 'dlg-chip';
    el.style.setProperty('--acc', s.color);
    el.innerHTML = `
      <div class="cport"><img alt=""><div class="mono"></div></div>
      <div><div class="cname">${s.name}</div><div class="ctext"></div></div>`;
    el.querySelector('.ctext').textContent = text;
    loadPortrait(el.querySelector('.cport img'), el.querySelector('.cport .mono'), speaker, expr);
    rail.appendChild(el);
    if (vo && audio?.voice) audio.voice(vo);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, ttl);
    return el;
  }

  // --- conversation mode ------------------------------------------------------
  function pushThread(speaker, text, current) {
    const s = speakerOf(speaker);
    const line = document.createElement('div');
    line.className = 'line' + (current ? ' cur' : '');
    line.style.setProperty('--acc', s.color);
    line.innerHTML = `<b>${s.name}</b><span></span>`;
    line.querySelector('span').textContent = current ? '' : text;
    threadEl.appendChild(line);
    while (threadEl.children.length > 5) threadEl.firstChild.remove();
    return line.querySelector('span');
  }

  function typeText(target, text, cps = 42) {
    return new Promise((done) => {
      let i = 0;
      moreEl.style.opacity = '0';
      clearInterval(typer);
      typer = setInterval(() => {
        i++;
        target.textContent = text.slice(0, i);
        if (i >= text.length) { clearInterval(typer); typer = null; moreEl.style.opacity = '1'; done(true); }
      }, 1000 / cps);
      typeText._complete = () => {
        clearInterval(typer); typer = null;
        target.textContent = text;
        moreEl.style.opacity = '1';
        done(false);
      };
    });
  }

  function onAdvance() {
    if (typer) { typeText._complete && typeText._complete(); return; }
    if (advanceFn) { const f = advanceFn; advanceFn = null; f(); }
  }
  convo.addEventListener('pointerdown', (e) => { e.stopPropagation(); onAdvance(); });
  window.addEventListener('keydown', (e) => {
    if (!convo.classList.contains('on')) return;
    // F is THE interact key (RectoR 2026-08-03) — advances conversation too.
    // Space/Enter retired: Space is jump, and one key means one thing.
    if (e.key === 'f' || e.key === 'F') onAdvance();
  });

  async function say(speaker, text, { expr = 'neutral', vo = null, audio = null } = {}) {
    cancelled = false;
    optsEl.style.display = 'none';
    convo.classList.add('on');
    setRailHidden(true);
    const s = speakerOf(speaker);
    nameEl.textContent = s.name;
    nameEl.style.color = s.color;
    loadPortrait(portImg, monoEl, speaker, expr);
    if (curLineEl) curLineEl.parentElement.classList.remove('cur');
    const target = pushThread(speaker, text, true);
    curLineEl = target;
    const voP = vo && audio?.voice ? audio.voice(vo) : Promise.resolve();
    await typeText(target, text);
    if (cancelled) return;
    await Promise.all([new Promise((r) => { advanceFn = r; }), voP]);
  }

  async function choice(speaker, text, options, { expr = 'neutral' } = {}) {
    cancelled = false;
    convo.classList.add('on');
    setRailHidden(true);
    const s = speakerOf(speaker);
    nameEl.textContent = s.name; nameEl.style.color = s.color;
    loadPortrait(portImg, monoEl, speaker, expr);
    moreEl.style.opacity = '0';
    if (curLineEl) curLineEl.parentElement.classList.remove('cur');
    const target = pushThread(speaker, text, true);
    curLineEl = target;
    await typeText(target, text);
    if (cancelled) return 0;
    return new Promise((resolve) => {
      optsEl.innerHTML = '';
      optsEl.style.display = 'flex';
      options.forEach((label, i) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          optsEl.style.display = 'none';
          resolve(i);
        });
        optsEl.appendChild(b);
      });
      choice._steal = (v) => { optsEl.style.display = 'none'; resolve(v); };
    });
  }

  function hide() {
    convo.classList.remove('on');
    optsEl.style.display = 'none';
    threadEl.innerHTML = '';
    curLineEl = null;
    setRailHidden(false);
  }

  return {
    say, choice, hide, chip,
    /** True only during a 1-on-1 conversation (scenes lock input anyway). */
    isOpen: () => convo.classList.contains('on'),
    /** The biscuit trick: resolve an open choice from outside (e.g. Donut acts first). */
    stealChoice(value = -1) { if (choice._steal) { const s = choice._steal; choice._steal = null; s(value); } },
    cancelAll() {
      cancelled = true;
      clearInterval(typer); typer = null;
      if (advanceFn) { const f = advanceFn; advanceFn = null; f(); }
      if (choice._steal) { const s = choice._steal; choice._steal = null; s(0); }
      hide();
    },
  };
}
