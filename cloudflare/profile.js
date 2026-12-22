import { safeName } from "../shared/name-filter.js";
import { ensureRatings } from "../shared/ranking.js";
import {
  newProfile,
  purchase,
  equip,
  award,
  publicProfile,
  recordActivity,
} from "../shared/profile.js";
import { rollDaily, claimLogin, claimQuest } from "../shared/daily.js";
import { community } from "./community.js";
/** A bearer recovery key selects this private object; it is never returned. */
export class PlayerProfile {
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
  }
  fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.ctx.storage.get("profile");
      const needsMigration =
        !stored ||
        !stored.socialCode ||
        !stored.ranked ||
        !stored.displayName ||
        !stored.ratings?.solo ||
        !stored.ratings?.duo;
      const profile = stored || newProfile();
      if (!profile.socialCode)
        profile.socialCode = crypto
          .randomUUID()
          .replaceAll("-", "")
          .slice(0, 12)
          .toUpperCase();
      profile.ranked ||= { points: 0, matches: 0, wins: 0 };
      ensureRatings(profile);
      profile.displayName ||= "Gezgin";
      const path = new URL(request.url).pathname;
      let outcome = { ok: true },
        changed = needsMigration;
      // A new day starts before anything else, so today's quests count the
      // award or activity this very request brings.
      if (rollDaily(profile)) changed = true;
      if (request.method === "POST") {
        let data;
        try {
          data = await request.json();
        } catch {
          return Response.json({ error: "Geçersiz istek." }, { status: 400 });
        }
        if (!data || typeof data !== "object" || Array.isArray(data))
          return Response.json({ error: "Geçersiz istek." }, { status: 400 });
        // Delete everything this profile holds, here and in the community.
        if (path === "/delete") {
          if (this.env.COMMUNITY)
            await community(this.env, "/forget", { code: profile.socialCode });
          await this.ctx.storage.deleteAll();
          return Response.json({ ok: true, deleted: true });
        }
        if (path === "/award") changed = award(profile, data);
        else if (path === "/activity") changed = recordActivity(profile, data);
        else if (path === "/name") {
          profile.displayName = safeName(data.name);
          changed = true;
        } else if (
          path === "/identity" &&
          ["google", "apple"].includes(data.provider)
        ) {
          profile.accounts ||= [];
          if (!profile.accounts.includes(data.provider))
            profile.accounts.push(data.provider);
          changed = true;
        } else if (path === "/purchase") {
          outcome = purchase(profile, data?.id);
          changed = outcome.ok;
        } else if (path === "/equip") {
          outcome = equip(profile, data?.id);
          changed = outcome.ok;
        } else if (path === "/login-reward") {
          outcome = claimLogin(profile);
          changed ||= !!outcome.ok;
        } else if (path === "/quest") {
          outcome = claimQuest(profile, data?.id);
          changed ||= !!outcome.ok;
        } else return new Response("Not found", { status: 404 });
      }
      if (changed) await this.ctx.storage.put("profile", profile);
      if (this.env.COMMUNITY) {
        const sync = () =>
          community(this.env, "/upsert", {
            code: profile.socialCode,
            name: profile.displayName,
            ratings: profile.ratings,
            points: profile.ranked.points,
            rankedMatches: profile.ranked.matches,
            kills: profile.stats.kills,
            matches: profile.stats.matches,
            wins: profile.stats.wins,
          }).catch(() => {});
        if (changed) await sync();
        else this.ctx.waitUntil?.(sync());
      }
      return Response.json(
        { ...outcome, profile: publicProfile(profile) },
        { status: outcome.error ? 400 : 200 },
      );
    });
  }
}
