// ---------------------------------------------------------------------------
// Game HUD — Dota 2-style bottom bar for the DCC mini game.
// Left: minimap (live Carl dot). Center: portrait + level, DCC stat block,
// HP/mana bars, ability row (W/E/R/T with hob-lobber stock badge on R),
// 6 item slots. Right: gold. Pure DOM overlay, no engine coupling.
//
// All numeric values here are DISPLAY PLACEHOLDERS until real game systems
// (damage, XP, economy) exist. Canon checked against the knowledge base:
// hob-lobber (Carl's grenade), Strength/Dexterity/Constitution/Intelligence/
// Charisma stats, gold coins currency.
// ---------------------------------------------------------------------------

const DEFAULTS = {
  level: 25,
  hp:   445, hpMax:   445,
  mana:  95, manaMax: 190,
  gold: 4141,
  ammo: 6, // hob-lobber stock
  stats: { STR: 24, DEX: 21, CON: 26, INT: 15, CHA: 18 },
};

// Ability names are canon, verified in the knowledge base:
// Talon Strike (gauntlet skill, chance to cast Eviscerate at level 15),
// Smush (Carl's level-3 stomp skill, gained with Foot Soldier),
// Protective Shell (his defensive spell — long cooldown, costs mana).
// A = manual melee attack (Pugilism / Unarmed Combat mixture); auto vs
// enemies once enemies exist.
const SKILLS = [
  { key: 'W', img: 'gauntlet', name: 'Talon Strike', tip: {
    type: 'ACTIVE', desc: 'Carl rakes the enchanted gauntlet across a target, talons tearing deep. Draws blood on a hit.',
    stats: [['COOLDOWN', '6s'], ['MANA', '40'], ['DAMAGE', '55 / 80 / 110'], ['BLEED', '8/s for 3s']],
    flavor: 'The gauntlet remembers every throat it has opened.' } },
  { key: 'E', img: 'leather_boots', name: 'Smush', tip: {
    type: 'ACTIVE', desc: 'Carl stomps down with everything he has, cracking the floor and everything small enough to be under it.',
    stats: [['COOLDOWN', '9s'], ['MANA', '30'], ['DAMAGE', '70 / 120 / 180'], ['RADIUS', '2.5m'], ['STUN', '0.75s']],
    flavor: 'Foot Soldier: perk unlocked the first time he squished something that begged.' } },
  { key: 'R', img: 'jug_o_boom', name: 'Jug O’Boom', ammo: true, tip: {
    type: 'ACTIVE', desc: 'Hurl a jug of overproof moonshine. Shatters into a fireball on impact. Costs one jug.',
    stats: [['COOLDOWN', '3s'], ['THROW DMG', '45'], ['BLAST RADIUS', '4.5m'], ['AMMO', 'consumes 1 jug']],
    flavor: 'The label just says XXX. That is either the proof or a warning.' } },
  { key: 'T', img: 'wooden_shield', name: 'Protective Shell', tip: {
    type: 'ACTIVE', desc: 'Carl hunkers behind a warded barrier, soaking damage for a few precious seconds.',
    stats: [['COOLDOWN', '1h (game time)'], ['MANA', '50'], ['ABSORBS', '250 dmg'], ['DURATION', '4s']],
    flavor: 'Not brave. Just not stupid.' } },
];

// Carl's inventory — every named item verified against the knowledge base.
// He loots EVERYTHING ("to loot everything we can... Everything.") and the
// interface categorizes it. Hob-lobber qty is live-bound to the ammo state.
const INVENTORY = [
  { title: 'CONSUMABLES', items: [
    { img: 'jug_o_boom', name: 'Jug O’Boom', ammo: true, tip: {
      type: 'THROWN', desc: 'A jug of overproof moonshine that detonates on impact. Ammo for Carl’s R.',
      stats: [['BLAST DMG', '45'], ['RADIUS', '4.5m']], flavor: 'Distilled by a goblin who is no longer with us.' } },
    { img: 'dynamite', name: 'Goblin Dynamite', qty: 5, tip: {
      type: 'THROWN', desc: 'Crude red sticks lashed together with a stubby fuse. Light it, count to not-very-many, throw.',
      stats: [['DAMAGE', '90'], ['RADIUS', '3m'], ['FUSE', '1.5s']], flavor: 'The goblins were not known for quality control.' } },
    { img: 'health_potion', name: 'Standard Healing Potion', qty: 4, tip: {
      type: 'CONSUMABLE', desc: 'Restores a chunk of health instantly. Tastes like cough syrup and pennies.',
      stats: [['RESTORES', '+50% HP'], ['CAST', 'instant']], flavor: 'Bottled by the System. Do not ask what is in it.' } },
    { img: 'mana_potion', name: 'Mana Potion', qty: 2, tip: {
      type: 'CONSUMABLE', desc: 'A jolt of blue that tops up mana for your next few skills.',
      stats: [['RESTORES', '+80 mana'], ['CAST', 'instant']], flavor: 'Fizzy. Slightly radioactive. Probably fine.' } },
  ]},
  { title: 'EQUIPMENT (WORN)', items: [
    { img: 'gauntlet', name: 'Enchanted Gauntlet', tip: {
      type: 'WORN', desc: 'A spiked steel gauntlet crackling with borrowed magic. Enables Talon Strike.',
      bonuses: ['+4 Strength', '+12% melee damage', '15% chance to Eviscerate on hit', 'Enables W: Talon Strike'],
      flavor: 'It was not enchanted for Carl. It does not seem to mind.' } },
    { img: 'bandanna', name: 'Bandanna', tip: {
      type: 'WORN', desc: 'A navy face-wrap. Keeps the dungeon dust out and your identity in.',
      bonuses: ['+2 Dexterity', '+8% evasion', '−10% detection by mobs'], flavor: 'Every crawler with a shred of sense covers their face for the cameras.' } },
    { img: 'denim_vest', name: 'Denim Vest', tip: {
      type: 'WORN', desc: 'A battered sleeveless denim vest with a small enamelled globe pin.',
      bonuses: ['+6 Armor', '+3 Constitution', 'Globe Pin: +5% XP gain'], flavor: 'The pin is worth more than the vest. Neither is worth much.' } },
    { img: 'cape', name: 'Tattered Cape', tip: {
      type: 'WORN', desc: 'A ragged black cape. Utterly impractical. Absolutely worth it.',
      bonuses: ['+8% move speed', '+10% Charisma', 'Dramatic entrance (cosmetic, priceless)'], flavor: 'Style is a stat. The System says so.' } },
    { img: 'knee_pads', name: 'Spiked Knee Pads', tip: {
      type: 'WORN', desc: 'Riveted, spiked, and unreasonably heavy. Turns a stomp into a warcrime.',
      bonuses: ['+3 Strength', '+25% Smush damage', 'Reflects 8 dmg on melee block'], flavor: 'The spikes are decorative. The bruises are not.' } },
    { img: 'heart_boxers', name: 'Heart Boxers', tip: {
      type: 'WORN', desc: 'The boxers Carl fell into the dungeon wearing. Starting gear. Never removed.',
      bonuses: ['+1 Charisma', 'Sentimental Value: +2% luck'], flavor: 'A gift. He will not say from whom.' } },
    { img: 'gold_ring', name: 'Enchanted Toe Ring', tip: {
      type: 'WORN', desc: 'A gaudy ring, worn on the toe because nothing else fit. Radiates faint power.',
      bonuses: ['+3 Strength', '+2% crit chance'], flavor: 'Looted off something that used to have toes.' } },
  ]},
  { title: 'TOOLS', items: [
    { img: 'slingshot', name: 'Xistera', tip: {
      type: 'TOOL', desc: 'A wrist-mounted basket launcher. Lobs jugs and grenades farther and truer than an arm ever could.',
      bonuses: ['+40% throw range', 'Unlocks the hob-lobber later'], flavor: 'Half sport equipment, half war crime delivery system.' } },
  ]},
  { title: 'BOSS BOXES', items: [
    { img: 'wood_chest', name: 'Bronze Boss Box', qty: 2, tip: {
      type: 'LOOT CACHE', desc: 'A reward crate dropped by a neighborhood boss. Open it for randomized loot.',
      stats: [['TIER', 'Bronze'], ['CONTAINS', '1–2 items']], flavor: 'The System loves a lottery. So does the crowd.' } },
    { img: 'gold_boss_box', name: 'Gold Boss Box', qty: 1, tip: {
      type: 'LOOT CACHE', desc: 'A rare gilded cache from a borough-tier boss. The good stuff lives in here.',
      stats: [['TIER', 'Gold'], ['CONTAINS', '2–3 items, rare+']], flavor: 'Do not open it in a crowd. Trust me.' } },
  ]},
  { title: 'JUNK (LOOT EVERYTHING™)', items: [
    { img: 'broken_pottery', name: 'Unsorted Loot', qty: 147, tip: {
      type: 'JUNK', desc: 'A heap of odds and ends Carl grabbed on principle. Sell it, craft with it, or hoard it.',
      stats: [['VALUE', '~1 gold each'], ['USE', 'vendor / crafting']], flavor: 'Loot everything. Everything. Sort it out later.' } },
  ]},
];

const CSS = `
/* ---------------------------------------------------------------------------
   Blood-stained dungeon skin. Frames are pitted dungeon stone + black iron
   with dried-blood accents; the System's neon blue is kept as the "AI-tech
   overlay" contrast (blue mana, blue cooldown sweep). HP runs blood-red.
   Shared tokens: --stone (panel fill), --iron (frame), --blood (spatter),
   --sys (System blue), --gold. --spatter is a reusable blood-blotch layer.
--------------------------------------------------------------------------- */
#dcc-hud {
  --stone: linear-gradient(180deg, rgba(30,23,20,0.90) 0%, rgba(13,9,7,0.97) 100%), url('assets/ui/hud_stone.png');
  --iron: #2a2320; --iron-lit: #4a3f38; --blood: #6e1810; --blood-lit: #a8291b;
  --sys: #3fa9ff; --gold: #ffcf6b;
  --rail: linear-gradient(90deg, transparent 0%, #3a322b 12%, #6b5a3a 32%, #b0402c 50%, #6b5a3a 68%, #3a322b 88%, transparent 100%);
  --spatter:
    radial-gradient(ellipse 46px 15px at 22% 96%, rgba(90,14,9,0.40), transparent 72%),
    radial-gradient(circle 5px at 58% 10%, rgba(120,22,15,0.55), transparent 70%),
    radial-gradient(circle 2.5px at 63% 18%, rgba(120,22,15,0.6), transparent 70%),
    radial-gradient(circle 3px at 72% 8%, rgba(120,22,15,0.45), transparent 70%),
    radial-gradient(ellipse 30px 10px at 88% 94%, rgba(80,12,8,0.35), transparent 74%);
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 900;
  display: flex; align-items: flex-end; pointer-events: none;
  font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; user-select: none; }
#dcc-hud * { box-sizing: border-box; }

/* stone-and-iron frame mixin, applied per panel */
.dcc-minimap, .dcc-console, .dcc-gold {
  border: 1px solid #000; background-blend-mode: overlay;
  box-shadow:
    0 0 0 1px var(--iron) inset,
    0 1px 0 var(--iron-lit) inset,
    0 0 16px rgba(0,0,0,0.55) inset,
    0 -4px 26px rgba(0,0,0,0.82), 0 3px 12px rgba(0,0,0,0.7); }

/* --- minimap (bottom-left) --- */
.dcc-minimap { width: 172px; height: 172px; margin: 0 10px 10px 10px; position: relative;
  background:
    radial-gradient(circle at 50% 40%, #1a1512 0%, #0a0705 82%), var(--stone);
  border-radius: 3px; }
.dcc-minimap::after { content: ''; position: absolute; inset: 0; z-index: 4;
  pointer-events: none; border-radius: 3px; background: var(--spatter); mix-blend-mode: multiply; opacity: 0.9; }
.dcc-minimap .grid { position: absolute; inset: 0;
  background-image: linear-gradient(rgba(120,60,40,0.18) 1px, transparent 1px),
                    linear-gradient(90deg, rgba(120,60,40,0.18) 1px, transparent 1px);
  background-size: 21.5px 21.5px; opacity: 0.7; }
.dcc-minimap .dot { position: absolute; width: 7px; height: 7px; border-radius: 50%;
  background: var(--gold); box-shadow: 0 0 7px var(--gold); margin: -3.5px 0 0 -3.5px; }
.dcc-minimap .label { position: absolute; top: 4px; left: 6px; color: #8a5a48;
  font-size: 9px; letter-spacing: 2px; z-index: 3; text-shadow: 0 1px 2px #000; }
.dcc-minimap .fog { position: absolute; inset: 0; z-index: 1; pointer-events: none; border-radius: 3px; }
.dcc-minimap .dot, .dcc-minimap .pin { z-index: 2; }
.dcc-minimap .pin { position: absolute; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px;
  border-radius: 2px; border: 1px solid rgba(0,0,0,0.6); box-sizing: border-box; }
.dcc-minimap .pin.entrance { background: #e8eef4; border-radius: 50%; }
.dcc-minimap .pin.guild    { background: var(--sys); box-shadow: 0 0 4px rgba(63,169,255,0.7); }
.dcc-minimap .pin.safe     { background: #57e06a; box-shadow: 0 0 4px rgba(87,224,106,0.7); }
.dcc-minimap .pin.restroom { background: #4fd0d0; width: 5px; height: 5px; margin: -2.5px 0 0 -2.5px; }
.dcc-minimap .pin.boss     { background: #ff3a2a; box-shadow: 0 0 6px rgba(255,58,42,0.9);
  width: 8px; height: 8px; margin: -4px 0 0 -4px; transform: rotate(45deg); }
.dcc-minimap .pin.stairs   { background: var(--gold); box-shadow: 0 0 6px var(--gold); }

/* --- center console --- */
.dcc-console { position: relative; display: flex; align-items: flex-end; margin: 0 auto;
  background: var(--rail) top/100% 3px no-repeat, var(--stone);
  border-bottom: none; border-radius: 7px 7px 0 0;
  padding: 11px 16px 9px 10px; gap: 11px; }
/* painted blood texture + grunge spatter */
.dcc-console::before { content: ''; position: absolute; inset: 0; z-index: 0; border-radius: 7px 7px 0 0;
  background: url('assets/ui/hud_blood.png') top center/100% auto no-repeat, var(--spatter);
  mix-blend-mode: multiply; opacity: 0.9; }
/* blood drips off the metallic top rail */
.dcc-console::after { content: ''; position: absolute; top: 1px; left: 16%; width: 66%; height: 8px;
  pointer-events: none; z-index: 2; background:
    linear-gradient(180deg, var(--blood-lit), transparent) 12% 0/2px 8px no-repeat,
    linear-gradient(180deg, var(--blood), transparent) 30% 0/1.5px 6px no-repeat,
    linear-gradient(180deg, var(--blood-lit), transparent) 55% 0/2px 7px no-repeat,
    linear-gradient(180deg, var(--blood), transparent) 78% 0/1.5px 5px no-repeat; }
.dcc-console > * { position: relative; z-index: 1; }

.dcc-portrait { position: relative; width: 92px; height: 100px; flex: 0 0 auto;
  border: 1px solid #000; border-radius: 4px; overflow: hidden; background: #0a0705;
  box-shadow: 0 0 0 1px var(--iron) inset, 0 0 8px rgba(0,0,0,0.7) inset; }
.dcc-portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
.dcc-portrait .lvl { position: absolute; left: 0; bottom: 0; padding: 1px 7px 2px 5px;
  background: linear-gradient(135deg, #7a2318, #45100b); color: #ffe6c0;
  font-size: 12px; font-weight: bold; border-radius: 0 6px 0 0;
  border-top: 1px solid #b0402c; text-shadow: 0 1px 2px #000; }

.dcc-stats { display: grid; grid-template-columns: auto auto; gap: 1px 8px;
  padding: 4px 8px; background: rgba(0,0,0,0.35); border: 1px solid #000;
  box-shadow: 0 0 0 1px var(--iron) inset; border-radius: 4px; align-self: center; }
.dcc-stats .k { color: #a07668; font-size: 10px; letter-spacing: 1px; }
.dcc-stats .v { color: #f0e2d6; font-size: 11px; font-weight: bold; text-align: right; }

.dcc-mid { display: flex; flex-direction: column; gap: 5px; }
.dcc-bar { position: relative; width: 300px; height: 17px; border-radius: 3px;
  border: 1px solid #000; overflow: hidden;
  background: #0c0908; box-shadow: 0 0 0 1px var(--iron) inset, 0 1px 3px rgba(0,0,0,0.8) inset; }
.dcc-bar .fill { position: absolute; inset: 0; transform-origin: left center; }
.dcc-bar .fill::after { content: ''; position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(255,255,255,0.28), transparent 45%); }
.dcc-bar.hp .fill { background: linear-gradient(180deg, #d33124 0%, #9a1a12 55%, #5e0d08 100%); }
.dcc-bar.hp { animation: dccPulse 2.4s ease-in-out infinite; }
.dcc-bar.mana .fill { background: linear-gradient(180deg, #57b6f5 0%, #2f7fd0 55%, #1d477c 100%); }
.dcc-bar .txt { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; color: #fff; font-size: 11px; font-weight: bold;
  text-shadow: 0 1px 2px #000, 0 0 3px #000; }
@keyframes dccPulse { 0%,100% { box-shadow: 0 0 0 1px var(--iron) inset, 0 1px 3px rgba(0,0,0,0.8) inset; }
  50% { box-shadow: 0 0 0 1px var(--iron) inset, 0 1px 3px rgba(0,0,0,0.8) inset, 0 0 7px rgba(190,30,20,0.55); } }

.dcc-skills { display: flex; gap: 6px; }
.dcc-skill { position: relative; width: 46px; height: 46px; border-radius: 4px;
  border: 1px solid #000; background-blend-mode: overlay;
  background: linear-gradient(180deg, rgba(44,36,31,0.82), rgba(18,14,12,0.92)), url('assets/ui/hud_stone.png');
  box-shadow: 0 0 0 1px var(--iron) inset, 0 1px 0 var(--iron-lit) inset, 0 2px 5px rgba(0,0,0,0.7);
  display: flex; align-items: center; justify-content: center; font-size: 24px; }
/* riveted iron corners */
.dcc-skill::before { content: ''; position: absolute; inset: 3px; border-radius: 2px;
  pointer-events: none;
  background:
    radial-gradient(circle 1.6px at 0 0, #5a4a42, transparent 70%),
    radial-gradient(circle 1.6px at 100% 0, #5a4a42, transparent 70%),
    radial-gradient(circle 1.6px at 0 100%, #5a4a42, transparent 70%),
    radial-gradient(circle 1.6px at 100% 100%, #5a4a42, transparent 70%); }
.dcc-skill .hotkey { position: absolute; right: -1px; bottom: -1px; width: 15px; height: 15px;
  background: #0a0705; border: 1px solid #b0402c; border-radius: 3px 0 3px 0;
  color: var(--sys); font-size: 10px; font-weight: bold; display: flex;
  align-items: center; justify-content: center; text-shadow: 0 0 4px rgba(63,169,255,0.6); }
.dcc-skill .ammo { position: absolute; left: -5px; top: -7px; min-width: 17px; height: 17px;
  padding: 0 4px; background: linear-gradient(135deg, #a8291b, #5a1010);
  border: 1px solid #d0603a; border-radius: 9px; color: #ffe9e0; font-size: 10px;
  font-weight: bold; display: flex; align-items: center; justify-content: center;
  text-shadow: 0 1px 1px #000; z-index: 2; }
.dcc-skill.cooldown::after { content: ''; position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(63,169,255,0.28), rgba(0,0,0,0.7));
  animation: dccCd 1.1s linear forwards; border-radius: 3px; }
.dcc-skill.disabled { filter: grayscale(1) brightness(0.5); }
@keyframes dccCd { from { height: 100%; } to { height: 0%; } }

/* sliced item icons (assets/icons/*.png) filling skill tiles + inventory slots */
.dcc-ic { display: block; object-fit: cover; }
.dcc-skill .dcc-ic { width: 42px; height: 42px; border-radius: 3px; }
#dcc-inv .slot .dcc-ic { width: 40px; height: 40px; border-radius: 2px; }

.dcc-items { display: grid; grid-template-columns: repeat(3, 40px);
  grid-template-rows: repeat(2, 33px); gap: 4px; align-self: center; }
.dcc-item { border: 1px solid #000; border-radius: 3px;
  background: linear-gradient(180deg, rgba(23,18,15,0.85), rgba(11,8,6,0.93)), url('assets/ui/hud_stone.png');
  background-blend-mode: overlay;
  box-shadow: 0 0 0 1px var(--iron) inset, 0 2px 4px rgba(0,0,0,0.5) inset; }

/* --- inventory panel (H toggle, Dota-shop style) --- */
#dcc-inv { position: fixed; top: 0; right: 0; bottom: 0; width: 320px; z-index: 950;
  background: linear-gradient(180deg, #17110e 0%, #0b0806 100%);
  border-left: 1px solid #000; box-shadow: -1px 0 0 var(--iron) inset, -6px 0 24px rgba(0,0,0,0.75);
  padding: 12px 14px; overflow-y: auto; pointer-events: auto;
  transform: translateX(100%); transition: transform 0.18s ease-out;
  font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; }
#dcc-inv::before { content: ''; position: fixed; top: 0; right: 0; width: 320px; height: 220px;
  pointer-events: none; background: var(--spatter); mix-blend-mode: multiply; opacity: 0.6; }
#dcc-inv.open { transform: translateX(0); }
#dcc-inv h2 { color: #e0b28a; font-size: 13px; letter-spacing: 3px; margin: 0 0 2px;
  text-shadow: 0 1px 2px #000; }
#dcc-inv .hint { color: #7a5a4c; font-size: 10px; margin-bottom: 10px; }
#dcc-inv .cat { color: #b0402c; font-size: 10px; letter-spacing: 2px;
  border-bottom: 1px solid #3a1a12; padding-bottom: 3px; margin: 12px 0 6px; }
#dcc-inv .grid { display: grid; grid-template-columns: repeat(6, 44px); gap: 5px; }
#dcc-inv .slot { position: relative; width: 44px; height: 44px; border-radius: 3px;
  border: 1px solid #000; background-blend-mode: overlay;
  background: linear-gradient(180deg, rgba(32,24,20,0.82), rgba(18,16,13,0.92)), url('assets/ui/hud_stone.png');
  box-shadow: 0 0 0 1px var(--iron) inset;
  display: flex; align-items: center; justify-content: center; font-size: 21px;
  cursor: default; }
#dcc-inv .slot:hover { box-shadow: 0 0 0 1px #b0402c inset, 0 0 8px rgba(176,64,44,0.5); }
#dcc-inv .slot .qty { position: absolute; right: 1px; bottom: 0; color: var(--gold);
  font-size: 10px; font-weight: bold; text-shadow: 0 1px 2px #000; }

/* --- gold (bottom-right) --- */
.dcc-gold { position: relative; margin: 0 12px 10px auto; padding: 5px 14px; display: flex; gap: 7px;
  align-items: center; background: linear-gradient(180deg, #1c1410 0%, #0c0806 100%);
  border-radius: 16px; color: var(--gold); font-size: 15px;
  font-weight: bold; text-shadow: 0 1px 2px #000; }

/* hoverable elements need pointer events (the HUD root is click-through) */
.dcc-skill, #dcc-inv .slot { pointer-events: auto; cursor: help; }

/* --- hover tooltip (Dota-style item/skill detail card) --- */
#dcc-tip { position: fixed; z-index: 980; max-width: 320px; pointer-events: none;
  background: linear-gradient(180deg, rgba(20,15,12,0.98), rgba(10,7,6,0.99)), url('assets/ui/hud_stone.png');
  background-blend-mode: overlay; border: 1px solid #000;
  box-shadow: 0 0 0 1px var(--iron) inset, 0 1px 0 var(--iron-lit) inset, 0 8px 26px rgba(0,0,0,0.85);
  border-radius: 5px; padding: 0 0 10px; opacity: 0; transform: translateY(4px);
  transition: opacity 0.1s, transform 0.1s;
  font-family: 'Trebuchet MS','Segoe UI',sans-serif; color: #d8cfc4; }
#dcc-tip.show { opacity: 1; transform: translateY(0); }
#dcc-tip .t-head { display: flex; align-items: center; gap: 9px; padding: 9px 12px 8px;
  background: var(--rail) top/100% 2px no-repeat, linear-gradient(180deg, rgba(63,169,255,0.10), transparent); }
#dcc-tip .t-ic { width: 40px; height: 40px; border-radius: 3px; border: 1px solid #000;
  box-shadow: 0 0 0 1px var(--iron) inset; flex: 0 0 auto; }
#dcc-tip .t-name { font-size: 15px; font-weight: bold; color: #5db4ff; text-shadow: 0 1px 2px #000; line-height: 1.15; }
#dcc-tip .t-type { display: inline-block; margin-top: 3px; font-size: 9px; letter-spacing: 1.5px;
  font-weight: bold; color: #0a0705; background: var(--gold); padding: 1px 6px; border-radius: 2px; }
#dcc-tip .t-type.worn { background: #57e06a; } #dcc-tip .t-type.consumable { background: #7ad0ff; }
#dcc-tip .t-type.thrown { background: #ff8a4c; } #dcc-tip .t-type.junk { background: #9a8f82; }
#dcc-tip .t-body { padding: 8px 12px 0; }
#dcc-tip .t-desc { font-size: 12px; line-height: 1.45; color: #b9c2cc; }
#dcc-tip .t-stats { margin-top: 8px; display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; }
#dcc-tip .t-stats .k { font-size: 10px; letter-spacing: 0.5px; color: #8a97a5; text-transform: uppercase; }
#dcc-tip .t-stats .v { font-size: 11px; font-weight: bold; color: #ffcf6b; text-align: right; }
#dcc-tip .t-bon { margin-top: 8px; padding-top: 7px; border-top: 1px solid rgba(87,224,106,0.25); }
#dcc-tip .t-bon .b { font-size: 11.5px; color: #7de08a; line-height: 1.55; padding-left: 12px; position: relative; }
#dcc-tip .t-bon .b::before { content: '+'; position: absolute; left: 0; color: #57e06a; font-weight: bold; }
#dcc-tip .t-flav { margin-top: 9px; font: italic 11px/1.4 Georgia, serif; color: #7a6f64; }
`;

export function initHud() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const s = { ...DEFAULTS, stats: { ...DEFAULTS.stats } };

  // Item art: sliced icons in assets/icons/. Falls back to any emoji `icon` field.
  const ic = (o) => o.img
    ? `<img class="dcc-ic" src="assets/icons/${o.img}.png" alt="">`
    : (o.icon || '');

  const root = document.createElement('div');
  root.id = 'dcc-hud';
  root.innerHTML = `
    <div class="dcc-minimap"><div class="grid"></div><div class="label">FLOOR 1</div><div class="dot"></div></div>
    <div class="dcc-console">
      <div class="dcc-portrait"><img src="assets/carl_portrait.png" alt="Carl"><div class="lvl">${s.level}</div></div>
      <div class="dcc-stats">
        ${Object.entries(s.stats).map(([k, v]) =>
          `<span class="k">${k}</span><span class="v">${v}</span>`).join('')}
      </div>
      <div class="dcc-mid">
        <div class="dcc-bar hp"><div class="fill"></div><div class="txt"></div></div>
        <div class="dcc-bar mana"><div class="fill"></div><div class="txt"></div></div>
        <div class="dcc-skills">
          ${SKILLS.map((sk) => `
            <div class="dcc-skill" data-key="${sk.key}" data-tip="sk:${sk.key}">${ic(sk)}
              ${sk.ammo ? '<div class="ammo"></div>' : ''}
              <div class="hotkey">${sk.key}</div>
            </div>`).join('')}
        </div>
      </div>
      <div class="dcc-items">${'<div class="dcc-item"></div>'.repeat(6)}</div>
    </div>
    <div class="dcc-gold">🪙 <span class="amt"></span></div>
  `;
  document.body.appendChild(root);

  // --- inventory panel (H toggles) ---
  const inv = document.createElement('div');
  inv.id = 'dcc-inv';
  inv.innerHTML = `
    <h2>CARL'S INVENTORY</h2>
    <div class="hint">[H] close &nbsp;·&nbsp; he loots everything. <i>Everything.</i></div>
    ${INVENTORY.map((cat) => `
      <div class="cat">${cat.title}</div>
      <div class="grid">
        ${cat.items.map((it) => `
          <div class="slot" data-tip="it:${it.img}">${ic(it)}
            ${it.ammo ? '<span class="qty inv-ammo"></span>'
                      : (it.qty != null ? `<span class="qty">${it.qty}</span>` : '')}
          </div>`).join('')}
      </div>`).join('')}
  `;
  document.body.appendChild(inv);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') {
      const open = inv.classList.toggle('open');
      if (window.__audio) window.__audio.play(open ? 'ui_open' : 'ui_close', { vol: 0.6 });
    }
  });

  // --- hover tooltips (skills + inventory items) ---
  const TIPMAP = {};
  SKILLS.forEach((sk) => { TIPMAP['sk:' + sk.key] = { title: sk.name, img: sk.img, ...sk.tip }; });
  INVENTORY.forEach((cat) => cat.items.forEach((it) => { TIPMAP['it:' + it.img] = { title: it.name, img: it.img, ...it.tip }; }));

  const tipEl = document.createElement('div');
  tipEl.id = 'dcc-tip';
  document.body.appendChild(tipEl);

  function renderTip(d) {
    const type = (d.type || '').toLowerCase().replace(/[^a-z]/g, '');
    const stats = (d.stats || []).map(([k, v]) => `<span class="k">${k}</span><span class="v">${v}</span>`).join('');
    const bon = (d.bonuses || []).map((b) => `<div class="b">${b}</div>`).join('');
    return `
      <div class="t-head">
        ${d.img ? `<img class="t-ic" src="assets/icons/${d.img}.png" alt="">` : ''}
        <div><div class="t-name">${d.title}</div>${d.type ? `<span class="t-type ${type}">${d.type}</span>` : ''}</div>
      </div>
      <div class="t-body">
        ${d.desc ? `<div class="t-desc">${d.desc}</div>` : ''}
        ${stats ? `<div class="t-stats">${stats}</div>` : ''}
        ${bon ? `<div class="t-bon">${bon}</div>` : ''}
        ${d.flavor ? `<div class="t-flav">${d.flavor}</div>` : ''}
      </div>`;
  }

  function showTip(el) {
    const d = TIPMAP[el.dataset.tip];
    if (!d) return;
    tipEl.innerHTML = renderTip(d);
    tipEl.classList.add('show');
    const r = el.getBoundingClientRect();
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight, m = 8;
    // prefer above the element; if it's on the right inventory panel, place to the left
    let left = r.left + r.width / 2 - tw / 2;
    let top = r.top - th - 10;
    if (r.left > window.innerWidth - 340) { left = r.left - tw - 12; top = r.top - th / 2 + r.height / 2; }
    if (top < m) top = r.bottom + 10;
    left = Math.max(m, Math.min(left, window.innerWidth - tw - m));
    top = Math.max(m, Math.min(top, window.innerHeight - th - m));
    tipEl.style.left = left + 'px';
    tipEl.style.top = top + 'px';
  }
  function hideTip() { tipEl.classList.remove('show'); }

  [root, inv].forEach((scope) => {
    scope.addEventListener('mouseover', (e) => {
      const el = e.target.closest('[data-tip]');
      if (el) showTip(el);
    });
    scope.addEventListener('mouseout', (e) => {
      const el = e.target.closest('[data-tip]');
      if (el && !el.contains(e.relatedTarget)) hideTip();
    });
  });

  const dot     = root.querySelector('.dcc-minimap .dot');

  // --- fog of war: a canvas over the minimap, dark until explored ---
  const MM = 172;
  const mmEl = root.querySelector('.dcc-minimap');
  // base map layer (floor cells + walls) — sits UNDER the fog so exploring
  // actually reveals the layout, not just a dark panel
  const mapC = document.createElement('canvas');
  mapC.width = MM; mapC.height = MM;
  mapC.style.cssText = `position:absolute;inset:0;width:${MM}px;height:${MM}px;border-radius:3px`;
  mmEl.appendChild(mapC);
  const mctx = mapC.getContext('2d');
  const fog = document.createElement('canvas');
  fog.className = 'fog'; fog.width = MM; fog.height = MM;
  fog.style.width = MM + 'px'; fog.style.height = MM + 'px';
  mmEl.appendChild(fog);
  const fctx = fog.getContext('2d');
  fctx.fillStyle = '#05070a'; fctx.fillRect(0, 0, MM, MM);
  let pinData = []; // {el, x, z} with revealed state

  const hpFill  = root.querySelector('.dcc-bar.hp .fill');
  const hpTxt   = root.querySelector('.dcc-bar.hp .txt');
  const mpFill  = root.querySelector('.dcc-bar.mana .fill');
  const mpTxt   = root.querySelector('.dcc-bar.mana .txt');
  const goldAmt = root.querySelector('.dcc-gold .amt');
  const ammoEl  = root.querySelector('.dcc-skill .ammo');

  function refresh() {
    hpFill.style.transform = `scaleX(${Math.max(0, s.hp / s.hpMax)})`;
    hpTxt.textContent = `${s.hp} / ${s.hpMax}`;
    mpFill.style.transform = `scaleX(${Math.max(0, s.mana / s.manaMax)})`;
    mpTxt.textContent = `${s.mana} / ${s.manaMax}`;
    goldAmt.textContent = s.gold.toLocaleString();
    if (ammoEl) ammoEl.textContent = s.ammo;
    const rSkill = root.querySelector('.dcc-skill[data-key="R"]');
    if (rSkill) rSkill.classList.toggle('disabled', s.ammo <= 0);
    const invAmmo = inv.querySelector('.inv-ammo');
    if (invAmmo) invAmmo.textContent = s.ammo;
  }
  refresh();

  return {
    /** Move the minimap dot. x/z in world units, bounds = ±clamp. */
    setMinimap(x, z, bounds) {
      const size = 172;
      dot.style.left = `${((x + bounds) / (2 * bounds)) * size}px`;
      dot.style.top  = `${((z + bounds) / (2 * bounds)) * size}px`;
    },
    /** Draw the floor layout (cells + walls) on the minimap base layer.
     *  Takes the floorData object from the floor builder. */
    setFloorMap(fd) {
      if (!fd || !fd.floorCells) return;
      const half = fd.half;
      const px = (w) => ((w + half) / (2 * half)) * MM;
      const cellPx = (fd.cell / (2 * half)) * MM;
      mctx.clearRect(0, 0, MM, MM);
      mctx.fillStyle = '#5c5344'; // walkable floor: warm parchment
      for (const c of fd.floorCells) {
        const [gx, gz] = c.split(',').map(Number);
        mctx.fillRect(px(gx * fd.cell + fd.ox - fd.cell / 2), px(gz * fd.cell + fd.oz - fd.cell / 2), cellPx + 0.5, cellPx + 0.5);
      }
      mctx.fillStyle = '#b0a68c'; // walls: brighter outline
      for (const w of fd.wallAABBs || []) {
        mctx.fillRect(px(w.x0), px(w.z0), Math.max(1, ((w.x1 - w.x0) / (2 * half)) * MM), Math.max(1, ((w.z1 - w.z0) / (2 * half)) * MM));
      }
    },
    /** Drop location pins on the minimap. pois = [{type,name,x,z}], half = ±world extent.
     *  Pins start hidden and are revealed as Carl explores near them (fog of war). */
    setPois(pois, half) {
      mmEl.querySelectorAll('.pin').forEach((p) => p.remove());
      pinData = [];
      (pois || []).forEach((p) => {
        const pin = document.createElement('div');
        pin.className = `pin ${p.type}`;
        pin.title = p.name;
        pin.style.left = `${((p.x + half) / (2 * half)) * MM}px`;
        pin.style.top  = `${((p.z + half) / (2 * half)) * MM}px`;
        pin.style.display = 'none'; // hidden until discovered
        mmEl.appendChild(pin);
        pinData.push({ el: pin, x: p.x, z: p.z });
      });
    },
    /** Reveal fog + nearby pins around a world point. Call as Carl moves.
     *  worldR = reveal radius in world units. */
    revealAt(x, z, half, worldR = 22) {
      const mx = ((x + half) / (2 * half)) * MM;
      const mz = ((z + half) / (2 * half)) * MM;
      const r = (worldR / (2 * half)) * MM;
      const g = fctx.createRadialGradient(mx, mz, 0, mx, mz, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.7, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.globalCompositeOperation = 'destination-out';
      fctx.fillStyle = g;
      fctx.beginPath(); fctx.arc(mx, mz, r, 0, Math.PI * 2); fctx.fill();
      fctx.globalCompositeOperation = 'source-over';
      for (const p of pinData) {
        if (p.el.style.display === 'none' && Math.hypot(p.x - x, p.z - z) < worldR) p.el.style.display = '';
      }
    },
    /** Big reveal (boss kill lights up its surroundings). */
    revealBurst(x, z, half, worldR = 40) { this.revealAt(x, z, half, worldR); },
    /** Brief cooldown sweep on a skill tile ('W' | 'E' | 'R' | 'T'). */
    flashSkill(key) {
      const el = root.querySelector(`.dcc-skill[data-key="${key}"]`);
      if (!el) return;
      el.classList.remove('cooldown');
      void el.offsetWidth; // restart animation
      el.classList.add('cooldown');
    },
    /** Spend one hob-lobber. Returns false when out of stock. */
    useAmmo() {
      if (s.ammo <= 0) return false;
      s.ammo--; refresh(); return true;
    },
    /** Spend mana. Returns false when insufficient. */
    useMana(cost) {
      if (s.mana < cost) return false;
      s.mana -= cost; refresh(); return true;
    },
    /** Gray a skill tile for `seconds` (real cooldown, not just the sweep). */
    setCooldown(key, seconds) {
      const el = root.querySelector(`.dcc-skill[data-key="${key}"]`);
      if (!el) return;
      el.classList.add('disabled');
      setTimeout(() => el.classList.remove('disabled'), seconds * 1000);
    },
    setHealth(hp, hpMax) { s.hp = hp; if (hpMax) s.hpMax = hpMax; refresh(); },
    setMana(m, mMax)     { s.mana = m; if (mMax) s.manaMax = mMax; refresh(); },
    setGold(g)           { s.gold = g; refresh(); },
    setAmmo(a)           { s.ammo = a; refresh(); },
    state: s,
  };
}
