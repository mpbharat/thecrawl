// ---------------------------------------------------------------------------
// The System — the dungeon's sardonic AI announcer (DCC's signature voice).
// Notification design (RectoR, 2026-07-23): cards live on the LEFT edge and
// slide in gracefully — the center belongs to gameplay. During combat,
// non-critical cards don't interrupt at all: they bank silently into an
// inbox (bell, unread badge — the pro "toast + journal" pattern, and canon:
// Carl reviews his achievement descriptions between fights, not during).
// Warnings always punch through. N or clicking the bell opens the inbox out
// of combat; a VO "the System reads your mail" hook comes with the audio pass.
//
// All copy here is ORIGINAL flavor written in the announcer's spirit — not
// reproduced from the books.
// ---------------------------------------------------------------------------

const TYPES = {
  system:      { tag: 'SYSTEM',      accent: '#3fa9ff', glow: 'rgba(63,169,255,0.5)' },
  achievement: { tag: 'ACHIEVEMENT', accent: '#ffcf3f', glow: 'rgba(255,207,63,0.5)' },
  levelup:     { tag: 'LEVEL UP',    accent: '#57e06a', glow: 'rgba(87,224,106,0.5)' },
  quest:       { tag: 'NEW QUEST',   accent: '#c07bff', glow: 'rgba(192,123,255,0.5)' },
  loot:        { tag: 'LOOT',        accent: '#ff8a4c', glow: 'rgba(255,138,76,0.5)' },
  warning:     { tag: 'WARNING',     accent: '#ff5a5a', glow: 'rgba(255,90,90,0.5)' },
  announcer:   { tag: 'ANNOUNCER',   accent: '#ff9a3f', glow: 'rgba(255,154,63,0.5)' },
};

const CSS = `
#dcc-system { position: fixed; top: 84px; left: 14px; z-index: 940;
  display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
  pointer-events: none; font-family: 'Consolas','SF Mono',ui-monospace,monospace; }
.sys-card { min-width: 250px; max-width: 380px; padding: 9px 16px 10px;
  background: linear-gradient(180deg, rgba(10,16,26,0.95), rgba(6,10,18,0.97));
  border: 1px solid var(--acc); border-left: 4px solid var(--acc);
  border-radius: 4px; box-shadow: 0 0 18px var(--glw), 0 4px 14px rgba(0,0,0,0.6);
  color: #dfe8f2; opacity: 0; transform: translateX(-26px);
  animation: sysIn 0.4s cubic-bezier(.16,1,.3,1) forwards; overflow: hidden; }
.sys-card.out { animation: sysOut 0.45s ease-in forwards; }
.sys-card::before { content: ''; position: absolute; inset: 0; pointer-events: none;
  background: repeating-linear-gradient(0deg, rgba(255,255,255,0.03) 0 1px, transparent 1px 3px); }
.sys-tag { font-size: 10px; letter-spacing: 3px; font-weight: bold; color: var(--acc);
  text-shadow: 0 0 8px var(--glw); }
.sys-title { font-size: 15px; font-weight: bold; margin-top: 1px; color: #fff; }
.sys-body { font-size: 12px; color: #aebccb; margin-top: 2px; line-height: 1.35; }
@keyframes sysIn  { to { opacity: 1; transform: translateX(0); } }
@keyframes sysOut { to { opacity: 0; transform: translateX(-18px); } }
/* --- the System inbox: bell + unread badge + panel ------------------------ */
#sys-bell { position: fixed; top: 14px; left: 14px; z-index: 945; width: 34px;
  height: 34px; border-radius: 7px; background: linear-gradient(180deg, rgba(10,16,26,0.92), rgba(6,10,18,0.96));
  border: 1px solid #2b3f57; color: #3fa9ff; font-size: 16px; cursor: pointer;
  display: flex; align-items: center; justify-content: center; user-select: none;
  font-family: 'Consolas',ui-monospace,monospace; }
#sys-bell:hover { border-color: #3fa9ff; }
#sys-bell .badge { position: absolute; top: -7px; right: -7px; min-width: 17px;
  height: 17px; padding: 0 4px; border-radius: 9px; background: #ff5a5a;
  color: #fff; font-size: 11px; font-weight: bold; line-height: 17px;
  text-align: center; display: none; }
#sys-bell.pulse .badge { animation: sysPulse 0.5s ease; }
@keyframes sysPulse { 0% { transform: scale(1); } 40% { transform: scale(1.45); } 100% { transform: scale(1); } }
#sys-inbox { position: fixed; top: 54px; left: 14px; z-index: 946; width: 380px;
  max-height: 62vh; overflow-y: auto; display: none; padding: 10px;
  background: linear-gradient(180deg, rgba(8,13,22,0.97), rgba(5,8,15,0.98));
  border: 1px solid #2b3f57; border-radius: 8px; box-shadow: 0 10px 30px rgba(0,0,0,0.7);
  font-family: 'Consolas',ui-monospace,monospace; }
#sys-inbox h3 { color: #3fa9ff; font-size: 11px; letter-spacing: 3px; margin: 2px 0 8px 4px; }
#sys-inbox .empty { color: #56687c; font-size: 12px; padding: 8px 4px 10px; }
.inbox-item { padding: 7px 10px 8px; margin-bottom: 6px; border-left: 3px solid var(--acc);
  background: rgba(255,255,255,0.03); border-radius: 3px; }
.inbox-item .sys-tag { font-size: 9px; }
.inbox-item .sys-title { font-size: 13px; }
.inbox-item .sys-body { font-size: 11px; }
/* Carl's inner-voice narration — bottom subtitle, distinct from the System cards */
#dcc-carl { position: fixed; bottom: 128px; left: 50%; transform: translateX(-50%);
  max-width: 660px; z-index: 935; text-align: center; pointer-events: none;
  color: #f2e4c6; font: italic 16px/1.5 Georgia, 'Times New Roman', serif;
  text-shadow: 0 2px 5px #000, 0 0 10px #000; opacity: 0; transition: opacity 0.4s; }
`;

export function initSystem() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'dcc-system';
  document.body.appendChild(root);

  // Carl's inner-voice subtitle
  const carlEl = document.createElement('div');
  carlEl.id = 'dcc-carl';
  document.body.appendChild(carlEl);
  let carlTimer = null;

  // --- inbox state -----------------------------------------------------------
  let combatCheck = null;          // () => bool, wired by carl-player
  const inbox = [];                // banked {type,title,body} newest first
  let unread = 0;
  let inboxOpen = false;

  const bell = document.createElement('div');
  bell.id = 'sys-bell';
  bell.title = 'System messages (N)';
  bell.innerHTML = '▣<span class="badge"></span>';
  document.body.appendChild(bell);
  const badge = bell.querySelector('.badge');
  const panel = document.createElement('div');
  panel.id = 'sys-inbox';
  panel.innerHTML = '<h3>SYSTEM LOG</h3><div class="list"></div>';
  document.body.appendChild(panel);
  const listEl = panel.querySelector('.list');

  function refreshBadge() {
    badge.style.display = unread > 0 ? 'block' : 'none';
    badge.textContent = unread > 9 ? '9+' : String(unread);
  }
  function renderInbox() {
    listEl.innerHTML = inbox.length ? '' : '<div class="empty">No messages. The System is disappointed in your inactivity.</div>';
    for (const m of inbox) {
      const t = TYPES[m.type] || TYPES.system;
      const it = document.createElement('div');
      it.className = 'inbox-item';
      it.style.setProperty('--acc', t.accent);
      it.style.setProperty('--glw', t.glow);
      it.innerHTML = `<div class="sys-tag">${t.tag}</div>` +
        (m.title ? `<div class="sys-title">${m.title}</div>` : '') +
        (m.body ? `<div class="sys-body">${m.body}</div>` : '');
      listEl.appendChild(it);
    }
  }
  function setInbox(open) {
    // reading is an out-of-combat luxury — the fight closes the mail
    if (open && combatCheck && combatCheck()) return;
    inboxOpen = open;
    panel.style.display = open ? 'block' : 'none';
    if (open) { renderInbox(); unread = 0; refreshBadge(); }
  }
  bell.addEventListener('click', () => setInbox(!inboxOpen));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'n' || e.key === 'N') setInbox(!inboxOpen);
    if (e.key === 'Escape' && inboxOpen) setInbox(false);
  });

  function showCard({ type, title, body, ttl }) {
    const t = TYPES[type] || TYPES.system;
    // no chime — RectoR 2026-07-24: cards arrive silently; VO carries the
    // voice moments, the slide-in carries the eye
    const card = document.createElement('div');
    card.className = 'sys-card';
    card.style.setProperty('--acc', t.accent);
    card.style.setProperty('--glw', t.glow);
    card.innerHTML =
      `<div class="sys-tag">${t.tag}</div>` +
      (title ? `<div class="sys-title">${title}</div>` : '') +
      (body ? `<div class="sys-body">${body}</div>` : '');
    root.appendChild(card);
    setTimeout(() => {
      card.classList.add('out');
      setTimeout(() => card.remove(), 500);
    }, ttl);
    while (root.children.length > 5) root.firstChild.remove();
    return card;
  }

  function notify({ type = 'system', title = '', body = '', ttl = 4200 } = {}) {
    // mid-combat, everything non-critical banks SILENTLY into the inbox —
    // just the badge ticks up. Warnings always punch through.
    if (type !== 'warning' && combatCheck && combatCheck()) {
      inbox.unshift({ type, title, body });
      if (inbox.length > 40) inbox.pop();
      unread++;
      refreshBadge();
      bell.classList.remove('pulse'); void bell.offsetWidth; bell.classList.add('pulse');
      if (inboxOpen) renderInbox();
      return null;
    }
    // messages also land in the log so nothing is ever lost
    inbox.unshift({ type, title, body });
    if (inbox.length > 40) inbox.pop();
    if (inboxOpen) renderInbox();
    return showCard({ type, title, body, ttl });
  }

  // when the fight ends with unread mail, one soft nudge (not the mail itself)
  let wasInCombat = false;
  setInterval(() => {
    const now = !!(combatCheck && combatCheck());
    if (wasInCombat && !now) {
      if (inboxOpen) renderInbox();
      if (unread > 0) showCard({ type: 'system', title: `${unread} unread System message${unread > 1 ? 's' : ''}`, body: 'Press N. The System hates being ignored.', ttl: 3600 });
    }
    if (now && inboxOpen) setInbox(false);
    wasInCombat = now;
  }, 600);

  // convenience wrappers
  const api = {
    notify,
    /** Wire the combat heuristic: () => bool. Cards defer while it's true. */
    setCombatCheck: (fn) => { combatCheck = fn; },
    /** Carl's inner-voice narration (bottom subtitle). */
    carl: (text, ttl = 5200) => {
      carlEl.textContent = text; carlEl.style.opacity = '1';
      if (carlTimer) clearTimeout(carlTimer);
      carlTimer = setTimeout(() => { carlEl.style.opacity = '0'; }, ttl);
    },
    message:     (body, title = '') => notify({ type: 'system', title, body }),
    achievement: (name, body = '') => notify({ type: 'achievement', title: name, body }),
    levelUp:     (n) => notify({ type: 'levelup', title: `You reached Level ${n}!`, body: 'Three stat points awarded.' }),
    quest:       (name, body = '') => notify({ type: 'quest', title: name, body }),
    loot:        (name, body = '') => notify({ type: 'loot', title: name, body }),
    warning:     (title, body = '') => notify({ type: 'warning', title, body }),
  };

  // --- Floor-1 intro announcements (original announcer copy) ---
  // NOT auto-fired: these used to run on setTimeout at init, which meant they
  // played OVER the Act-0 motion comic (RectoR 2026-07-24). Now exposed as
  // floorIntro() so they only fire when gameplay actually begins — the director
  // owns the intro-path barrage (after the fan-game screen), sandbox calls this.
  const intro = [
    { d: 600,   fn: () => api.message('The floor is quiet. That never lasts.', 'Entering Floor 1: The Tunnels') },
    { d: 3400,  fn: () => api.quest('Find the Stairs Down', 'Reach the next floor before the collapse timer hits zero.') },
    { d: 6600,  fn: () => api.message('Sponsors are watching. Try to make it entertaining.') },
  ];
  api.floorIntro = () => intro.forEach((s) => setTimeout(s.fn, s.d));

  return api;
}
