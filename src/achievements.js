// ---------------------------------------------------------------------------
// Achievements — the System's favorite way to bully a crawler. Data-driven:
// each entry is { title, snark, reward } where reward is a box name or null
// (the System considers "nothing" a hilarious reward). unlock() queues cards
// so a barrage lands one at a time with comic timing instead of stacking.
//
// All copy is ORIGINAL writing in the announcer's voice — never book text.
// ---------------------------------------------------------------------------

export const ACHIEVEMENTS = {
  // --- entrance barrage (Act 1) --------------------------------------------
  crazy_cat_lady: {
    title: 'Crazy Cat Lady',
    snark: 'You brought a cat into the World Dungeon. She has already decided whose fault this is.',
    reward: 'Legendary Pet Box',
  },
  no_pants: {
    title: 'Why Aren’t You Wearing Pants?',
    snark: 'We checked twice. Everyone watching has also checked. No pants.',
    reward: 'Gold Apparel Box',
  },
  unarmed: {
    title: 'Unarmed Combat',
    snark: 'You walked into a building labeled DUNGEON without so much as a spoon. The audience loves an optimist.',
    reward: 'Bronze Weapon Box',
  },
  empty_pockets: {
    title: 'Empty Pockets',
    snark: 'Total supplies brought: one (1) cat, hostile. You do know you still have to eat, right?',
    reward: 'Bronze Adventurer Box',
  },
  loner: {
    title: 'Loner',
    snark: 'You entered alone. Statistically speaking, you are already dead. We just haven’t scheduled it yet.',
    reward: null, // "Reward: None! Haha." — the System finds this very funny
  },

  // --- combat firsts ---------------------------------------------------------
  first_blood: {
    title: 'First Blood',
    snark: 'You hurt something! It is now legally allowed to hurt you back. Them’s the rules.',
    reward: null,
  },
  first_kill: {
    title: 'You’re a Murderer Now',
    snark: 'It probably had a family. A gross little family, but still.',
    reward: null,
  },
  bare_hands: {
    title: 'With Your Bare Hands',
    snark: 'It had a weapon. You had knuckles and a bad attitude. The sponsors are taking notes.',
    reward: 'Bronze Weapon Box',
  },
  podophile: {
    title: 'Foot Soldier',
    snark: 'You crushed an opponent using only your bare feet. Hey. HEY. Keep doing that. For… ratings reasons.',
    reward: 'Gold Shoe Box',
  },
  boom: {
    title: 'Boom!',
    snark: 'You caused a structural-grade explosion on your first day. The insurance department has been notified. They laughed.',
    reward: 'Silver Goblin Box',
  },

  // --- hidden / fishable ------------------------------------------------------
  kicked_ui: {
    title: 'That’s Not How Menus Work',
    snark: 'You physically attacked the user interface. The user interface is fine. Your dignity has taken 3 damage.',
    reward: null,
  },
  illusion_of_choice: {
    title: 'The Illusion of Choice',
    snark: 'You were given a decision. The cat made it for you. Get used to this arrangement.',
    reward: null,
  },
  croc_loser: {
    title: 'Fashion Casualty',
    snark: 'You have lost both crocs. Somewhere, their original owner would be furious. Well. Would have been.',
    reward: null,
  },
};

export function initAchievements(system, audio) {
  const unlocked = new Set();
  const queue = [];
  let pumping = false;

  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
      const { id, done } = queue.shift();
      const a = ACHIEVEMENTS[id];
      system.notify({
        type: 'achievement',
        title: a.title,
        body: a.snark + (a.reward
          ? ` — Reward: ${a.reward}!`
          : ' — Reward: None! Haha.'),
        ttl: 5200,
      });
      // reward boxes thunk (coin); plain achievements are SILENT — the notify
      // chime is retired on all cards (RectoR chime ruling, re-applied here)
      if (audio && a.reward) audio.play('coin', { vol: 0.55, throttle: 0 });
      await new Promise((r) => setTimeout(r, 1250)); // comic timing between cards
      done();
    }
    pumping = false;
  }

  return {
    /** Unlock (once). Returns a promise that resolves when its card has shown.
     *  { silent: true } records the unlock for game state WITHOUT card or sound —
     *  used for the legacy Act-1 set whose jokes the VO barrage already tells
     *  (RectoR 2026-07-29: one barrage, not two). */
    unlock(id, { silent = false } = {}) {
      if (unlocked.has(id) || !ACHIEVEMENTS[id]) return Promise.resolve();
      unlocked.add(id);
      if (silent) return Promise.resolve();
      return new Promise((done) => { queue.push({ id, done }); pump(); });
    },
    has: (id) => unlocked.has(id),
    unlocked,
  };
}
