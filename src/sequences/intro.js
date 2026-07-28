// ---------------------------------------------------------------------------
// SLICE-01 · Act 0 + Act 1 — the cold open and the achievement barrage.
//
// Act 0 is a Borant-broadcast motion comic (Bharat's panel art + VO drop into
// assets/cine/act0_XX.png and assets/audio/vo/vo_act0_XX.m4a — until then,
// labeled placeholders and subtitle timing carry the scene).
// Act 1 runs in-engine: the game-show host discovers Carl and buries him in
// achievements.
//
// VOICE RULES (this is the product):
//   Syndicate AI  — dry bureaucratic menace. Never jokes. Is hilarious anyway.
//   Game-show AI  — cheerful cruelty. Loves the audience, feeds on misery.
//   Carl          — tired, dry, done with everything, keeps going anyway.
// All copy is original in-voice writing, never book text.
// ---------------------------------------------------------------------------

// Act 0 cold open — 6 curated Gemini panels (assets/cine/act0_01..06, sparkle
// watermarks healed). VO slotted one line per panel; the SLAM is a wordless
// impact beat. Panel durations track their VO length (noted inline).
export const ACT0_PANELS = [
  {
    img: 'assets/cine/act0_01.jpg',                 // snowy street, the last quiet minute
    placeholder: 'A frozen street. 2:13 AM.',
    vo: 'vo_act0_02',
    voSub: 'All I had to do was grab the cat. Grab the cat, get back inside. That was the whole plan.',
    chyron: 'ARCHIVAL FOOTAGE — EARTH · 141 SECONDS BEFORE ACQUISITION',
    from: { x: 2, y: 1, s: 1.05 }, to: { x: -2, y: -1, s: 1.12 }, dur: 7.5, hold: 2.4, // VO 5.8s
  },
  {
    img: 'assets/cine/act0_02.jpg',                 // the city crushed flat — silent impact
    placeholder: 'The city — crushed flat in a single frame.',
    boom: { text: 'SLAM.', at: 0.3, size: 10 },
    flash: true, sfx: 'explode', sfxVol: 1,
    from: { x: 0, y: 0, s: 1.18 }, to: { x: 0, y: 0, s: 1.04 }, dur: 4, hold: 2.8,
  },
  {
    img: 'assets/cine/act0_03.jpg',                 // aftermath, lone figure in the ruins
    placeholder: 'Aftermath. Nothing else left standing.',
    vo: 'vo_act0_04',
    voSub: 'Every building. Every car. Everyone. Gone between one breath and the next.',
    from: { x: -3, y: 0, s: 1.08 }, to: { x: 3, y: 0, s: 1.12 }, dur: 8, hold: 2.6, // VO 6.9s
  },
  {
    img: 'assets/cine/act0_04.jpg',                 // Syndicate broadcast text over the sky
    placeholder: 'Text hangs in the freezing air.',
    vo: 'vo_act0_05',
    voSub: 'Attention, surviving humans. Per Syndicate Reclamation Statute 543-C, your planet’s mineral rights have transferred to the Borant Corporation. Compensation for displaced residents is available underground.',
    chyron: 'SYNDICATE RECLAMATION BROADCAST · ALL BANDS',
    from: { x: 0, y: 0, s: 1.02 }, to: { x: 0, y: 0, s: 1.1 }, dur: 14, hold: 1.0, // VO 13.1s
  },
  {
    img: 'assets/cine/act0_05.jpg',                 // the column of light — the dungeon opens
    placeholder: 'A column of light erupts from a hole in the world.',
    vo: 'vo_act0_06',
    voSub: 'The World Dungeon opens in eighteen seconds. Entry is voluntary. Remaining on the surface is also voluntary. Please note: the surface is no longer heated.',
    chyron: '150,000 ENTRANCES · OPEN FOR ONE (1) HOUR',
    from: { x: 0, y: 3, s: 1.05 }, to: { x: 0, y: -3, s: 1.14 }, dur: 12.5, hold: 1.0, // VO 12.1s
  },
  {
    img: 'assets/cine/act0_06.jpg',                 // the great doors — Carl steps into the light
    placeholder: 'Iron doors, thirty feet tall, carved with fish-demons.',
    vo: 'vo_act0_08',
    voSub: 'The Syndicate thanks you for your cooperation — and reminds you that everything from this point forward is content.',
    from: { x: 0, y: -2, s: 1.03 }, to: { x: 0, y: 1, s: 1.12 }, dur: 7, hold: 1.4, // VO 6.0s
  },
];

// --- title card (DOM, code-rendered so it stays crisp) -----------------------
function showTitleCard() {
  const el = document.createElement('div');
  el.id = 'dcc-title';
  el.innerHTML = `
    <div class="t1">DUNGEON CRAWLER</div>
    <div class="t2">CARL</div>
    <div class="t3">A FAN GAME · SEASON 1 · PRESENTED BY THE BORANT CORPORATION</div>
    <div class="t4">▸ PRESS ENTER TO CRAWL</div>`;
  el.style.cssText = 'position:fixed;inset:0;z-index:975;background:#000;display:flex;' +
    'flex-direction:column;align-items:center;justify-content:center;gap:6px;opacity:0;' +
    'transition:opacity 1s ease;font-family:Impact,\'Arial Black\',sans-serif;';
  const st = document.createElement('style');
  st.textContent = `
    #dcc-title .t1 { color:#b8c4d0; font-size:2.2rem; letter-spacing:14px; }
    #dcc-title .t2 { color:#e8352a; font-size:7rem; letter-spacing:30px; margin-left:30px;
      text-shadow:0 0 34px rgba(232,53,42,0.5); }
    #dcc-title .t3 { color:#5a6672; font-size:0.7rem; letter-spacing:4px; margin-top:26px;
      font-family:'Trebuchet MS',sans-serif; }
    #dcc-title .t4 { color:#9aa7b5; font-size:0.9rem; letter-spacing:5px; margin-top:48px;
      font-family:'Trebuchet MS',sans-serif; animation:dccTitleBlink 1.4s ease-in-out infinite; }
    @keyframes dccTitleBlink { 50% { opacity:0.25; } }`;
  document.head.appendChild(st);
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; });
  return {
    hide: () => new Promise((r) => {
      el.style.opacity = '0';
      setTimeout(() => { el.remove(); st.remove(); r(); }, 1000);
    }),
  };
}

// --- the sequence ------------------------------------------------------------
export async function introSequence(d) {
  const { achievements, audio } = d.ctx;

  // ACT 0 — the broadcast cold open
  await d.fade(1, 0);                       // start on black
  await d.panels(ACT0_PANELS, { broadcast: true });

  // Fan-game title screen — HOLD here until the player presses Enter (or clicks).
  // The comic played with its own VO only; the GAME audio queue below (System
  // announcements + the achievement barrage) begins ONLY after this gate, so
  // nothing from Act 1 bleeds under the Act-0 cold open. (RectoR 2026-07-24.)
  if (!d.skipped) {
    const title = showTitleCard();
    d.sfx('stinger_boss', { vol: 0.9 });
    await d.waitInput();
    await title.hide();
  }

  // ACT 1 — in-engine: the game-show host finds its new favorite chew toy
  d.cam(null, 1.7, 0);                      // start wide…
  await d.fade(0, 1.2);                     // reveal the dungeon
  d.cam(null, 1, 5);                        // …and drift in close over 5s
  d.ctx.startAct1?.();                      // NOW kick the Act-1 audio flow (announcer → …)
  d.card('system', 'Welcome, Crawler!', 'Say hello to Floor One. It has been SO looking forward to meeting you.');
  await d.wait(2.6);
  d.innerVoice('Warm. Bright. Deep underground. Every single part of that math was wrong.');
  await d.wait(2.4);

  // The barrage — queue timing lives in achievements.js (1.25s comic spacing).
  // On skip we still fire the unlocks (state must not diverge) but don't await:
  // the cards play out over the first seconds of gameplay instead.
  if (achievements) {
    achievements.unlock('crazy_cat_lady');
    achievements.unlock('no_pants');
    achievements.unlock('unarmed');
    achievements.unlock('empty_pockets');
    const last = achievements.unlock('loner'); // "Reward: None! Haha."
    if (!d.skipped) { await last; await d.wait(1.4); }
  }

  d.card('warning', 'Survival Forecast', 'Our analysts give you three days. The optimists give you four. The audience is betting on two.');
  await d.wait(3.0);
  d.card('quest', 'Find the Stairs Down', 'Descend before this floor collapses. The floor is very much going to collapse.');
  await d.wait(1.2);
  d.innerVoice('Okay, Carl. Pants first. Then the apocalypse.');
  if (audio) audio.playMusic('music_dungeon');
}
