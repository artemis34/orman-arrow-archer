/** Archer names are the only text players show each other. Offensive names
 * (Turkish and English) are replaced before anyone else can see them: in
 * every room, on the profile and on the leaderboards. It is a filter, not a
 * guarantee; reported names are handled by people (see docs/app-store.md). */
export const REPLACEMENT_NAME = "Okçu";

/** Whole words only: these short roots are also parts of ordinary words
 * (e.g. "klasik", "götürmek", "analiz"). */
const WORDS = new Set([
  "aq",
  "amk",
  "amq",
  "oc",
  "pic",
  "got",
  "sik",
  "sikik",
  "ibne",
  "ipne",
  "gavat",
  "yavsak",
  "pust",
  "pezo",
  "kahpe",
  "dick",
  "cock",
  "ass",
  "fag",
  "cum",
  "sex",
  "nazi",
  "rape",
]);
/** Distinctive enough to match anywhere, even inside other letters. */
const FRAGMENTS = [
  "orospu",
  "orosbu",
  "yarrak",
  "yarak",
  "amcik",
  "aminak",
  "siktir",
  "sikim",
  "sikis",
  "sikiy",
  "siker",
  "sikey",
  "sokay",
  "pezevenk",
  "kaltak",
  "surtuk",
  "kevase",
  "gotveren",
  "gotlek",
  "fuck",
  "shit",
  "bitch",
  "cunt",
  "nigg",
  "nigr",
  "faggot",
  "whore",
  "slut",
  "pussy",
  "porn",
  "hitler",
  "dildo",
  "penis",
  "vagina",
  "asshole",
  "bastard",
  "motherf",
  "retard",
];
const LEET = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
  "!": "i",
};

/** Lowercase, strip Turkish accents and leetspeak. Both the plain form and
 * one with repeated letters collapsed ("fuuuck") are checked. */
function forms(name) {
  const plain = String(name)
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$!]/g, (c) => LEET[c]);
  return [plain, plain.replace(/([a-z])\1+/g, "$1")];
}

function offensiveForm(folded) {
  const words = folded.split(/[^a-z]+/).filter(Boolean);
  if (words.some((word) => WORDS.has(word))) return true;
  const joined = words.join("");
  // "s.i.k" or "a m k" spelled out with separators.
  if (
    words.length > 1 &&
    words.every((w) => w.length === 1) &&
    WORDS.has(joined)
  )
    return true;
  return FRAGMENTS.some((fragment) => joined.includes(fragment));
}

export function offensiveName(name) {
  return forms(name).some(offensiveForm);
}

/** The name to store and show: cleaned, at most 16 characters, never offensive. */
export function safeName(value, fallback = "Gezgin") {
  const name =
    (typeof value === "string" ? value : fallback)
      .replace(/[<>\x00-\x1f]/g, "")
      .trim()
      .slice(0, 16) || fallback;
  return offensiveName(name) ? REPLACEMENT_NAME : name;
}
