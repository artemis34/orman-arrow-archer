import { UPGRADES } from "./config.js";

/** How much each card helps a player who mostly moves and lets the bow fire
 * automatically (the one-hand default). Manual-draw perks rank lower. */
const VALUE = Object.freeze({
  multishot: 9,
  draw: 8,
  pierce: 7,
  poison: 6,
  ricochet: 6,
  vitality: 6,
  lifesteal: 5,
  speed: 5,
  shell: 4,
  frost: 4,
  blast: 4,
  bounce: 4,
  rear: 4,
  returning: 4,
  magnet: 3,
  longshot: 3,
  evasion: 3,
  rhythm: 2,
});
const SURVIVAL = new Set(["vitality", "shell", "lifesteal"]);

/** Index of the card to recommend and to auto-pick.
 *
 * It only reads the offered cards, the cards already owned and the level, all
 * of which the player's own snapshot carries, so the ★ shown on the client is
 * the card the authority picks when the timer runs out. Stacking what the
 * player already owns comes first; later levels favour staying alive.
 */
export function recommendUpgrade(choices = [], upgrades = {}, level = 1) {
  let best = -1,
    bestScore = -Infinity;
  for (const [index, key] of choices.entries()) {
    const spec = UPGRADES[key];
    if (!spec) continue;
    const owned = upgrades[key] || 0;
    let score = VALUE[key] ?? 1;
    if (owned > 0 && owned < spec.max) score += 3;
    if (level >= 6 && SURVIVAL.has(key)) score += 2;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  }
  return best;
}
