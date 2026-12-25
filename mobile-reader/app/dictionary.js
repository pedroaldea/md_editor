import { openZip } from "./zip.js";

// Spanish Wiktionary (CC BY-SA 4.0). See scripts/pack-spanish-dictionary.py.
// All words use the same local resource. Nothing in the request identifies a lookup.
let archive;
const fold = word => word.normalize("NFD").replace(/[\u0301\u0308]/gu, "").normalize("NFC");

export function releaseDictionary() {
  archive = null;
}

export function singleWord(text) {
  const clean = text.normalize("NFC").trim().replace(/^[\p{P}]+|[\p{P}]+$/gu, "");
  return /^[\p{L}]{1,60}$/u.test(clean) ? clean.toLowerCase() : "";
}

async function entries(word) {
  if (!archive) {
    archive = fetch("es.zip").then(response => {
      if (!response.ok) throw Error("dictionary");
      return response.arrayBuffer();
    }).catch(error => {
      archive = null;
      throw error;
    });
  }
  // Each lookup gets a fresh inflation budget. The compressed bytes are shared.
  const zip = await openZip(await archive);
  const key = fold(word);
  const block = zip.names.findLast(first => first <= key);
  if (!block) return [];
  const data = JSON.parse(await zip.readText(block));
  return Object.hasOwn(data, key) ? data[key] : [];
}

export async function definition(word) {
  const options = await entries(word);
  const match = options.find(([name]) => name === word) || options[0];
  if (!match) return null;
  const [form, value] = match;
  if (Array.isArray(value)) return { form, lemma: form, senses: value };
  const base = (await entries(value)).find(([name]) => name === value);
  return base ? { form, lemma: value, senses: base[1] } : null;
}
