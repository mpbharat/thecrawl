import * as pc from '../lib/playcanvas.min.mjs';
import { toonifyEntity } from './style.js';

// ---------------------------------------------------------------------------
// Mordecai — Tutorial Guild NPC (mordecai_rigged.glb, 17 dialogue-acting
// clips). No locomotion yet: he holds his spot, loops weight_shift as idle,
// throws an ambient glance now and then, and exposes gesture(mood) for the
// dialogue/director systems to act out lines (clip per line mood).
// ---------------------------------------------------------------------------

const IDLE = 'weight_shift';
const AMBIENT = ['look_away_gesture', 'relieved_sigh', 'acknowledging'];
const MOODS = {
  talk: 'talking', yes: 'head_nod_yes', no: 'shaking_head_no',
  nod: 'lengthy_head_nod', hardnod: 'hard_head_nod', sarcasm: 'sarcastic_head_nod',
  angry: 'angry_gesture', dismiss: 'dismissing_gesture', happy: 'happy_hand_gesture',
  cocky: 'being_cocky', sigh: 'relieved_sigh', annoyed: 'annoyed_head_shake',
  doubt: 'thoughtful_head_shake', away: 'look_away_gesture',
};

export function createMordecai(app, { x, z, ry = 0, height = 1.3 }) {
  const wrapper = new pc.Entity('mordecai');
  wrapper.setPosition(x, 0, z);
  wrapper.setEulerAngles(0, ry, 0);
  app.root.addChild(wrapper);

  let model = null;
  const anims = {};
  let ready = false, clip = null, oneShot = false, age = 0, groundAt = -1;
  let ambientT = 6 + Math.random() * 5;

  app.assets.loadFromUrl('assets/models/mordecai_rigged.glb', 'container', (err, asset) => {
    if (err) { console.error('[mordecai] load failed:', err); return; }
    model = asset.resource.instantiateRenderEntity();
    wrapper.addChild(model);
    model.addComponent('anim', { activate: true });
    for (const a of asset.resource.animations || []) anims[a.resource.name] = a.resource;
    toonifyEntity(model);
    console.log('MORDECAI: loaded, clips=' + Object.keys(anims).length);
  });

  function measure() {
    const mis = [];
    model.findComponents('render').forEach((r) => r.meshInstances.forEach((m) => mis.push(m)));
    if (!mis.length) return null;
    const bb = mis[0].aabb.clone();
    for (let i = 1; i < mis.length; i++) bb.add(mis[i].aabb);
    return bb;
  }
  function ground() {
    const bb = measure();
    if (!bb) return;
    const lp = model.getLocalPosition();
    model.setLocalPosition(lp.x, lp.y - (bb.center.y - bb.halfExtents.y), lp.z);
  }
  function setClip(name, loop = true) {
    if (!anims[name]) return false;
    model.anim.assignAnimation('P', anims[name], undefined, 1, loop);
    model.anim.baseLayer.play('P');
    clip = name;
    oneShot = !loop;
    return true;
  }

  app.on('update', (dt) => {
    age += dt;
    if (!ready) {
      if (!model || !Object.keys(anims).length) return;
      const bb = measure();
      if (!bb || bb.halfExtents.y * 2 < 0.001) return;
      const s = height / (bb.halfExtents.y * 2);
      model.setLocalScale(s, s, s);
      ground();
      setClip(IDLE);
      groundAt = age + 0.5; // pose shifts the AABB once the clip starts
      ready = true;
      console.log('MORDECAI: in the guild');
      return;
    }
    if (groundAt > 0 && age >= groundAt) { ground(); groundAt = -1; }
    // one-shot gesture finished → settle back into the idle shuffle
    if (oneShot && model.anim.baseLayer.activeStateProgress >= 0.98) setClip(IDLE);
    // ambient acting so he never reads as a statue
    if (!oneShot) {
      ambientT -= dt;
      if (ambientT <= 0) {
        ambientT = 7 + Math.random() * 6;
        setClip(AMBIENT[Math.floor(Math.random() * AMBIENT.length)], false);
      }
    }
  });

  const api = {
    entity: wrapper,
    isReady: () => ready,
    getClip: () => clip,
    /** Act a line mood ('talk','yes','no','angry','dismiss','happy','cocky',
     *  'sigh','annoyed','doubt','away','nod','sarcasm') or a raw clip name. */
    gesture: (mood) => ready && setClip(MOODS[mood] || mood, false),
    /** Loop the talking clip while a dialogue line types out; call idle() after. */
    talk: () => ready && setClip('talking', true),
    idle: () => ready && setClip(IDLE),
  };
  if (typeof window !== 'undefined') window.__mordecai = api;
  return api;
}
