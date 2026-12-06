/** Daily quests and the seven-day login reward.
 *
 * The day is the server's UTC day, never the device clock. Quest progress is
 * the change in lifetime stats since the day began, so it counts exactly what
 * award() and recordActivity() already count once per receipt, and nothing a
 * client sends can move it. The profile's Durable Object calls `rollDaily`
 * before every request, which also tells the client what "today" is. */
export const DAY_MS = 86_400_000;
export const dayNumber = (now = Date.now()) => Math.floor(now / DAY_MS);

const TRACKED = ["matches", "kills", "assists", "hits", "wins"];
/** Two leaf quests and one gem quest a day. */
const LEAF_QUESTS = [
  { id: "kills8", stat: "kills", value: 8, text: "8 eleme yap", coins: 40 },
  { id: "hits40", stat: "hits", value: 40, text: "40 ok isabeti", coins: 30 },
  {
    id: "matches2",
    stat: "matches",
    value: 2,
    text: "2 online maç tamamla",
    coins: 40,
  },
  { id: "assists4", stat: "assists", value: 4, text: "4 asist yap", coins: 30 },
];
const GEM_QUESTS = [
  { id: "win1", stat: "wins", value: 1, text: "1 maç kazan", gems: 10 },
  { id: "kills20", stat: "kills", value: 20, text: "20 eleme yap", gems: 15 },
  {
    id: "matches5",
    stat: "matches",
    value: 5,
    text: "5 online maç tamamla",
    gems: 10,
  },
];
export const QUESTS = Object.freeze([...LEAF_QUESTS, ...GEM_QUESTS]);
/** Day 1 … day 7 of a login week; the seventh pays the most gems. */
export const LOGIN_REWARDS = Object.freeze([
  { coins: 20 },
  { coins: 30 },
  { gems: 5 },
  { coins: 40 },
  { coins: 50 },
  { gems: 10 },
  { gems: 30 },
]);

/** The same three quests all day for one player; different players and days
 * get different ones. Small LCG: nothing random needs storing. */
export function questsFor(day, code = "") {
  let seed = day >>> 0;
  for (const ch of String(code)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const leaves = [...LEAF_QUESTS];
  const first = leaves.splice(next() % leaves.length, 1)[0];
  const second = leaves[next() % leaves.length];
  const gem = GEM_QUESTS[next() % GEM_QUESTS.length];
  return [first.id, second.id, gem.id];
}

/** Start a new day if `day` is not the profile's day. Returns true if the
 * profile changed and must be saved. */
export function rollDaily(profile, day = dayNumber()) {
  profile.login ||= { day: -1, streak: 0 };
  if (profile.daily?.day === day) return false;
  profile.daily = {
    day,
    base: Object.fromEntries(TRACKED.map((k) => [k, profile.stats?.[k] || 0])),
    quests: questsFor(day, profile.socialCode),
    claimed: [],
  };
  return true;
}

export function dailyQuests(profile) {
  const daily = profile.daily;
  if (!daily) return [];
  return daily.quests
    .map((id) => QUESTS.find((q) => q.id === id))
    .filter(Boolean)
    .map((q) => {
      const progress = Math.max(
        0,
        Math.min(
          q.value,
          (profile.stats?.[q.stat] || 0) - (daily.base?.[q.stat] || 0),
        ),
      );
      const claimed = daily.claimed.includes(q.id);
      return {
        ...q,
        progress,
        done: progress >= q.value,
        claimed,
        ready: progress >= q.value && !claimed,
      };
    });
}

export function claimQuest(profile, id) {
  const quest = dailyQuests(profile).find((q) => q.id === id);
  if (!quest) return { error: "Bu görev bugün yok." };
  if (quest.claimed) return { error: "Bu ödül alındı." };
  if (!quest.done) return { error: "Görev henüz tamamlanmadı." };
  profile.daily.claimed.push(id);
  grant(profile, quest);
  return {
    ok: true,
    reward: { coins: quest.coins || 0, gems: quest.gems || 0 },
  };
}

/** Where today sits in the login week. `claimed` days are already paid;
 * `next` is the day today's claim pays (1–7). */
export function loginStatus(profile) {
  const today = profile.daily?.day ?? -1;
  const login = profile.login || { day: -1, streak: 0 };
  if (login.day === today)
    return { claimable: false, claimed: login.streak, next: login.streak };
  const continues = login.day === today - 1 && login.streak < 7;
  const claimed = continues ? login.streak : 0;
  return { claimable: true, claimed, next: claimed + 1 };
}

export function claimLogin(profile) {
  if (!profile.daily) return { error: "Günlük ödül şu anda alınamıyor." };
  const status = loginStatus(profile);
  if (!status.claimable) return { error: "Bugünün ödülü alındı." };
  const reward = LOGIN_REWARDS[status.next - 1];
  profile.login = { day: profile.daily.day, streak: status.next };
  grant(profile, reward);
  return {
    ok: true,
    day: status.next,
    reward: { coins: reward.coins || 0, gems: reward.gems || 0 },
  };
}

function grant(profile, reward) {
  profile.coins = (profile.coins || 0) + (reward.coins || 0);
  profile.gems = (profile.gems || 0) + (reward.gems || 0);
}

/** Anything waiting to be collected: today's login reward or a finished
 * quest. Drives the lobby badge. */
export const dailyReady = (profile) =>
  loginStatus(profile).claimable && !!profile.daily
    ? true
    : dailyQuests(profile).some((q) => q.ready);
