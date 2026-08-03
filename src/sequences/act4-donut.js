import * as pc from '../../lib/playcanvas.min.mjs';
import { shake, dashBurst, dashDust } from '../fx.js';

// ---------------------------------------------------------------------------
// ACT 4 — Princess Donut (ACT4-SPEC): the payoff. Waiting beat with the
// gear-up cards → the blob STIRS → emergence → a long beat of nothing →
// "Uh... Donut?" → SHE SPEAKS → the stat sheet punchline → the memory →
// EPISODE 1 end card. Protect the silences before she talks.
//
// Voiced now: rector_a4_sys_stats_fx (RectoR's performed System mock).
// Everything else carries text against wired ids (vo_a4_*) — files drop in
// with zero code change. Runs ~26s after Act 3 completes (the putter beat);
// window.__act4fast=true compresses waits for the headless harness.
// ---------------------------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const W = (ms) => wait(typeof window !== 'undefined' && window.__act4fast ? Math.min(ms, 900) : ms);

export async function runAct4Donut({ app, system, audio, dialogue, achievements, mordecai, donut, anchor }) {
  const M = window.__mordecai || mordecai;
  const g = (mood) => { try { if (M) M.gesture(mood); } catch (_) {} };
  const blobRef = (window.__act3 && window.__act3.blob) || null;

  // --- 1. WAITING: the gear-up, while the blob pulses ------------------------
  system.notify({ type: 'loot', title: 'Equipped: Common Fingerless Gloves', body: 'They will not stop a blade. They will look convincing while not stopping it.', ttl: 5200 });
  audio.voice('vo_a4_sys_equip'); // id wired; file pending
  await W(5600);
  system.notify({ type: 'loot', title: 'Equipped: Toad Cudgel', body: 'It is, still, a stick.', ttl: 4200 });
  await W(4600);
  dialogue.chip('carl', 'Gloves, a stick, and a cat dissolving on a table. Day one.', { expr: 'tired', vo: 'vo_a4_carl_waiting', audio });
  await W(14000); // the room breathes; the player putters

  // --- 2. THE STIR ------------------------------------------------------------
  audio.setMusic(0.1); // music out — everyone stares
  if (blobRef) {
    let t = 0;
    const wob = app.on('update', (dt) => {
      t += dt;
      const s = 1 + Math.sin(t * 14) * 0.16 * Math.min(1, t / 0.5);
      try { blobRef.setLocalScale(0.8 * s, 0.5 * (2 - s), 0.8 * s); } catch (_) {}
    });
    await W(2600);
    wob.off();
  } else {
    await W(2600);
  }

  // --- 3. EMERGENCE -------------------------------------------------------------
  const spot = blobRef ? blobRef.getPosition().clone() : anchor.getPosition().clone();
  for (let i = 0; i < 4; i++) { dashBurst(new pc.Vec3(spot.x, 0.4 + i * 0.15, spot.z)); await wait(120); }
  shake(0.12, 0.3);
  if (window.__act3 && window.__act3.restoreDonut) window.__act3.restoreDonut();
  if (donut) {
    donut.root.setPosition(spot.x, 0, spot.z);
    donut.act('sit_idle', { loop: true }); // regal from second one
  }
  dashDust(new pc.Vec3(spot.x, 0.2, spot.z));
  audio.setMusic(0.42);

  // a long beat of NOTHING. Identical cat. Still a cat.
  await W(4200);
  dialogue.chip('carl', 'Uh... Donut?', { expr: 'worried', vo: 'vo_a4_carl_uhdonut', audio });
  await W(3400);

  // --- 4. SHE SPEAKS -------------------------------------------------------------
  await dialogue.say('donut', 'Firstly, Carl: you will address me by my proper title. I am a PRINCESS, registered and pedigreed, and I did not survive dissolution to be spoken to like a housepet.', { expr: 'angry', vo: 'vo_a4_donut_first', audio });
  g('away');
  await dialogue.say('donut', 'And WHAT, precisely, is that? It looks like something I coughed up in a former life.', { expr: 'judging', vo: 'vo_a4_donut_mordecai', audio });
  g('cocky');
  await dialogue.say('mordecai', "You're partied with her. Pull her sheet. Go on. You're going to want to sit down for the charisma.", { expr: 'sly', vo: 'vo_a4_mor_explain', audio });

  // --- 5. THE STATS: the UI is the punchline ------------------------------------
  dialogue.hide();
  const sheet = document.createElement('div');
  sheet.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%) scale(0.94);z-index:965;background:linear-gradient(180deg,rgba(10,16,26,0.97),rgba(6,10,18,0.98));border:1px solid #e8b74a;border-left:5px solid #e8b74a;border-radius:6px;padding:18px 26px;color:#dfe8f2;font-family:Consolas,ui-monospace,monospace;box-shadow:0 0 30px rgba(232,183,74,0.35),0 12px 40px rgba(0,0,0,0.8);opacity:0;transition:opacity .3s,transform .3s';
  sheet.innerHTML = '<div style="font-size:10px;letter-spacing:3px;color:#e8b74a">CRAWLER SHEET</div>'
    + '<div style="font-size:19px;font-weight:bold;color:#fff;margin:3px 0 8px">PRINCESS DONUT <span style="font-size:12px;color:#9ab">— Lvl 1</span></div>'
    + '<div style="font-size:13px;line-height:1.75">STR 4 &nbsp;·&nbsp; DEX 22 &nbsp;·&nbsp; CON 8 &nbsp;·&nbsp; INT 16</div>'
    + '<div style="font-size:17px;font-weight:bold;color:#e8b74a;margin-top:4px">CHA 25</div>'
    + '<div style="font-size:11px;color:#8a97a5;margin-top:8px">Race: Cat. Class: Deposed Royalty. Disposition: Correct.</div>';
  document.body.appendChild(sheet);
  requestAnimationFrame(() => { sheet.style.opacity = '1'; sheet.style.transform = 'translate(-50%,-50%) scale(1)'; });
  await audio.voice('rector_a4_sys_stats_fx'); // RectoR's performed System mock — live
  await W(2600);
  sheet.style.opacity = '0';
  setTimeout(() => sheet.remove(), 400);

  await dialogue.say('carl', "She's smarter than me. The cat is SMARTER than me. On paper. Official paper.", { expr: 'shocked', vo: 'vo_a4_carl_stats', audio });
  await dialogue.say('donut', 'The paper is simply the first thing down here with taste.', { expr: 'smug', vo: 'vo_a4_donut_smug', audio });

  // --- 6. THE PAYOFF -------------------------------------------------------------
  await dialogue.say('donut', 'I remember the rain. And you carrying me. Your jacket smelled terrible, Carl. ...You may continue to carry me, regardless.', { expr: 'sparkle', vo: 'vo_a4_donut_memory', audio });
  await dialogue.say('carl', "Okay, Princess. New plan, same as the old plan: we don't die. Both of us.", { expr: 'serious', vo: 'vo_a4_carl_team', audio });
  dialogue.hide();
  system.notify({ type: 'achievement', title: 'Royal Bodyguard', body: 'You work for her now. You always did.', ttl: 6000 });
  if (achievements) { try { achievements.unlock('royal_bodyguard', { silent: true }); } catch (_) {} }
  await W(3200);

  // --- 7. EPISODE 1 END CARD -------------------------------------------------------
  const card = document.createElement('div');
  card.style.cssText = 'position:fixed;inset:0;z-index:990;background:#050403;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0;transition:opacity 1.1s;font-family:Georgia,serif;text-align:center';
  card.innerHTML = '<div style="font-size:13px;letter-spacing:6px;color:#8a5a48">DUNGEON CRAWLER CARL — A FAN GAME</div>'
    + '<div style="font-size:44px;color:#e8b74a;margin:18px 0 6px;text-shadow:0 0 30px rgba(232,183,74,0.4)">THE ROYAL COURT<br>OF PRINCESS DONUT</div>'
    + '<div style="font-size:15px;color:#c8bda9;margin-top:10px;font-style:italic">Episode 1</div>'
    + '<div style="font-size:12px;color:#56687c;margin-top:34px;font-family:Consolas,monospace">Sponsored by BORANT. Borant: it was like this when we got here.</div>'
    + '<div style="font-size:11px;color:#3c4a58;margin-top:44px;font-family:Consolas,monospace;letter-spacing:2px">CLICK TO KEEP CRAWLING</div>';
  document.body.appendChild(card);
  system.notify({ type: 'announcer', title: 'A TALKING CAT! I am OBSESSED.', body: 'Same time tomorrow: things get so, so much worse!', ttl: 7000 });
  audio.voice('vo_a4_ann_outro'); // id wired; file pending
  audio.play('stinger_boss', { vol: 0.7 });
  requestAnimationFrame(() => { card.style.opacity = '1'; });
  await new Promise((resolve) => {
    const done = () => { card.removeEventListener('pointerdown', done); resolve(); };
    card.addEventListener('pointerdown', done);
    setTimeout(done, typeof window !== 'undefined' && window.__act4fast ? 2500 : 30000); // auto-release eventually
  });
  card.style.opacity = '0';
  setTimeout(() => card.remove(), 1200);
  if (donut) donut.release(); // the Princess deigns to follow

  if (typeof window !== 'undefined') window.__act4 = { done: true };
  console.log('ACT4: complete — EPISODE 1 END');
}
