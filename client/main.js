import { FirstGameTutorial } from "./first-game-tutorial.js";
import { EMOTES, EMOTE_RULES } from "../shared/emotes.js";
import { setupEmotes } from "./emotes-ui.js";
import { warmupRenderer } from "./renderer-warmup.js";
import {
  nativeApp,
  haptic,
  keepAwake,
  hideSplash,
  setupNativeShell,
} from "./native.js";
import { PERK_SUMMARY } from "./perk-summary.js";
import { setupPanels } from "./panels.js";
import { bindAction } from "./ui.js";
import { KillStreakBadge } from "./kill-streak.js";
import { usesCloudflare } from "./network-mode.js";
import { selectTarget } from "../shared/aim.js";
import { POWERUPS } from "../shared/powerups.js";
import { preferences } from "./preferences.js";
import { setupPerformanceMonitor } from "./performance-monitor.js";
import { RenderCadence } from "./render-cadence.js";
import { AdaptiveQuality } from "./adaptive-quality.js";
import { presentationTarget } from "./auto-target.js";
import { cooldownText, matchAllowsInput } from "./one-finger.js";
import { controlModeFor, saveControlMode } from "./control-preferences.js";
import { setupProgression } from "./progression.js";
import { FORMATS, TEAMS, formatKey } from "../shared/modes.js";
import "@fontsource/manrope/latin-800.css";
import "@fontsource/manrope/latin-700.css";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/manrope/latin-ext-800.css";
import "@fontsource/manrope/latin-ext-700.css";
import "@fontsource/dm-sans/latin-ext-400.css";
import "@fontsource/dm-sans/latin-ext-500.css";
import "@fontsource/dm-sans/latin-ext-700.css";
import "./style.css";
import "./hud.css";
import "./lobby.css";
import "./expansion.css";
import "./social.css";
import "./kill-streak.css";
import "./compact-ui.css";
import "./performance-monitor.css";
import "./emotes.css";
import "./one-finger.css";
import "./flow.css";
import { ArenaScene } from "./scene.js";
import { AudioEngine } from "./audio.js";
import { Controls } from "./controls.js";
import { LocalTransport, SocketTransport } from "./transport.js";
import { WebSocketTransport } from "./websocket.js";
import { roomCode, practiceBots } from "../shared/online.js";
import { World } from "../shared/world.js";
import { SKINS, UPGRADES, RULES } from "../shared/config.js";
import { recommendUpgrade } from "../shared/upgrade-advisor.js";
import { REPLACEMENT_NAME } from "../shared/name-filter.js";
const $ = (id) => document.getElementById(id),
  show = (id, visible) => $(id).classList.toggle("hidden", !visible),
  text = (id, value) => {
    if ($(id).textContent !== String(value)) $(id).textContent = value;
  };
let scene;
try {
  scene = new ArenaScene($("arena"));
} catch (err) {
  $("loading").textContent =
    "WebGL başlatılamadı. Donanım hızlandırmayı açıp güncel bir tarayıcıyla tekrar dene.";
  // In the app, reveal this message instead of leaving the launch screen up.
  hideSplash();
  throw err;
}
const audio = new AudioEngine(),
  controls = new Controls($("arena"), scene, audio),
  atHome = new World({ bots: 7 });
const panels = setupPanels();
const killStreak = new KillStreakBadge($("kill-streak"));
scene.setMap(atHome.obstacles);
const query = new URLSearchParams(location.search);
const cloudflare = usesCloudflare(
  import.meta.env.MODE,
  query.get("network"),
  location.hostname,
);
let format = formatKey(
  query.get("format") || preferences.get("wildbow-format"),
);
let resultKey = "";
let minimapBackground = null,
  minimapMapKey = null;
let playing = false,
  transport = null,
  state = atHome.snapshot(),
  mode = "practice",
  skin = Math.max(
    0,
    Math.min(SKINS.length - 1, Number(preferences.get("wildbow-skin")) || 0),
  ),
  myId = null,
  lastTime = performance.now(),
  accumulator = 0,
  hudAt = 0,
  choicesKey = "",
  lastLevel = 1,
  toastTimer,
  joining = false,
  joiningTransport = null,
  tutorialReturn = null,
  respawnRequestedAt = -Infinity;
const performanceMonitor = setupPerformanceMonitor({
  parent: document.querySelector(".arena-map"),
  enabled: preferences.get("wildbow-performance") === "true",
});
const renderCadence = new RenderCadence();
// "Dengeli" graphics step down by themselves on phones that drop frames.
const autoQuality = new AdaptiveQuality(
  Number(preferences.get("wildbow-auto-quality")) || 0,
);
let qualityPreference = null;
function applyQuality() {
  const quality = preferences.get("wildbow-quality") || "balanced";
  if (qualityPreference !== null && quality !== qualityPreference) {
    // A manual choice starts the automatic steps over.
    autoQuality.step = 0;
    autoQuality.reset();
    preferences.set("wildbow-auto-quality", "0");
  }
  qualityPreference = quality;
  scene.setQuality(quality, quality === "balanced" ? autoQuality.step : 0);
}
const tutorial = new FirstGameTutorial({
  get: preferences.get,
  set: preferences.set,
  root: $("first-game-tutorial"),
  title: $("tutorial-title"),
  note: $("tutorial-note"),
  skip: $("tutorial-skip"),
  onFinish: (reason) =>
    queueMicrotask(() => {
      if (!tutorialReturn) return;
      leave();
      toast(
        reason === "completed"
          ? "Eğitim tamamlandı · Arenaya hazırsın!"
          : "Eğitimden çıktın",
      );
    }),
});
async function onlineCount() {
  if (document.hidden || playing) return;
  const server = $("server-url").value.trim();
  show("online-count", !!server);
  if (!server) return;
  try {
    const r = await fetch(new URL("/api/presence", server), {
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return;
    const data = await r.json();
    if (Number.isInteger(data.online) && data.online >= 0)
      text("online-count", `${data.online} çevrimiçi oyuncu`);
  } catch {}
}
setInterval(onlineCount, 30000);
setTimeout(onlineCount, 0);
const emotes = setupEmotes({
  send: (key) => transport?.emote(key),
  canSend: () =>
    playing &&
    !!state?.players.find((p) => p.id === myId)?.alive &&
    (!state?.match || state.match.phase === "playing"),
  announce: (message) => toast(message),
});
// The iOS/Android app is served from the device, so it names its server.
const appBuild = import.meta.env.MODE === "app";
const appServer =
  import.meta.env.VITE_SERVER_URL ||
  "https://orman-arrow-archer.cangunes1995.workers.dev";
// Google sign-in is refused inside app WebViews and would also require Sign
// in with Apple and in-app account deletion; the app plays as a guest.
if (appBuild) $("account-options").classList.add("hidden");
const initialServer =
  (cloudflare
    ? query.get("server") || (appBuild ? appServer : location.origin)
    : null) ||
  query.get("server") ||
  preferences.get("wildbow-server") ||
  import.meta.env.VITE_SERVER_URL ||
  (["localhost", "127.0.0.1"].includes(location.hostname) ||
  location.hostname.endsWith(".onrender.com")
    ? location.origin
    : "");
$("server-url").value = initialServer;
const progression = setupProgression({
  cloudflare,
  server: () => $("server-url").value || location.origin,
  onSettings: () => {
    performanceMonitor.setEnabled(
      preferences.get("wildbow-performance") === "true",
    );
    applyQuality();
    controls.setDoubleTapDash(preferences.get("wildbow-doubletap") !== "false");
    controls.setOneFingerAssists({
      overpull: preferences.get("wildbow-overpull") !== "false",
      autoHeal: preferences.get("wildbow-autoheal") !== "false",
    });
    document.body.classList.toggle(
      "left-handed",
      preferences.get("wildbow-hand") === "left",
    );
    document.body.classList.toggle(
      "stick-small",
      preferences.get("wildbow-stick") === "small",
    );
    document.body.classList.toggle(
      "stick-large",
      preferences.get("wildbow-stick") === "large",
    );
  },
});
bindAction($("friends-open"), () => progression.open("friends"));
bindAction($("leaderboard-open"), () => progression.open("leaderboard"));
const authResult = query.get("auth");
if (authResult) {
  const clean = new URL(location.href);
  clean.searchParams.delete("auth");
  history.replaceState(null, "", clean);
  setTimeout(() => {
    progression.open("profile");
    document.querySelector(".collection-status").textContent =
      authResult === "connected"
        ? "Hesabın bağlandı. Profilin cihazlar arasında kullanılabilir."
        : "Hesap bağlantısı tamamlanamadı. Misafir profilinle devam edebilirsin.";
  }, 100);
}
progression.refresh();
$("match-format").value = format;
function updateFormat() {
  format = formatKey($("match-format").value);
  preferences.set("wildbow-format", format);
  text(
    "format-note",
    FORMATS[format].battleRoyale
      ? FORMATS[format].teams
        ? "16 ikili takım · Takım arkadaşın yaşarsa 15 sn sonra geri dön"
        : "32 oyuncu · Alan daralır · Son hayatta kalan kazanır"
      : FORMATS[format].duel
        ? FORMATS[format].progression === false
          ? "Eşit başlangıç · Botsuz · Rastgele yetenek yok"
          : "1v1 · Kristal, yetenek ve ikmal · Botsuz"
        : FORMATS[format].teams
          ? `${FORMATS[format].teams} takım · Dost ateşi kapalı · 4 dakika`
          : format === "round"
            ? "4 dakika · Eleme, asist ve sunak puanı"
            : "Kristalleri topla, yeteneklerini geliştir.",
  );
}
$("match-format").addEventListener("change", () => {
  updateFormat();
  if (FORMATS[format].ranked && cloudflare) {
    mode = "online";
    setRoomAccess(false);
  }
  setMode(mode);
});
updateFormat();
$("room-code").value = roomCode(query.get("room") || "arena") || "arena";
show("server-address", !cloudflare);
show("room-field", cloudflare);
$("player-name").value = preferences.get("wildbow-name") || "Gezgin";
for (const [i, s] of SKINS.entries()) {
  const b = document.createElement("button");
  b.className = "skin" + (i === skin ? " selected" : "");
  b.style.setProperty("--skin", "#" + s.body.toString(16));
  b.setAttribute("aria-label", s.name);
  b.setAttribute("aria-pressed", String(i === skin));
  b.addEventListener("click", () => {
    skin = i;
    preferences.set("wildbow-skin", String(skin));
    for (const [j, e] of [...$("skins").children].entries()) {
      e.classList.toggle("selected", j === i);
      e.setAttribute("aria-pressed", String(j === i));
    }
  });
  $("skins").append(b);
}
function setMode(next) {
  if (joining) joiningTransport?.close();
  mode = next;
  $("practice-mode").classList.toggle("selected", mode === "practice");
  $("online-mode").classList.toggle("selected", mode === "online");
  show("server-field", mode === "online");
  show("room-access", cloudflare && mode === "online");
  show(
    "lobby-network",
    mode === "online" && (!cloudflare || !FORMATS[format].ranked),
  );
  text(
    "network-summary",
    cloudflare ? "Arkadaşlarınla oyna" : "Sunucu bağlantısı",
  );
  if (mode === "online" && (!cloudflare || privateRoom))
    $("lobby-network").open = true;
  for (const id of ["practice-mode", "online-mode"])
    $(id).setAttribute(
      "aria-pressed",
      String($(id).classList.contains("selected")),
    );
  text(
    "join-status",
    mode === "practice"
      ? "Botlarla anında oyna · Hesap gerekmez"
      : cloudflare
        ? privateRoom
          ? "Davet bağlantısını paylaş, aynı arenada buluş."
          : "Uygun bir arenaya otomatik katıl."
        : "Gerçek oyuncular · Sunucu bağlantısı gerekir",
  );
  text(
    "server-label",
    mode === "practice"
      ? `Yerel arena · ${practiceBots(format)} bot`
      : `Online · En fazla ${FORMATS[format].capacity} oyuncu`,
  );
}
let privateRoom = !!query.get("room") && query.get("match") !== "quick";
function setRoomAccess(privateMatch) {
  privateRoom = FORMATS[format].ranked ? false : privateMatch;
  if (cloudflare) $("lobby-network").open = privateRoom;
  show("room-field", cloudflare && privateRoom);
  $("quick-match").setAttribute("aria-pressed", String(!privateRoom));
  $("friend-room").setAttribute("aria-pressed", String(privateRoom));
  $("quick-match").classList.toggle("selected", !privateRoom);
  $("friend-room").classList.toggle("selected", privateRoom);
  setMode(mode);
}
bindAction($("quick-match"), () => setRoomAccess(false));
bindAction($("friend-room"), () => {
  if (!query.get("room") && $("room-code").value === "arena")
    $("room-code").value = `friends-${crypto.randomUUID().slice(0, 6)}`;
  setRoomAccess(true);
});
$("practice-mode").onclick = () => setMode("practice");
$("online-mode").onclick = () => setMode("online");
setMode(cloudflare ? "online" : "practice");
setRoomAccess(privateRoom);
bindAction($("copy-invite"), async () => {
  const room = roomCode($("room-code").value);
  if (!room) {
    text("join-status", "Oda kodu 3–24 harf, rakam veya tire içermeli.");
    return;
  }
  // An app invite opens the same room in a browser on the public site.
  const invite = new URL(appBuild ? appServer : location.href);
  invite.searchParams.set("room", room);
  invite.searchParams.set("format", format);
  invite.searchParams.delete("match");
  // A shared external/static frontend must retain its explicit server adapter.
  if (query.get("network")) invite.searchParams.set("network", "websocket");
  try {
    await navigator.clipboard.writeText(invite.href);
    text("join-status", "Davet bağlantısı kopyalandı.");
  } catch {
    text("join-status", "Adres çubuğundaki bağlantıyı paylaşabilirsin.");
    history.replaceState(null, "", invite);
  }
});
function syncSound() {
  for (const b of document.querySelectorAll(".sound-button")) {
    b.textContent = audio.enabled ? "♫" : "♩";
    b.setAttribute("aria-pressed", String(audio.enabled));
    b.title = audio.enabled ? "Sesi kapat" : "Sesi aç";
  }
}
for (const b of document.querySelectorAll(".sound-button"))
  bindAction(b, () => {
    audio.toggle();
    syncSound();
  });
syncSound();
function syncAutoFire() {
  $("auto-fire").setAttribute("aria-pressed", String(controls.autoFire));
  text("auto-fire-label", controls.autoFire ? "OTO AÇIK" : "OTO KAPALI");
  $("auto-fire").title = controls.autoFire
    ? "Otomatik atışı kapat"
    : "Otomatik atışı aç · tek elle oyna";
}
controls.setAutoFire(preferences.get("wildbow-auto-fire") === "true");
function setControls(oneHanded, persist = true) {
  controls.setOneHanded(oneHanded);
  if (!oneHanded)
    controls.setAutoFire(preferences.get("wildbow-auto-fire") === "true");
  if (persist)
    saveControlMode({
      touch: matchMedia("(pointer: coarse)").matches,
      mode: oneHanded ? "onehand" : "classic",
      set: preferences.set,
    });
  document.body.classList.toggle("onehand", oneHanded);
  for (const [id, selected] of [
    ["classic-controls", !oneHanded],
    ["onehand-controls", oneHanded],
  ]) {
    $(id).classList.toggle("selected", selected);
    $(id).setAttribute("aria-pressed", String(selected));
  }
  text(
    "controls-hint",
    oneHanded
      ? "Çek: yürü · ϟ hedefine çek: atıl · Can azalınca otomatik iyileş."
      : "İki joystick veya klavye ve fare ile kontrol sende.",
  );
  syncAutoFire();
}
bindAction($("classic-controls"), () => setControls(false));
bindAction($("onehand-controls"), () => setControls(true));
setControls(
  controlModeFor({
    touch: matchMedia("(pointer: coarse)").matches,
    get: preferences.get,
  }) === "onehand",
  false,
);
syncAutoFire();
bindAction($("auto-fire"), () => {
  audio.unlock();
  controls.setAutoFire(!controls.autoFire);
  preferences.set("wildbow-auto-fire", String(controls.autoFire));
  syncAutoFire();
});
let focusBeforeHelp = null;
function help(open) {
  if (open) focusBeforeHelp = document.activeElement;
  show("help", open);
  controls.active = playing && !open;
  if (open) {
    controls.reset();
    $("help-close").focus();
  } else focusBeforeHelp?.focus();
}
$("help-open").onclick = async () => {
  if (joining || playing) return;
  tutorialReturn = {
    format,
    mode,
    privateRoom,
    overpull: controls.overpullDash,
  };
  format = "arena";
  mode = "practice";
  // Make the dash lesson reachable even if this optional assist is disabled.
  // The saved preference and regular match controls are restored on exit.
  if (controls.oneHanded) controls.overpullDash = true;
  await join(true);
  if (!playing) restoreTutorialLobby();
};

$("help-close").onclick = () => help(false);
addEventListener("keydown", (e) => {
  if (e.code === "Escape" && !$("help").classList.contains("hidden"))
    help(false);
  if (
    playing &&
    !e.repeat &&
    choicesKey &&
    ["Digit1", "Digit2", "Digit3"].includes(e.code)
  ) {
    const b = $("upgrade-options").children[Number(e.code.slice(-1)) - 1];
    b?.click();
  }
});
controls.onDashTarget = (point) => {
  show(
    "dash-target",
    !!point && playing && controls.oneHanded && matchAllowsInput(state?.match),
  );
  if (point) {
    text("dash-target", cooldownText(point.cooldown, true) || "ϟ");
    $("dash-target").classList.toggle("cooldown", point.cooldown > 0);
    $("dash-target").style.left = `${point.x}px`;
    $("dash-target").style.top = `${point.y}px`;
  }
};
function toast(message) {
  text("toast", message);
  show("toast", true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show("toast", false), 1100);
}
// Players this device blocked: their names read "Okçu" everywhere and their
// emotes are hidden. Kept on the device; reports go to the server instead.
const nameKey = (name) => String(name).toLocaleLowerCase("tr");
const blocked = new Set(
  (() => {
    try {
      const saved = JSON.parse(preferences.get("wildbow-blocked") || "[]");
      return Array.isArray(saved)
        ? saved.filter((n) => typeof n === "string").slice(-100)
        : [];
    } catch {
      return [];
    }
  })(),
);
const reported = new Set();
const blockedName = (name) =>
  typeof name === "string" && blocked.has(nameKey(name))
    ? REPLACEMENT_NAME
    : name;
/** Idempotent: snapshots may reuse roster objects across ticks. */
function maskBlocked(list) {
  for (const p of list || []) {
    const real = p.originalName ?? p.name;
    if (p.id !== myId && !p.bot && blocked.has(nameKey(real))) {
      p.originalName = real;
      p.name = REPLACEMENT_NAME;
    } else if (p.originalName !== undefined) {
      p.name = p.originalName;
      delete p.originalName;
    }
  }
}
function renderPlayers() {
  const others = (state?.roster || []).filter((p) => !p.bot && p.id !== myId);
  if (!others.length) {
    const empty = document.createElement("p");
    empty.textContent = "Bu arenada başka oyuncu yok.";
    $("players-list").replaceChildren(empty);
    return;
  }
  $("players-list").replaceChildren(
    ...others.map((p) => {
      const real = p.originalName ?? p.name,
        key = nameKey(real);
      const row = document.createElement("div");
      row.className = "player-row";
      const name = document.createElement("span");
      name.textContent = real;
      const block = document.createElement("button");
      block.type = "button";
      block.textContent = blocked.has(key) ? "Engeli kaldır" : "Engelle";
      bindAction(block, () => {
        if (blocked.has(key)) blocked.delete(key);
        else blocked.add(key);
        preferences.set("wildbow-blocked", JSON.stringify([...blocked]));
        maskBlocked(state?.players);
        maskBlocked(state?.roster);
        renderPlayers();
      });
      const report = document.createElement("button");
      report.type = "button";
      report.disabled = reported.has(p.id);
      report.textContent = reported.has(p.id) ? "Bildirildi" : "Bildir";
      bindAction(report, () => {
        transport?.report(p.id);
        reported.add(p.id);
        toast("Bildirim gönderildi · Teşekkürler");
        renderPlayers();
      });
      row.append(name, block, report);
      return row;
    }),
  );
}
bindAction($("players-open"), () => {
  const open = $("players-list").classList.contains("hidden");
  show("players-list", open);
  if (open) renderPlayers();
});
function consume(next) {
  state = next;
  maskBlocked(next.players);
  maskBlocked(next.roster);
  maskBlocked(next.match?.results);
  if (!playing) return;
  const me = next.players.find((p) => p.id === myId);
  if (me) {
    controls.latestState = next;
    controls.latestMe = me;
    controls.active =
      me.alive &&
      (!next.match || next.match.phase !== "results") &&
      $("help").classList.contains("hidden");
  }
  for (const e of next.events || []) {
    if (e.type === "emote" && Object.hasOwn(EMOTES, e.key)) {
      if (
        next.players.find((p) => p.id === e.owner)?.originalName !== undefined
      )
        continue;
      scene.feedback.show(
        e.owner,
        EMOTES[e.key].icon,
        "emote",
        null,
        EMOTE_RULES.duration,
      );
    } else if (e.type === "kill") {
      const row = document.createElement("div");
      row.className = "kill-entry";
      const b = document.createElement("b");
      b.textContent = blockedName(e.killer);
      row.append(b, document.createTextNode("  ↗  " + blockedName(e.name)));
      $("kill-feed").replaceChildren(row);
      if (e.owner) {
        scene.feedback.kill(e.owner, e.x, e.z);
        if (Number.isFinite(e.x) && Number.isFinite(e.z))
          scene.burst(e.x, e.z, 0xff9970, 12);
      }
      setTimeout(() => row.remove(), 5500);
    } else if (e.type === "hit" && e.kind !== "poison") {
      scene.burst(e.x, e.z, 0xf4c98b, 7);
      if (e.critical) scene.feedback.show(e.owner, "HeadShot", "critical");
      if (e.owner === myId || e.target === myId) {
        audio.play("hit");
        if (e.target === myId && preferences.get("wildbow-haptics") !== "false")
          haptic();
      }
    } else if (e.type === "leech") {
      scene.feedback.show(e.owner, `+${e.amount.toFixed(1)}`, "heal");
    } else if (e.type === "lootDrop") {
      toast("↓ İkmal paraşütü · Haritada işaretli");
    } else if (e.type === "lootClaim") {
      scene.burst(e.x, e.z, 0x91dce7, 14);
      if (e.owner === myId) toast("↓ İkmal alındı · +1 seviye");
    } else if (e.type === "shot") {
      if (e.owner === myId) {
        audio.play("shot");
      }
    } else if (
      e.type === "blast" ||
      e.type === "frost" ||
      e.type === "ricochet"
    ) {
      scene.burst(
        e.x,
        e.z,
        e.type === "blast"
          ? 0xffbd73
          : e.type === "frost"
            ? 0x9ce6fa
            : 0xeee9be,
        e.type === "blast" ? 12 : 5,
      );
    } else if (e.type === "buff") {
      const buff = POWERUPS[e.key];
      if (buff) scene.burst(e.x, e.z, buff.color, 12);
      if (buff && e.owner === myId) {
        audio.play("level");
        toast(`${buff.icon} ${buff.description} · 15s`);
      }
    } else if (e.type === "gem" && e.owner === myId) {
      scene.burst(e.x, e.z, e.rare ? 0xffd680 : 0xd1f59b, e.rare ? 12 : 4);
      if (e.rare) toast("✧ +60 XP");
      audio.play("gem");
    } else if (e.type === "guardHit") {
      scene.burst(e.x, e.z, 0xbde0ff, 6);
    } else if (e.type === "shrineStart" || e.type === "shrineClaim") {
      scene.burst(0, 0, 0xffd278, 16);
      toast(
        e.type === "shrineStart"
          ? "✧ Orman Sunağı açıldı · Haritaya bak"
          : "✧ Sunak ele geçirildi",
      );
    } else if (e.type === "heal") {
      scene.burst(e.x, e.z, 0xa8efa1, 14);
      scene.feedback.show(e.owner, "+ CAN", "heal");
      if (e.owner === myId) {
        audio.play("heal");
        toast("CAN YENİLENDİ");
      }
    } else if (e.type === "dash") {
      scene.burst(e.x, e.z, 0xdbedbc, 6);
      if (e.owner === myId) audio.play("dash");
    }
  }
}
async function join(isTutorial = false) {
  if (joining) return;
  joining = true;
  $("play").setAttribute("aria-busy", "true");
  $("play").querySelector("b").textContent = "İPTAL ET";
  $("play").querySelector("span").textContent = "×";
  audio.unlock();
  const name = $("player-name").value.trim() || "Gezgin";
  preferences.set("wildbow-name", name);
  let candidate,
    retryCandidate,
    connectionAttempt = 1;
  try {
    if (mode === "online") {
      let url = $("server-url").value.trim();
      if (!url) throw new Error("Çok oyunculu mod için bir sunucu adresi gir.");
      const parsed = new URL(url);
      if (!["https:", "http:"].includes(parsed.protocol))
        throw new Error("Geçerli bir HTTP(S) sunucu adresi gir.");
      if (location.protocol === "https:" && parsed.protocol !== "https:")
        throw new Error("Bu sayfada güvenli bir HTTPS sunucusu gerekiyor.");
      url = parsed.origin;
      preferences.set("wildbow-server", url);
      text("join-status", "Arenaya bağlanılıyor…");
      const onDisconnect = () => {
        leave();
        text(
          "join-status",
          "Bağlantı kesildi. Tekrar katılabilir veya antrenmanı seçebilirsin.",
        );
      };
      if (cloudflare) {
        const room = roomCode($("room-code").value);
        if (!room)
          throw new Error("Oda kodu 3–24 harf, rakam veya tire içermeli.");
        retryCandidate = () =>
          new WebSocketTransport(url, consume, onDisconnect, {
            room,
            matchmake: FORMATS[format].ranked || !privateRoom,
            viewRadius: scene.networkRadius(),
            responsiveInputs: true,
            format,
            onProgress: (stage) => {
              const label = {
                matchmaking: "Uygun arena aranıyor",
                connecting: "Arena bağlantısı kuruluyor",
                joining: "Oyuncu hazırlanıyor",
              }[stage];
              text(
                "join-status",
                `${label}${connectionAttempt > 1 ? " · 2. deneme" : ""}…`,
              );
            },
          });
        candidate = retryCandidate();
      } else candidate = new SocketTransport(url, consume, onDisconnect);
    } else candidate = new LocalTransport(format);
    const connectOptions = {
      format,
      room: privateRoom ? roomCode($("room-code").value) : undefined,
      profileToken:
        cloudflare && mode === "online" ? progression.token : undefined,
      cosmetics: progression.equipped,
    };
    let welcome;
    for (;;) {
      joiningTransport = candidate;
      candidate.onProfile = (next) => progression.apply(next);
      try {
        welcome = await candidate.connect(name, skin, connectOptions);
        break;
      } catch (error) {
        candidate.close();
        if (!retryCandidate || connectionAttempt >= 2 || !error.retryable)
          throw error;
        connectionAttempt++;
        candidate = retryCandidate();
      }
    }
    scene.setMap(welcome.obstacles);
    if (cloudflare && candidate.online) {
      const invite = new URL(location.href);
      invite.searchParams.set("room", welcome.room);
      invite.searchParams.set("format", format);
      if (!privateRoom) invite.searchParams.set("match", "quick");
      else invite.searchParams.delete("match");
      $("room-code").value = welcome.room;
      history.replaceState(null, "", invite);
    }
    transport = candidate;
    myId = welcome.id;
    playing = true;
    clearTimeout(toastTimer);
    show("toast", false);
    tutorial.stop();
    if (isTutorial) tutorial.start(controls.oneHanded, true, true);
    performanceMonitor.reset();
    autoQuality.reset();
    resultKey = "";
    controls.active = true;
    controls.reset();
    if (controls.oneHanded) controls.setAutoFire(true);
    syncAutoFire();
    lastLevel = 1;
    choicesKey = "";
    accumulator = 0;
    state = transport.online ? null : transport.world.snapshot(myId);
    show("lobby", false);
    show("hud", true);
    document.body.classList.add("playing");
    text("connection", transport.online ? "ONLINE" : "YEREL");
    panels.close();
    keepAwake(true);
  } catch (error) {
    candidate?.close();
    text("join-status", error.message);
  } finally {
    joining = false;
    joiningTransport = null;
    $("play").removeAttribute("aria-busy");
    $("play").querySelector("b").textContent = "OYNA";
    $("play").querySelector("span").textContent = "↗";
  }
}
$("play").onclick = () => {
  if (joining) joiningTransport?.close();
  else join();
};
$("player-name").addEventListener("input", () => {
  preferences.set("wildbow-name", $("player-name").value);
});
$("player-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("player-name").blur();
  }
});
function restoreTutorialLobby() {
  if (!tutorialReturn) return;
  controls.overpullDash = tutorialReturn.overpull;
  ({ format, mode, privateRoom } = tutorialReturn);
  tutorialReturn = null;
  $("match-format").value = format;
  setRoomAccess(privateRoom);
}
function leave() {
  keepAwake(false);
  reported.clear();
  show("players-list", false);
  emotes.reset();
  audio.stopAll();
  playing = false;
  tutorial.stop();
  show("dash-target", false);
  performanceMonitor.reset();
  controls.active = false;
  controls.reset();
  transport?.close();
  transport = null;
  myId = null;
  panels.close();
  state = atHome.snapshot();
  scene.setMap(atHome.obstacles);
  for (const id of ["hud", "death", "upgrades", "help", "round-results"])
    show(id, false);
  show("lobby", true);
  document.body.classList.remove("playing");
  restoreTutorialLobby();
  $("kill-feed").replaceChildren();
  killStreak.update(0, false);
  text(
    "join-status",
    mode === "practice"
      ? "Botlarla anında oyna · Hesap gerekmez"
      : "Çok oyunculu arenaya yeniden katılabilirsin.",
  );
}
bindAction($("exit"), leave);
bindAction($("back-lobby"), leave);
bindAction($("results-exit"), leave);
bindAction($("rematch"), () => transport?.rematch());
bindAction($("reroll"), () => transport?.reroll());
bindAction($("respawn"), () => {
  transport?.respawn();
  controls.reset();
});
function updateHud(current) {
  const me = current?.players.find((p) => p.id === myId);
  if (!me) {
    killStreak.update(0, false);
    return;
  }
  tutorial.observe(me);
  text(
    "room-human-count",
    `${current.roster?.filter((p) => !p.bot).length || 0} oyuncu · ${current.roster?.filter((p) => p.bot).length || 0} bot`,
  );
  killStreak.update(
    current.roster?.find((p) => p.id === myId)?.killStreak || 0,
    me.alive,
  );
  const match = current.match;
  const finished = match?.phase === "results";
  const outsideZone = !!(
    match?.zone &&
    me.alive &&
    Math.hypot(me.x - match.zone.x, me.z - match.zone.z) > match.zone.radius
  );
  show("match-status", !!match);
  if (match) {
    const seconds = Math.max(0, match.remaining);
    const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    const team = me.team != null ? match.teams[me.team] : null;
    text(
      "match-status",
      !!match.zone
        ? match.phase === "waiting"
          ? `Battle Royale · ${match.remaining} sn sonra`
          : `${match.survivingTeams != null ? match.survivingTeams + " TAKIM · " : ""}${match.survivors} CANLI · ${outsideZone ? "ALANA GİR" : match.zone.shrinking ? "Alan daralıyor" : `Daralmaya ${match.zone.remaining ?? 20} sn`}`
        : match.phase === "waiting"
          ? "Rakip bekleniyor…"
          : `${time}${team ? `\n${team.symbol} ${team.name} · ${team.score}` : " · Tur " + match.round}`,
    );
  }
  $("match-status").classList.toggle("storm-warning", outsideZone);
  show("round-results", finished);
  if (finished) {
    controls.active = false;
    controls.reset();
    const key = `${match.format}:${match.round}`;
    text(
      "round-countdown",
      `Yeni maç ${match.remaining} sn sonra · ${match.votes.length} oyuncu hazır`,
    );
    $("rematch").disabled = match.votes.includes(myId);
    if (key !== resultKey) {
      resultKey = key;
      audio.play("level");
      $("rematch").focus();
      const top = [...match.teams].sort((a, b) => b.score - a.score);
      text(
        "round-winner",
        !!match.zone
          ? match.winnerId
            ? match.winnerTeam != null
              ? `${TEAMS[match.winnerTeam].name} takımı kazandı`
              : `${match.results.find((p) => p.id === match.winnerId)?.name || "Son okçu"} kazandı`
            : "Hayatta kalan yok · Berabere"
          : top.length
            ? top[0].score === top[1]?.score
              ? "Takımlar berabere"
              : `${top[0].symbol} ${top[0].name} kazandı`
            : !match.results.length ||
                match.results[0].points === match.results[1]?.points
              ? "Berabere"
              : `${match.results[0].name} kazandı`,
      );
      const rows = [
        {
          name: "OKÇU",
          kills: "E",
          assists: "A",
          points: !!match.zone ? "SIRA" : "PUAN",
          heading: true,
        },
        ...match.results,
      ];
      $("round-ranking").replaceChildren(
        ...rows.map((p) => {
          const row = document.createElement("div");
          row.className =
            "results-row" +
            (p.id === myId ? " me" : "") +
            (p.heading ? " heading" : "");
          for (const value of [
            p.team != null ? `${TEAMS[p.team].symbol} ${p.name}` : p.name,
            p.kills,
            p.assists,
            !!match.zone && !p.heading ? `#${p.placement}` : p.points,
          ]) {
            const cell = document.createElement("span");
            cell.textContent = value;
            row.append(cell);
          }
          return row;
        }),
      );
      text(
        "round-reward",
        transport.online && cloudflare
          ? "En az 30 sn katıldığın maçlardan 20+ yaprak kazanırsın. Ödüllerin profiline kaydedilir."
          : transport.online
            ? "Maç tamamlandı."
            : "Antrenman tamamlandı. Yaprak ve başarımlar online maçlarda kazanılır.",
      );
    }
  } else resultKey = "";
  $("reroll").disabled = !!me.rerolled;
  $("reroll").title = me.rerolled
    ? "Yenileme hakkı kullanıldı"
    : "Kartları yenile · Maçta bir kez";
  text("hud-name", me.name);
  text("level", me.level);
  text("kills", me.kills);
  text("health-text", `${Math.ceil(me.hp)} / ${me.maxHp}`);
  const buff = me.alive && me.buffTime > 0 ? POWERUPS[me.buffType] : null;
  show("buff-status", !!buff);
  if (buff) {
    text("buff-status", `${buff.icon} ${Math.ceil(me.buffTime)}s`);
    $("buff-status").style.color = buff.color;
    $("buff-status").setAttribute(
      "aria-label",
      `${buff.name}: ${buff.description}, ${Math.ceil(me.buffTime)} saniye`,
    );
    $("buff-status").title = `${buff.name}: ${buff.description}`;
  }
  $("health-fill").style.width = `${(me.hp / me.maxHp) * 100}%`;
  $("xp-fill").style.width = `${(me.xp / (me.level * 55)) * 100}%`;
  text("xp-text", `${me.xp} / ${me.level * 55}`);
  text("xp-remaining", `${Math.max(0, me.level * 55 - me.xp)} XP kaldı`);
  text("dash-time", cooldownText(me.dashCd, true));
  $("dash").classList.toggle("cooldown", me.dashCd > 0);
  text("heal-time", cooldownText(me.healCd));
  $("heal").classList.toggle("cooldown", me.healCd > 0 || me.hp >= me.maxHp);
  text(
    "dash-label",
    controls.oneHanded && controls.overpullDash ? "UZAT · ATIL" : "ATIL",
  );
  text(
    "heal-label",
    controls.oneHanded && controls.autoHeal ? "OTO · +25" : "+25 CAN",
  );
  $("health-fill").classList.toggle("critical", me.hp < me.maxHp * 0.3);
  const abilitiesAllowed = me.alive && matchAllowsInput(current.match);
  $("dash").disabled = !abilitiesAllowed || me.dashCd > 0;
  $("heal").disabled = !abilitiesAllowed || me.healCd > 0 || me.hp >= me.maxHp;
  $("dash").title = !abilitiesAllowed
    ? "Karşılaşma başladığında atılabilirsin"
    : me.dashCd > 0
      ? `Atılma ${cooldownText(me.dashCd, true)} sn sonra hazır`
      : "Atıl · Space / sağ tık";
  $("heal").title =
    me.hp >= me.maxHp
      ? "Canın dolu"
      : me.healCd > 0
        ? `Can yenileme ${cooldownText(me.healCd)} sn sonra hazır`
        : "25'e kadar can yenile · E";
  const charge = Math.round(me.charge * 100);
  document
    .querySelector(".arena-charge")
    .classList.toggle("hidden", charge <= 0);
  text("charge-percent", charge + "%");
  $("charge-fill").style.width = charge + "%";
  const autoTarget =
    controls.isTouch || controls.autoFire
      ? presentationTarget(me, current.players, scene.obstacles)
      : null;
  text(
    "charge-hint",
    charge >= 98
      ? "TAM GERİLİM · BIRAK VE AT"
      : controls.isTouch || controls.autoFire
        ? charge > 0
          ? "BIRAK: HIZLI OK"
          : me.shotCd > 0.04
            ? `YENİ ATIŞ: ${me.shotCd.toFixed(1)}s`
            : autoTarget
              ? `OTO HEDEF: ${autoTarget.name}`
              : "DOKUN: OTO ATIŞ · ÇEK: NİŞAN"
        : "BASILI TUT · BIRAK VE AT",
  );
  text(
    "player-status",
    me.spawnShield > 0
      ? "DOĞUŞ KALKANI"
      : me.hidden
        ? "ÇALIDA GİZLENDİN"
        : buff
          ? `${buff.icon} ${buff.description} · ${Math.ceil(me.buffTime)}s`
          : controls.oneHanded && controls.autoHeal
            ? me.healCd > 0
              ? `CAN DESTEĞİ · ${cooldownText(me.healCd)} sn`
              : "CAN DESTEĞİ HAZIR · %35'TE OTO"
            : "İZİNİ BIRAK",
  );
  const measuredPing =
    Number.isFinite(transport.ping) &&
    transport.ping >= 0 &&
    Number.isFinite(transport.pingMeasuredAt);
  $("connection").title = !transport.online
    ? "Botlarla antrenman"
    : !measuredPing
      ? "Gecikme ölçülüyor…"
      : performance.now() - transport.pingMeasuredAt > 15000
        ? `Son gecikme: ${transport.ping} ms · Eski ölçüm`
        : `Gecikme: ${transport.ping} ms`;
  const ranking = [...(current.roster || current.players)].sort((a, b) =>
    match ? (b.matchPoints || 0) - (a.matchPoints || 0) : b.score - a.score,
  );
  const teams = match?.teams?.length
    ? [...match.teams].sort((a, b) => b.score - a.score || a.id - b.id)
    : null;
  text(
    "my-rank",
    Math.max(
      1,
      teams
        ? teams.findIndex((t) => t.id === me.team) + 1
        : ranking.findIndex((p) => p.id === myId) + 1,
    ),
  );
  const sorted = teams
    ? teams.map((t) => ({ ...t, team: t.id, matchPoints: t.score }))
    : ranking.slice(0, 3);
  const leadersKey = JSON.stringify([
    !!match,
    myId,
    me.team,
    sorted.map((p) => [
      p.id,
      p.name,
      p.team,
      p.skin,
      match ? p.matchPoints : p.score,
    ]),
  ]);
  if ($("leaders").dataset.key !== leadersKey) {
    $("leaders").dataset.key = leadersKey;
    $("leaders").replaceChildren(
      ...sorted.map((p, i) => {
        const row = document.createElement("div");
        const self = teams ? p.id === me.team : p.id === myId;
        row.className = "arena-leader-row" + (self ? " me" : "");
        const rank = document.createElement("span");
        rank.className = "rank";
        rank.textContent = String(i + 1).padStart(2, "0");
        const dot = document.createElement("span");
        dot.className = "swatch";
        dot.style.background =
          p.team != null
            ? TEAMS[p.team].color
            : "#" + SKINS[p.skin].body.toString(16);
        const name = document.createElement("span");
        name.textContent =
          (p.team != null ? TEAMS[p.team].symbol + " " : "") +
          p.name +
          (self ? (teams ? " · biz" : " · sen") : "");
        const score = document.createElement("span");
        score.className = "score";
        score.textContent = match ? p.matchPoints || 0 : p.score;
        row.append(rank, dot, name, score);
        return row;
      }),
    );
  }
  const humans = ranking.filter((p) => !p.bot).length,
    bots = ranking.length - humans;
  text("population", `${humans} OYUNCU${bots ? ` · ${bots} BOT` : ""}`);
  const keys = Object.keys(me.upgrades)
    .sort()
    .map((k) => `${k}:${me.upgrades[k]}`)
    .join(",");
  if ($("upgrade-tray").dataset.keys !== keys) {
    $("upgrade-tray").dataset.keys = keys;
    $("upgrade-tray").replaceChildren(
      ...Object.entries(me.upgrades).map(([k, v]) => {
        const e = document.createElement("span");
        e.className = "arena-upgrade-tag";
        e.textContent = UPGRADES[k].icon + (v > 1 ? v : "");
        e.title = UPGRADES[k].name + ": " + v;
        return e;
      }),
    );
  }
  if (me.level > lastLevel) {
    audio.play("level");
    // A message that explains the level (e.g. a supply drop) takes priority.
    if (me.choices.length && $("toast").classList.contains("hidden"))
      toast(`✧ SEVİYE ${me.level} · Kart seç`);
    lastLevel = me.level;
  }
  const ck =
    me.alive && me.choices.length
      ? `${me.level}:${me.pending}:${me.choices.join(",")}`
      : "";
  if (ck !== choicesKey) {
    choicesKey = ck;
    text("upgrade-count", me.pending > 1 ? `+${me.pending - 1}` : "");
    show("upgrades", !!ck);
    // Cards never pause the fight. A shrinking bar shows when the authority
    // will pick the ★ recommended card for a player who keeps on fighting.
    const timer = document.createElement("i");
    // End slightly early: online the cards arrive after the authority's
    // offer, and a tap after its deadline would lose to the automatic pick.
    timer.style.animationDuration = `${Math.max(1, RULES.upgradeAutoPick - 0.5)}s`;
    $("upgrade-timer").replaceChildren(timer);
    const recommended = recommendUpgrade(me.choices, me.upgrades, me.level);
    $("upgrade-options").replaceChildren(
      ...me.choices.map((key, i) => {
        const u = UPGRADES[key],
          b = document.createElement("button");
        if (i === recommended) {
          b.classList.add("recommended");
          const badge = document.createElement("span");
          badge.className = "perk-star";
          badge.textContent = "★";
          b.append(badge);
        }
        for (const [tag, cls, value] of [
          ["span", "perk-icon", u.icon],
          ["span", "perk-key", `${i + 1}`],
          ["strong", "perk-name", u.name],
          ["span", "perk-value", PERK_SUMMARY[key][0]],
          ["small", "perk-note", PERK_SUMMARY[key][1]],
        ]) {
          const el = document.createElement(tag);
          el.className = cls;
          el.textContent = value;
          b.append(el);
        }
        b.setAttribute(
          "aria-label",
          `${u.name}: ${u.description}${i === recommended ? " · Önerilen, süre bitince seçilir" : ""}`,
        );
        b.title = u.description;
        bindAction(
          b,
          () => {
            transport.choose(key);
            // Hide at once; the next snapshot brings any queued offer back.
            show("upgrades", false);
          },
          // In the thumb zone a drag that starts on a card is walking, not
          // choosing: hand that finger straight to the movement stick.
          { onDrag: (event, start) => controls.walkFrom(event, start) },
        );
        return b;
      }),
    );
  }
  show("death", !me.alive && !finished);
  if (!me.alive) {
    text(
      "death-summary",
      `${me.kills} eleme · ${me.assists || 0} asist · Seviye ${me.level}${me.lastDeath ? ` · Son vuruş: ${blockedName(me.lastDeath.killer)} (${me.lastDeath.amount})` : ""}`,
    );
    $("respawn").disabled = !!match?.zone || me.respawnIn > 0.05;
    $("respawn").firstChild.textContent = !!match?.zone
      ? match.reviveDelay &&
        current.roster?.some(
          (p) => p.id !== myId && p.alive && p.team === me.team,
        )
        ? `Takım arkadaşın yaşarsa ${Math.ceil(me.respawnIn)} sn sonra dönersin `
        : match.reviveDelay
          ? "Takım elendi · Yeni turu bekle "
          : "Elendin · Yeni turu bekle "
      : me.respawnIn > 0.05
        ? `${Math.ceil(me.respawnIn)} sn sonra arenaya dönüyorsun `
        : "Yeniden doğ ";
    // Keep the loop flowing: return automatically as soon as the authority
    // allows it. Retry once a second in case an online request crossed the
    // timer boundary; "Ana menüye dön" stays available meanwhile.
    if (
      !finished &&
      !match?.zone &&
      me.respawnIn <= 0.05 &&
      performance.now() - respawnRequestedAt > 1000
    ) {
      respawnRequestedAt = performance.now();
      transport.respawn();
      controls.reset();
    }
  } else respawnRequestedAt = -Infinity;
  const ctx = $("minimap").getContext("2d"),
    size = 160,
    scale = size / RULES.size;
  if (minimapMapKey !== scene.mapKey) {
    minimapMapKey = scene.mapKey;
    minimapBackground = document.createElement("canvas");
    minimapBackground.width = minimapBackground.height = size;
    const background = minimapBackground.getContext("2d");
    background.fillStyle = "#203e2b";
    background.fillRect(0, 0, size, size);
    background.strokeStyle = "#8fb26a22";
    background.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      background.beginPath();
      background.moveTo(i * 40, 0);
      background.lineTo(i * 40, size);
      background.moveTo(0, i * 40);
      background.lineTo(size, i * 40);
      background.stroke();
    }
    background.fillStyle = "#8fab6b77";
    for (const o of scene.obstacles || []) {
      background.beginPath();
      background.arc(
        (o.x + 42) * scale,
        (o.z + 42) * scale,
        o.r * scale,
        0,
        Math.PI * 2,
      );
      background.fill();
    }
  }
  ctx.drawImage(minimapBackground, 0, 0);
  ctx.lineWidth = 1;
  for (const orb of current.orbs) {
    if (!orb.rare) continue;
    const x = (orb.x + 42) * scale,
      y = (orb.z + 42) * scale;
    ctx.strokeStyle = "#ffd278bb";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 6 + Math.sin(performance.now() / 350) * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffd278";
    ctx.strokeStyle = "#152b20";
    ctx.beginPath();
    ctx.moveTo(x, y - 4.2);
    ctx.lineTo(x + 4.2, y);
    ctx.lineTo(x, y + 4.2);
    ctx.lineTo(x - 4.2, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  for (const drop of current.objective?.drops || []) {
    ctx.fillStyle = "#a9eafa";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      drop.landed ? "▣" : "↓",
      (drop.x + 42) * scale,
      (drop.z + 42) * scale + 4,
    );
  }
  for (const site of current.powerups || []) {
    const spec = POWERUPS[site.key];
    if (!spec) continue;
    const x = (site.x + 42) * scale,
      y = (site.z + 42) * scale;
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = spec.color;
    ctx.fillStyle = site.cooldown > 0 ? "#203e2b" : spec.color;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (site.cooldown <= 0) {
      ctx.fillStyle = "#12251f";
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(spec.icon, x, y + 3);
    }
  }
  if (match?.zone) {
    const { x, z, radius } = match.zone;
    ctx.save();
    ctx.fillStyle = "#d8465544";
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.arc(
      (x + 42) * scale,
      (z + 42) * scale,
      radius * scale,
      0,
      Math.PI * 2,
      true,
    );
    ctx.fill("evenodd");
    ctx.strokeStyle = "#a5eeff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc((x + 42) * scale, (z + 42) * scale, radius * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const p of current.players) {
    if (!p.alive) continue;
    ctx.fillStyle =
      p.id === myId
        ? "#e2f7b3"
        : p.team != null
          ? TEAMS[p.team].color
          : "#e0ad7a";
    ctx.beginPath();
    ctx.arc(
      (p.x + 42) * scale,
      (p.z + 42) * scale,
      p.id === myId ? 3 : 1.7,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.strokeStyle = "#d7b17e88";
  if (
    current.objective &&
    (current.objective.active || current.objective.remaining <= 10)
  ) {
    ctx.fillStyle = current.objective.contested ? "#f58b83" : "#ffd278";
    ctx.font = "bold 15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("✧", 80, 85);
  }
  ctx.strokeRect(0.5, 0.5, 159, 159);
}
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) {
    renderCadence.reset();
    lastTime = now;
    return;
  }
  // Draw on whole display refreshes (90 Hz: every frame, 120/144 Hz: every
  // second one) so motion never judders; the lobby idles near 30 FPS.
  // Input networking has its independent timer below.
  if (!renderCadence.due(now, playing ? 60 : 30)) return;
  const elapsed = now - lastTime;
  const dt = Math.max(0, Math.min(elapsed / 1000, 0.1));
  lastTime = now;
  if (playing && qualityPreference === "balanced") {
    const step = autoQuality.observe(
      elapsed,
      renderCadence.expectedInterval(60),
    );
    if (step !== null) {
      preferences.set("wildbow-auto-quality", String(step));
      applyQuality();
    }
  }
  // Background mobile tabs stop sending input, allowing abandoned Cloudflare
  // sessions to expire instead of leaving a bot arena running indefinitely.
  if (cloudflare && playing && transport?.online && document.hidden) return;
  accumulator += dt;
  while (accumulator >= 1 / RULES.tick) {
    if (playing && transport && !transport.online) {
      const me = state?.players.find((p) => p.id === myId);
      const next = transport.step(controls.sample(me, state, scene.obstacles));
      if (next) consume(next);
    } else if (!playing) {
      atHome.step();
      state = atHome.snapshot();
    }
    accumulator -= 1 / RULES.tick;
  }
  pumpOnlineInput();
  const view =
    playing && transport
      ? transport.view(accumulator * RULES.tick) || state
      : state;
  const me = view?.players.find((p) => p.id === myId);
  const target =
    playing && (controls.isTouch || controls.autoFire) && me?.alive
      ? controls.charge
        ? selectTarget(me, view.players, scene.obstacles, {
            angle: controls.angle,
            cone: 0.16,
          })
        : presentationTarget(me, view.players, scene.obstacles)
      : null;
  scene.autoFire = controls.autoFire;
  scene.render(view, myId, dt, playing, target?.id);
  if (playing) performanceMonitor.frame(now, transport);
  if (playing && now - hudAt > 90) {
    updateHud(state);
    hudAt = now;
  }
}
document.addEventListener("visibilitychange", () => {
  performanceMonitor.reset();
  autoQuality.reset();
  renderCadence.reset();
  lastTime = performance.now();
});
// Online input runs on a fixed 30 Hz schedule. Each frame (and a backup timer
// for when a busy GPU delays frames) sends every tick that is due, stamped with
// its scheduled time. Timer jitter therefore never changes the local archer's
// on-screen speed, and slow rendering cannot trip the server's stale watchdog.
const INPUT_INTERVAL = 1000 / RULES.tick;
let inputDueAt = null;
function pumpOnlineInput(now = performance.now()) {
  if (!playing || !transport?.online || document.hidden) {
    inputDueAt = null;
    return;
  }
  // Start, or resynchronise after a stall instead of bursting old ticks.
  if (inputDueAt === null || now - inputDueAt > 4 * INPUT_INTERVAL)
    inputDueAt = now;
  for (let sent = 0; now >= inputDueAt && sent < 3; sent++) {
    const me =
      transport.localPose() || state?.players.find((p) => p.id === myId);
    transport.step(controls.sample(me, state, scene.obstacles), inputDueAt);
    inputDueAt += INPUT_INTERVAL;
  }
}
setInterval(pumpOnlineInput, INPUT_INTERVAL / 2);
controls.onNoTarget = () => toast("Hedef yok");
addEventListener("resize", () =>
  transport?.updateView?.(scene.networkRadius()),
);
async function startPresentation() {
  try {
    // Build the real avatar hierarchy/instance colours without a cold GPU draw.
    // Preparing hidden buff/shield/label variants under the loading screen
    // avoids synchronous shader compilation in that draw or the first fight.
    // This does not advance the world or connect a player to an online room.
    scene.render(state, null, 0, false, null, false);
    await warmupRenderer(scene.renderer, scene.scene, scene.camera);
    for (const avatar of scene.players.values())
      scene.renderer.initTexture(avatar.tex);
    // Use the normal framebuffer: an offscreen target would prepare different
    // colour-space shader variants. No world tick or online join has occurred.
    scene.render(state, null, 0, false);
  } catch (error) {
    // Shader diagnostics remain enabled. A failed optional warmup must never
    // leave a supported browser stuck on the opening screen.
    console.warn("Shader preparation could not finish", error);
  } finally {
    lastTime = performance.now();
    show("loading", false);
    show("lobby", true);
    requestAnimationFrame(frame);
    hideSplash();
  }
}
// Android back closes the open sheet, then leaves the match; in the lobby it
// sends the app to the background. Leaving the app drops held fingers.
setupNativeShell({
  onBack() {
    if (!$("help").classList.contains("hidden")) help(false);
    else if (!$("collection").classList.contains("hidden"))
      $("collection-close").click();
    else if (playing) leave();
    else return false;
    return true;
  },
  onBackground() {
    controls.reset();
    audio.stopAll();
  },
});
startPresentation();
// Offline caching is optional. Sandboxed frames and app WebViews (a later
// iOS/Android shell) can throw just from reading navigator.serviceWorker.
try {
  if (!nativeApp && "serviceWorker" in navigator && import.meta.env.PROD)
    navigator.serviceWorker
      .register(new URL("sw.js", document.baseURI))
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        registration.active?.postMessage({
          type: "CACHE_ASSETS",
          urls: performance
            .getEntriesByType("resource")
            .map((entry) => entry.name),
        });
      })
      .catch(() => {});
} catch {
  /* Play without the offline cache. */
}
// Deliberately expose no mutable world or socket on window.
