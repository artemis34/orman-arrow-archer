import test from "node:test";
import assert from "node:assert/strict";
import { recommendUpgrade } from "../shared/upgrade-advisor.js";
import { UPGRADES, RULES } from "../shared/config.js";
import { World } from "../shared/world.js";

test("every upgrade has a ranking and an offer always yields a valid card", () => {
  const keys = Object.keys(UPGRADES);
  for (let i = 0; i + 2 < keys.length; i++) {
    const choices = keys.slice(i, i + 3);
    const index = recommendUpgrade(choices, {}, 1);
    assert.ok(index >= 0 && index < 3, choices.join(","));
  }
  assert.equal(recommendUpgrade([], {}, 1), -1);
  assert.equal(recommendUpgrade(["unknown"], {}, 1), -1);
});

test("stacking an owned upgrade beats a slightly stronger new one", () => {
  assert.equal(recommendUpgrade(["multishot", "poison"], {}, 2), 0);
  assert.equal(recommendUpgrade(["draw", "poison"], { poison: 1 }, 2), 1);
  // A maxed upgrade gets no stacking bonus.
  assert.equal(
    recommendUpgrade(["draw", "poison"], { poison: UPGRADES.poison.max }, 2),
    0,
  );
});

test("later levels favour staying alive", () => {
  assert.equal(recommendUpgrade(["poison", "vitality"], {}, 3), 0);
  assert.equal(recommendUpgrade(["poison", "vitality"], {}, 8), 1);
});

test("the authority auto-picks the recommended card shown to the player", () => {
  const w = new World({ bots: 0 });
  const p = w.addPlayer("p");
  w.step();
  w.gain(p, 60);
  p.choices = ["rhythm", "multishot", "magnet"];
  p.offerAt = w.time;
  const steps = Math.ceil(RULES.upgradeAutoPick * RULES.tick) + 2;
  for (let i = 0; i < steps; i++) w.step();
  assert.equal(p.upgrades.multishot, 1);
  assert.equal(p.upgrades.rhythm, undefined);
});
