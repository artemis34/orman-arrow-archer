import test from "node:test";
import assert from "node:assert/strict";
import {
  offensiveName,
  safeName,
  REPLACEMENT_NAME,
} from "../shared/name-filter.js";
import { World } from "../shared/world.js";
import { ArenaRoom } from "../cloudflare/worker.js";

test("offensive names are caught through case, accents, leetspeak and spacing", () => {
  for (const name of [
    "amk",
    "Orospu çocuğu",
    "s1kt1r",
    "FUUUCK",
    "p.i.ç",
    "a m k",
    "Yarrak",
    "nigga",
    "göt",
    "Hitler",
    "bitch123",
    "0r0spu",
  ])
    assert.equal(offensiveName(name), true, name);
});

test("ordinary Turkish and English names are not flagged", () => {
  for (const name of [
    "Gezgin",
    "Klasik",
    "Götürücü",
    "Sikke",
    "Ayşe",
    "Amina",
    "Fukara",
    "Trapez",
    "Assassin",
    "Night",
    "Analiz",
    "Kasık",
    "Cumhur",
    "Okçu",
  ])
    assert.equal(offensiveName(name), false, name);
});

test("safeName trims, strips markup and replaces offensive names", () => {
  assert.equal(safeName("  amk  "), REPLACEMENT_NAME);
  assert.equal(safeName("Ali<b>"), "Alib");
  assert.equal(safeName(""), "Gezgin");
  assert.equal(safeName(42), "Gezgin");
  assert.equal(safeName("x".repeat(30)).length, 16);
});

test("every room shows the filtered name to everyone", () => {
  const w = new World({ bots: 0 });
  assert.equal(w.addPlayer("a", "Orospu").name, REPLACEMENT_NAME);
  assert.equal(w.addPlayer("b", "Rüzgar").name, "Rüzgar");
});

test("three different reporters rename a player for the rest of the room", () => {
  const room = new ArenaRoom({ getWebSockets: () => [] });
  room.world = new World({ bots: 1 });
  const target = room.world.addPlayer("t", "Kötü Ad");
  const sessions = ["a", "b", "c"].map((id) => {
    room.world.addPlayer(id, id);
    return { id, room: "arena" };
  });
  const bot = [...room.world.players.values()].find((p) => p.bot);
  room.report(sessions[0], bot.id);
  assert.equal(room.reportCounts?.get(bot.id), undefined, "bots ignored");
  room.report(sessions[0], "t");
  room.report(sessions[0], "t");
  room.report(sessions[1], "t");
  assert.equal(target.name, "Kötü Ad", "one reporter counts once");
  room.report({ id: "t", room: "arena" }, "t");
  assert.equal(target.name, "Kötü Ad", "players cannot report themselves");
  room.report(sessions[2], "t");
  assert.equal(target.name, REPLACEMENT_NAME);
});
