import * as pc from '../lib/playcanvas.min.mjs';
import { toonify } from './style.js';

// ---------------------------------------------------------------------------
// Equipment — attach item meshes to a rigged crawler's skeleton bones (sockets).
// This is how a crawler wears looted gear (Carl's bandanna/gauntlet, Donut's tiara)
// WITHOUT regenerating the body: each item is its own mesh parented to a bone, so
// it follows the animation. Crawler-only — NPCs/enemies keep gear baked in.
//
// Note: Mixamo skeletons are in cm scale then the model is scaled up ~100x, so a
// bone's world scale is ~100. Item `scale` is in the bone's local space — small
// numbers (~0.005–0.02) map to sensible world sizes. Per-item offset/rotation/scale
// is a visual calibration pass; this module is the plumbing.
// ---------------------------------------------------------------------------

export function initEquipment(app) {
  const equipped = {}; // slot -> item entity

  /**
   * @param char  a rigged character entity (has a mixamorig:* skeleton)
   * @param opts  { url, bone, slot, offset:[x,y,z], euler:[x,y,z], scale }
   */
  function equip(char, { url, bone, slot, offset = [0, 0, 0], euler = [0, 0, 0], scale = 1 } = {}) {
    const b = char.findByName(bone);
    if (!b) { console.warn('[equip] bone not found:', bone); return; }
    app.assets.loadFromUrl(url, 'container', (err, asset) => {
      if (err) { console.error('[equip] load failed:', url, err); return; }
      if (slot && equipped[slot]) { equipped[slot].destroy(); }
      const item = asset.resource.instantiateRenderEntity();
      item.setLocalPosition(offset[0], offset[1], offset[2]);
      item.setLocalEulerAngles(euler[0], euler[1], euler[2]);
      item.setLocalScale(scale, scale, scale);
      b.addChild(item);
      const seen = new Set();
      item.findComponents('render').forEach((r) => r.meshInstances.forEach((mi) => {
        if (mi.material && !seen.has(mi.material)) { seen.add(mi.material); toonify(mi.material); }
      }));
      if (slot) equipped[slot] = item;
      console.log('[equip]', slot || url.split('/').pop(), '-> bone', bone);
    });
  }

  function unequip(slot) {
    if (equipped[slot]) { equipped[slot].destroy(); delete equipped[slot]; }
  }

  return { equip, unequip, equipped, isEquipped: (slot) => !!equipped[slot] };
}
