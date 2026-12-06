import test from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  QUESTS,
  LOGIN_REWARDS,
  questsFor,
  rollDaily,
  dailyQuests,
  claimQuest,
  claimLogin,
  loginStatus,
  dailyReady,
} from "../shared/daily.js";
import { newProfile, award, recordActivity } from "../shared/profile.js";
import { PlayerProfile } from "../cloudflare/profile.js";

const DAY = 20000;

test("each day brings three quests: two for leaves, one for gems", () => {
  for (let day = DAY; day < DAY + 40; day++)
    for (const code of ["ABC", "XYZ123", ""]) {
      const ids = questsFor(day, code);
      assert.equal(new Set(ids).size, 3, `${day} ${code}`);
      const quests = ids.map((id) => QUESTS.find((q) => q.id === id));
      assert.ok(quests[0].coins && quests[1].coins && quests[2].gems);
    }
  assert.deepEqual(questsFor(DAY, "A"), questsFor(DAY, "A"));
  const days = new Set(
    Array.from({ length: 20 }, (_, i) => questsFor(DAY + i, "A").join()),
  );
  assert.ok(days.size > 3, "quests change from day to day");
});

test("quest progress counts stats since the day began, once per receipt", () => {
  const p = newProfile();
  p.stats.kills = 50;
  rollDaily(p, DAY);
  p.daily.quests = ["kills8", "hits40", "win1"];
  assert.deepEqual(
    dailyQuests(p).map((q) => q.progress),
    [0, 0, 0],
  );
  recordActivity(p, { receipt: "a1", kills: 5, hits: 30 });
  recordActivity(p, { receipt: "a1", kills: 5, hits: 30 }); // replayed
  award(p, {
    receipt: "m1",
    kills: 5,
    hits: 30,
    win: true,
    statsRecorded: true,
  });
  award(p, { receipt: "m1", kills: 5, win: true, statsRecorded: true });
  const [kills, hits, win] = dailyQuests(p);
  assert.equal(kills.progress, 5);
  assert.equal(hits.progress, 30);
  assert.equal(win.progress, 1);
  assert.ok(win.ready && !kills.ready);
  // A finished quest pays once.
  const gems = p.gems;
  assert.ok(claimQuest(p, "win1").ok);
  assert.equal(p.gems, gems + 10);
  assert.equal(claimQuest(p, "win1").error, "Bu ödül alındı.");
  assert.equal(claimQuest(p, "kills8").error, "Görev henüz tamamlanmadı.");
  assert.equal(claimQuest(p, "kills20").error, "Bu görev bugün yok.");
  assert.equal(p.gems, gems + 10);
  // Tomorrow starts from zero with new quests.
  assert.equal(rollDaily(p, DAY), false);
  assert.equal(rollDaily(p, DAY + 1), true);
  assert.ok(dailyQuests(p).every((q) => q.progress === 0 && !q.claimed));
});

test("login week: one claim a day, streak grows, a missed day restarts it", () => {
  const p = newProfile();
  const day = (d) => rollDaily(p, DAY + d);
  day(0);
  assert.deepEqual(loginStatus(p), { claimable: true, claimed: 0, next: 1 });
  assert.equal(claimLogin(p).day, 1);
  assert.equal(p.coins, LOGIN_REWARDS[0].coins);
  assert.equal(claimLogin(p).error, "Bugünün ödülü alındı.");
  assert.equal(p.coins, LOGIN_REWARDS[0].coins);
  for (let d = 1; d < 7; d++) {
    day(d);
    assert.equal(claimLogin(p).day, d + 1);
  }
  const total = (key) =>
    LOGIN_REWARDS.reduce((sum, r) => sum + (r[key] || 0), 0);
  assert.equal(p.coins, total("coins"));
  assert.equal(p.gems, total("gems"));
  assert.ok(
    LOGIN_REWARDS[6].gems >
      Math.max(...LOGIN_REWARDS.slice(0, 6).map((r) => r.gems || 0)),
    "day seven pays the most gems",
  );
  // After day seven a new week starts at day one.
  day(7);
  assert.equal(claimLogin(p).day, 1);
  day(8);
  assert.equal(claimLogin(p).day, 2);
  // Skipping a day restarts the week.
  day(10);
  assert.deepEqual(loginStatus(p), { claimable: true, claimed: 0, next: 1 });
  assert.equal(claimLogin(p).day, 1);
  assert.equal(dailyReady(p), false);
});

test("the profile object rolls the day on the server clock and saves claims", async (t) => {
  const storage = new Map();
  const ctx = {
    storage: {
      get: async (k) => structuredClone(storage.get(k)),
      put: async (k, v) => storage.set(k, structuredClone(v)),
    },
    blockConcurrencyWhile: (fn) => fn(),
  };
  let now = DAY * DAY_MS + 5000;
  t.mock.method(Date, "now", () => now);
  const call = async (path, data) => {
    const response = await new PlayerProfile(ctx).fetch(
      new Request(
        `https://profile${path}`,
        data ? { method: "POST", body: JSON.stringify(data) } : {},
      ),
    );
    return { status: response.status, ...(await response.json()) };
  };
  const first = await call("/");
  assert.equal(first.profile.daily.day, DAY);
  assert.equal(first.profile.daily.quests.length, 3);
  const claimed = await call("/login-reward", {});
  assert.equal(claimed.day, 1);
  assert.equal(claimed.profile.coins, LOGIN_REWARDS[0].coins);
  const again = await call("/login-reward", {});
  assert.equal(again.status, 400);
  assert.equal(again.profile.coins, LOGIN_REWARDS[0].coins);
  // A match the same day moves today's quests.
  const quest = first.profile.daily.quests[0];
  const { stat, value } = QUESTS.find((q) => q.id === quest);
  await call("/award", {
    receipt: "room:1",
    [stat]: value,
    matches: 0,
    win: stat === "wins",
  });
  const after = await call("/");
  const row = dailyQuests(after.profile).find((q) => q.id === quest);
  assert.ok(row.progress >= Math.min(value, 1));
  // Next server day: a new claim and fresh quests.
  now += DAY_MS;
  const next = await call("/");
  assert.equal(next.profile.daily.day, DAY + 1);
  assert.equal(loginStatus(next.profile).next, 2);
  assert.equal((await call("/quest", { id: "nope" })).status, 400);
});
