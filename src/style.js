import * as pc from '../lib/playcanvas.min.mjs';

// ---------------------------------------------------------------------------
// Cel/toon style pass: banded diffuse lighting, inverted-hull outlines, bloom.
// Engine: PlayCanvas v2.20.5 — uses the material.getShaderChunks() chunk API
// (verified present in the vendored build) to quantize diffuse light response.
// ---------------------------------------------------------------------------

// 3-band quantized Lambert. Overrides the stock `lightDiffuseLambertPS` chunk
// (stock body: `return max(dot(worldNormal, -lightDirNorm), 0.0);`).
// floor(ndl*3)/2 → bands at 0.0 / 0.5 / 1.0 — hard toon steps, full-bright top band.
const TOON_DIFFUSE_GLSL = `
float getLightDiffuse(vec3 worldNormal, vec3 viewDir, vec3 lightDirNorm) {
    float ndl = max(dot(worldNormal, -lightDirNorm), 0.0);
    return clamp(floor(ndl * 3.0) / 2.0, 0.0, 1.0);
}
`;

const TOON_DIFFUSE_WGSL = `
fn getLightDiffuse(worldNormal: vec3f, viewDir: vec3f, lightDirNorm: vec3f) -> f32 {
    let ndl: f32 = max(dot(worldNormal, -lightDirNorm), 0.0);
    return clamp(floor(ndl * 3.0) / 2.0, 0.0, 1.0);
}
`;

const CHUNK_VERSION = '2.20';

/** Install the toon-band lighting chunk on an existing StandardMaterial. */
export function toonify(material) {
  material.getShaderChunks(pc.SHADERLANGUAGE_GLSL).set('lightDiffuseLambertPS', TOON_DIFFUSE_GLSL);
  material.getShaderChunks(pc.SHADERLANGUAGE_WGSL).set('lightDiffuseLambertPS', TOON_DIFFUSE_WGSL);
  material.shaderChunksVersion = CHUNK_VERSION;
  material.update();
  return material;
}

/**
 * Create a StandardMaterial with 3-band toon diffuse response.
 * @param {{ color?: pc.Color, emissive?: pc.Color, emissiveIntensity?: number }} opts
 */
export function toonMaterial({ color, emissive, emissiveIntensity } = {}) {
  const m = new pc.StandardMaterial();
  if (color) m.diffuse = color;
  if (emissive) m.emissive = emissive;
  if (emissiveIntensity !== undefined) m.emissiveIntensity = emissiveIntensity;
  return toonify(m);
}

/** Apply the toon chunk to every material under an entity (e.g. a loaded GLB). */
export function toonifyEntity(entity) {
  const seen = new Set();
  for (const render of entity.findComponents('render')) {
    for (const mi of render.meshInstances) {
      if (mi.material && !seen.has(mi.material)) {
        seen.add(mi.material);
        toonify(mi.material);
      }
    }
  }
}

// Shared outline material: near-black with a slight warm tint (#140f0a),
// back faces only (inverted hull), no lighting contribution.
let _outlineMat = null;
function outlineMaterial() {
  if (!_outlineMat) {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(0, 0, 0);
    m.emissive = new pc.Color(0.078, 0.059, 0.039); // #140f0a
    m.useLighting = false;
    m.cull = pc.CULLFACE_FRONT;
    m.update();
    _outlineMat = m;
  }
  return _outlineMat;
}

/**
 * Inverted-hull outline: for each render component under `entity`, add a child
 * entity that re-renders the same meshes uniformly scaled up, front-face culled,
 * solid near-black. Uniform scale reads fine on our chunky models.
 * @param {pc.Entity} entity
 * @param {number} thickness  fractional inflation, e.g. 0.03 = 3%
 */
export function addOutline(entity, thickness = 0.03) {
  const mat = outlineMaterial();
  for (const render of entity.findComponents('render')) {
    const src = render.entity;
    const hull = new pc.Entity(src.name + '_outline');
    const meshInstances = render.meshInstances.map((mi) => {
      const omi = new pc.MeshInstance(mi.mesh, mat);
      omi.castShadow = false;
      return omi;
    });
    hull.addComponent('render', { meshInstances, castShadows: false });
    hull.render.castShadows = false;
    hull.setLocalScale(1 + thickness, 1 + thickness, 1 + thickness);
    src.addChild(hull);
  }
}

/**
 * Enable bloom via pc.CameraFrame (verified in vendored v2.20.5 build).
 * Modest intensity so only strong emissives (torch glows, embers) bloom.
 * @param {pc.Entity} camera  entity with a camera component
 */
export function enableBloom(camera) {
  const cc = camera.camera;
  const cf = new pc.CameraFrame(cc.system.app, cc);
  cf.rendering.samples = 4;
  cf.bloom.intensity = 0.04;
  cf.update();
  return cf;
}
