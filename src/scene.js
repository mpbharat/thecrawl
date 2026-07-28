import * as pc from '../lib/playcanvas.min.mjs';
import { toonMaterial, addOutline } from './style.js';

// Hunting Grounds — jungle-at-dusk palette
export const PALETTE = {
  ground:    new pc.Color(0.10, 0.13, 0.08), // dark moss-stone #1a2114
  wall:      new pc.Color(0.13, 0.17, 0.10), // shadowed stone #213319  // deep green-gray
  pillar:    new pc.Color(0.17, 0.22, 0.12), // mossy pillar #2b381e
  crate:     new pc.Color(0.22, 0.17, 0.10), // worn wood #38291a
  bone:      new pc.Color(0.85, 0.82, 0.72), // bone accent #d9d1b8
  ember:     new pc.Color(0.90, 0.35, 0.08), // ember orange #e65914
  torchGlow: new pc.Color(0.10, 0.70, 0.20), // green torch glow #19b333
};

/**
 * Build the Floor-6 "Hunting Grounds" room.
 * @param {pc.Application} app
 * @returns {{ ground: pc.Entity, props: pc.Entity[] }}
 */
export function buildRoom(app) {
  const root = app.root;

  // -- Materials (cel-shaded: 3-band toon diffuse) --
  const groundMat = toonMaterial({ color: PALETTE.ground });
  const wallMat   = toonMaterial({ color: PALETTE.wall });
  const pillarMat = toonMaterial({ color: PALETTE.pillar });
  const crateMat  = toonMaterial({ color: PALETTE.crate });

  // -- Ground (24x24) --
  const ground = new pc.Entity('ground');
  ground.addComponent('render', { type: 'plane' });
  ground.setLocalScale(24, 1, 24);
  ground.setPosition(0, 0, 0);
  ground.render.meshInstances[0].material = groundMat;
  root.addChild(ground);

  // -- Perimeter walls (h=3) --
  const WALL_H = 3;
  const wallDefs = [
    { name: 'wall_back',  pos: [0,         WALL_H / 2, -12], scale: [24, WALL_H, 0.5] },
    { name: 'wall_front', pos: [0,         WALL_H / 2,  12], scale: [24, WALL_H, 0.5] },
    { name: 'wall_left',  pos: [-12, WALL_H / 2,  0], scale: [0.5, WALL_H, 24] },
    { name: 'wall_right', pos: [ 12, WALL_H / 2,  0], scale: [0.5, WALL_H, 24] },
  ];
  for (const d of wallDefs) {
    const e = new pc.Entity(d.name);
    e.addComponent('render', { type: 'box' });
    e.setPosition(...d.pos);
    e.setLocalScale(...d.scale);
    e.render.meshInstances[0].material = wallMat;
    root.addChild(e);
  }

  // -- Props: 4 corner pillars + 4 scattered crates --
  const props = [];
  const propDefs = [
    // corner pillars
    { name: 'pillar_bl', pos: [-8,   1.2, -8],  scale: [1.5, 2.4, 1.5], mat: pillarMat },
    { name: 'pillar_br', pos: [ 8,   1.2, -8],  scale: [1.5, 2.4, 1.5], mat: pillarMat },
    { name: 'pillar_fl', pos: [-8,   1.2,  8],  scale: [1.5, 2.4, 1.5], mat: pillarMat },
    { name: 'pillar_fr', pos: [ 8,   1.2,  8],  scale: [1.5, 2.4, 1.5], mat: pillarMat },
    // scattered crates
    { name: 'crate_a',   pos: [-5,   0.5, -3.5], scale: [2.0, 1.0, 1.5], mat: crateMat },
    { name: 'crate_b',   pos: [ 6,   0.5,  4.0], scale: [1.5, 1.0, 2.0], mat: crateMat },
    { name: 'crate_c',   pos: [-3,   0.5,  7.0], scale: [1.2, 1.0, 1.2], mat: crateMat },
    { name: 'crate_d',   pos: [ 3.5, 0.75,-6.0], scale: [1.0, 1.5, 1.0], mat: crateMat },
  ];
  for (const d of propDefs) {
    const e = new pc.Entity(d.name);
    e.addComponent('render', { type: 'box' });
    e.setPosition(...d.pos);
    e.setLocalScale(...d.scale);
    e.render.meshInstances[0].material = d.mat;
    root.addChild(e);
    props.push(e);
    // Bold ink outline on the pillars (hero props)
    if (d.name.startsWith('pillar')) addOutline(e, 0.04);
  }

  // -- Lighting --

  // Ambient: dim bluish (moonless jungle canopy) — raised for readability
  app.scene.ambientLight = new pc.Color(0.07, 0.09, 0.13);

  // Key light: warm directional (setting sun through canopy), cast shadows
  const keyLight = new pc.Entity('keyLight');
  keyLight.addComponent('light', {
    type: 'directional',
    color: new pc.Color(0.85, 0.68, 0.38),
    intensity: 0.7,
    castShadows: true,
    shadowBias: 0.05,
  });
  keyLight.setEulerAngles(50, 30, 0);
  root.addChild(keyLight);

  // 2 green point lights near back-corner pillars (torch glow)
  const torchDefs = [
    { name: 'torch_l', pos: [-7.5, 2.8, -7.5] },
    { name: 'torch_r', pos: [  7.5, 2.8, -7.5] },
  ];
  for (const d of torchDefs) {
    const e = new pc.Entity(d.name);
    e.addComponent('light', {
      type: 'point',
      color: new pc.Color(0.10, 0.75, 0.20),
      intensity: 1.2,
      range: 11,
      castShadows: false,
    });
    e.setPosition(...d.pos);
    root.addChild(e);

    // Emissive torch-flame orb so the glow reads (and feeds bloom)
    const orb = new pc.Entity(d.name + '_glow');
    orb.addComponent('render', { type: 'sphere', castShadows: false });
    orb.setLocalScale(0.35, 0.5, 0.35);
    orb.setPosition(d.pos[0], d.pos[1], d.pos[2]);
    orb.render.meshInstances[0].material = toonMaterial({
      color: new pc.Color(0, 0, 0),
      emissive: PALETTE.torchGlow,
      emissiveIntensity: 4,
    });
    root.addChild(orb);
  }

  // Third light: ember-orange fill near the front so the front half is readable
  const ember = new pc.Entity('ember_front');
  ember.addComponent('light', {
    type: 'point',
    color: PALETTE.ember,
    intensity: 1.0,
    range: 12,
    castShadows: false,
  });
  ember.setPosition(-2, 1.6, 8.5);
  root.addChild(ember);

  // Skull-ish emissive accent under the ember light (bone dome + ember eyes)
  const skull = new pc.Entity('skull_accent');
  skull.addComponent('render', { type: 'sphere', castShadows: false });
  skull.setLocalScale(0.55, 0.45, 0.55);
  skull.setPosition(-2, 0.25, 8.5);
  skull.render.meshInstances[0].material = toonMaterial({
    color: PALETTE.bone,
    emissive: PALETTE.ember,
    emissiveIntensity: 1.6,
  });
  root.addChild(skull);

  return { ground, props };
}
