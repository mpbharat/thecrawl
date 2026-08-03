// ---------------------------------------------------------------------------
// Audio — a small Web Audio manager. Low-latency, overlapping SFX on a sfx bus
// plus one looping music bus. Sounds are AAC (.m4a) in assets/audio/, converted
// from the source library (dungeon-crawl FX + 400-pack). Autoplay policy: the
// AudioContext is unlocked on the first user gesture, then the music starts.
// ---------------------------------------------------------------------------

const MANIFEST = {
  music_dungeon: 'assets/audio/music_dungeon.m4a',
  stinger_poi:   'assets/audio/stinger_poi.m4a',
  stinger_boss:  'assets/audio/stinger_boss.m4a',
  notify:        'assets/audio/notify.m4a',
  hit_melee:     'assets/audio/hit_melee.m4a',
  skill_blade:   'assets/audio/skill_blade.m4a',
  skill_stomp:   'assets/audio/skill_stomp.m4a',
  explode:       'assets/audio/explode.m4a',
  slam_boom:     'assets/audio/slam_boom.m4a',          // synthesized bomb (kept for gameplay use)
  cine_boom:     'assets/audio/cine_boom.m4a',           // Act-0 comic: RectoR's cinematic boom track (boom at 2.000s)
  cine_suspense: 'assets/audio/cine_suspense.m4a',       // Act-0 comic: ominous opening bed (clipped, fades out)
  dozer_engine:  'assets/audio/dozer_engine_loop.m4a',  // seamless diesel idle loop
  dozer_horn:    'assets/audio/dozer_horn.m4a',
  dozer_crush:   'assets/audio/dozer_crush.m4a',
  enemy_death:   'assets/audio/enemy_death.m4a',
  hurt:          'assets/audio/hurt.m4a',
  faint:         'assets/audio/faint.m4a',
  ui_open:       'assets/audio/ui_open.m4a',
  ui_close:      'assets/audio/ui_close.m4a',
  coin:          'assets/audio/coin.m4a',
  // distant goblin chatter, pre-muffled — ambient one-shots, not VO-bus lines
  gob_amb1:      'assets/audio/vo/vo_a1_gob_amb1.m4a',
  gob_amb2:      'assets/audio/vo/vo_a1_gob_amb2.m4a',
  gob_amb3:      'assets/audio/vo/vo_a1_gob_amb3.m4a',
  // dozer rider taunts — sfx bus so they yell OVER the engine bed (Harry note)
  gob_ride1:     'assets/audio/vo/vo_a2_gob_ride1.m4a',
  gob_ride2:     'assets/audio/vo/vo_a2_gob_ride2.m4a',
};

export function initAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return { play() {}, playMusic() {}, voice: async () => {}, stopVoice() {}, loadBarks: async () => {}, bark() {}, ready: false };
  const ctx = new Ctx();
  const master = ctx.createGain(); master.gain.value = 0.85; master.connect(ctx.destination);
  const musicBus = ctx.createGain(); musicBus.gain.value = 0.42; musicBus.connect(master);
  const sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  const voBus = ctx.createGain(); voBus.gain.value = 1.0; voBus.connect(master);

  const buffers = {};
  Object.entries(MANIFEST).forEach(([name, url]) => {
    fetch(url).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a))
      .then((buf) => { buffers[name] = buf; })
      .catch((e) => console.warn('[audio] load failed', name, e));
  });

  // simple per-sound throttle so rapid repeats don't stack into a wall of noise
  const lastPlay = {};
  function play(name, { vol = 1, rate = 1, throttle = 40 } = {}) {
    const buf = buffers[name];
    if (!buf || ctx.state !== 'running') return;
    const now = ctx.currentTime * 1000;
    if (lastPlay[name] && now - lastPlay[name] < throttle) return;
    lastPlay[name] = now;
    const src = ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12); // slight pitch variation
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(sfxBus); src.start();
    return src;
  }

  let musicSrc = null;
  function playMusic(name = 'music_dungeon') {
    if (musicSrc || ctx.state !== 'running') return;
    const buf = buffers[name];
    if (!buf) { setTimeout(() => playMusic(name), 400); return; } // wait for load
    musicSrc = ctx.createBufferSource(); musicSrc.buffer = buf; musicSrc.loop = true;
    musicSrc.connect(musicBus); musicSrc.start();
  }

  function unlock() {
    if (ctx.state !== 'running') ctx.resume();
    playMusic('music_dungeon');
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  }
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  // --- voice-over bus -------------------------------------------------------
  // voice('vo_act0_01') plays assets/audio/vo/vo_act0_01.m4a on the VO bus,
  // ducks the music while speaking, and resolves when the line ends. While VO
  // files don't exist yet (recording pending), missing lines resolve after a
  // placeholder beat so cinematic timing still works end-to-end.
  const voCache = {};
  let voSrc = null;
  function duckMusic(down) {
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t);
    musicBus.gain.linearRampToValueAtTime(down ? 0.14 : 0.42, t + 0.35);
  }
  async function voice(name, { placeholderSec = 2.2 } = {}) {
    if (ctx.state !== 'running') return;
    if (voSrc) { try { voSrc.stop(); } catch (_) {} voSrc = null; }
    if (!(name in voCache)) {
      try {
        const resp = await fetch(`assets/audio/vo/${name}.m4a`);
        if (!resp.ok) throw new Error(String(resp.status));
        voCache[name] = await ctx.decodeAudioData(await resp.arrayBuffer());
      } catch (_) { voCache[name] = null; }
    }
    const buf = voCache[name];
    if (!buf) { // line not recorded yet — hold the beat so pacing survives
      await new Promise((r) => setTimeout(r, placeholderSec * 1000));
      return;
    }
    duckMusic(true);
    await new Promise((resolve) => {
      voSrc = ctx.createBufferSource(); voSrc.buffer = buf;
      voSrc.connect(voBus);
      voSrc.onended = () => { voSrc = null; duckMusic(false); resolve(); };
      voSrc.start();
    });
  }
  function stopVoice() { if (voSrc) { try { voSrc.stop(); } catch (_) {} voSrc = null; } duckMusic(false); }

  // --- cinematic music channel (Act-0 comic beds) ----------------------------
  // playCine(name, {vol, loopStart, loopEnd}) → {stop(fadeSeconds)}.
  // loopStart/loopEnd (seconds) let a track play its head ONCE (e.g. the boom
  // at 2.000s) then loop a tail region seamlessly as an ambient bed.
  const cineBus = ctx.createGain(); cineBus.gain.value = 1.0; cineBus.connect(master);
  function playCine(name, { vol = 0.85, loopStart = 0, loopEnd = 0 } = {}) {
    if (ctx.state !== 'running' || !buffers[name]) {
      console.warn('[audio] playCine BAILED:', name, 'ctx=' + ctx.state, 'buffer=' + !!buffers[name]);
      return { stop() {} };
    }
    console.log('[audio] cine start:', name);
    const g = ctx.createGain(); g.gain.value = vol; g.connect(cineBus);
    const src = ctx.createBufferSource(); src.buffer = buffers[name];
    if (loopEnd > loopStart) { src.loop = true; src.loopStart = loopStart; src.loopEnd = loopEnd; }
    src.connect(g); src.start();
    let stopped = false;
    return {
      duration: buffers[name].duration,
      /** Ramp this track's volume (ducking under an overlay, then back). */
      setVol(v, ramp = 0.3) {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(v, t + ramp);
      },
      stop(fade = 0.4) {
        if (stopped) return; stopped = true;
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(0, t + fade);
        try { src.stop(t + fade + 0.05); } catch (_) {}
      },
    };
  }

  // --- combat barks -----------------------------------------------------------
  // Short vocal reactions (Ian Lampert / Super Dialogue Audio Pack, CC BY 4.0).
  // A manifest defines pools of interchangeable takes with a chance gate;
  // bark('hurt') rolls the gate, picks a non-repeating take, and won't talk
  // over itself. Doctrine: barks = Ian, scripted lines = designed Carl voice.
  const barkBus = ctx.createGain(); barkBus.gain.value = 0.8; barkBus.connect(master);
  let barks = null;
  const barkBuf = {};
  const barkLast = {};
  let barkBusyUntil = 0;
  async function loadBarks(manifestUrl) {
    try {
      const m = await (await fetch(manifestUrl)).json();
      barks = { base: manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1), pools: m.pools };
      console.log('AUDIO: barks loaded (' + Object.keys(m.pools).join(', ') + ')');
    } catch (e) { console.warn('[audio] bark manifest failed', e); }
  }
  async function bark(pool, { force = false, vol = 0.9 } = {}) {
    if (!barks || ctx.state !== 'running') return;
    const p = barks.pools[pool];
    if (!p || !p.files.length) return;
    if (!force && Math.random() > (p.chance ?? 1)) return;
    if (ctx.currentTime < barkBusyUntil) return; // one voice, one throat
    let i = Math.floor(Math.random() * p.files.length);
    if (p.files.length > 1 && i === barkLast[pool]) i = (i + 1) % p.files.length;
    barkLast[pool] = i;
    const name = p.files[i];
    if (!(name in barkBuf)) {
      try {
        const resp = await fetch(`${barks.base}${name}.m4a`);
        barkBuf[name] = await ctx.decodeAudioData(await resp.arrayBuffer());
      } catch (_) { barkBuf[name] = null; }
    }
    const buf = barkBuf[name];
    if (!buf) return;
    barkBusyUntil = ctx.currentTime + buf.duration * 0.8; // slight overlap allowed at tails
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(barkBus); src.start();
  }

  return {
    play, playMusic, playCine, voice, stopVoice, loadBarks, bark, ready: true, ctx,
    setMaster: (v) => { master.gain.value = v; },
    setMusic:  (v) => { musicBus.gain.value = v; },
  };
}
