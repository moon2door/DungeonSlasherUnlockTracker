export const tagsOf = (item) => item.tags.split(",").map((tag) => tag.trim());
export const artifactBag = "a38";
export const gearSlots = { attack: 6, buff: 2, artifact: 6 };

export function gearSlot(item, temporary = {}) {
  if (item.key[0] === "s") return tagsOf(item).includes("버프") ? "buff" : "attack";
  if (item.key === artifactBag) return "bag";
  return temporary[item.id] ? "used" : "artifact";
}

const forbidden = {
  Slayer: ["마법"], Gunslinger: ["근접", "메인"], Wizard: ["근접", "물리"], Ronin: ["주문"],
  Werewolf: ["서브"], Assassin: ["화염", "냉기", "번개", "신성"], Guardian: ["조준"],
  Predator: ["서브"], Shaman: ["근접"], Dragonian: ["냉기"], Vampire: ["냉기", "신성"],
  Doppel: ["서브"], HighRoller: ["근접", "저주"], Inquisitor: ["냉기"],
};

export function allowsSkill(character, skill) {
  const tags = tagsOf(skill);
  if (forbidden[character]?.some((tag) => tags.includes(tag))) return false;
  if (tags.includes("버프") || tags.includes("인챈트")) return true;
  if (character === "Mercenary") return tags.includes("근접");
  if (character === "Hunter") return tags.includes("조준") || tags.includes("투사체");
  return true;
}

export function resolveParty(snapshot, choice) {
  const { characters, pets } = snapshot.equipment;
  const character = characters.find((c) => c.id === (choice?.character ?? snapshot.routeState.lastCharacter)) ?? characters[0];
  const weapon = character.weapons.find((w) => w.id === choice?.weapon) ?? character.weapons[0];
  const pet = pets.find((p) => p.id === choice?.pet);
  const owned = snapshot.routeState.characters[character.id];
  const unconfirmed = [];
  if (!owned?.unlocked) unconfirmed.push(character.name);
  if (weapon.id !== 0 && !owned?.weapons.includes(weapon.id)) unconfirmed.push(weapon.name);
  if (pet && !snapshot.routeState.pets.includes(pet.id)) unconfirmed.push(pet.name);
  const traits = { ...weapon.tags };
  for (const [tag, count] of Object.entries(pet?.tags ?? {})) traits[tag] = (traits[tag] ?? 0) + count;
  return { character, weapon, pet, traits, unconfirmed,
    choice: { character: character.id, weapon: weapon.id, pet: pet?.id ?? null },
    label: [character.name, weapon.name, pet?.name ?? "펫 미장착"].join(" · ") };
}

// A bounded knapsack for each independent set of slots. Keep only the cheapest
// way to reach a given set of trait totals before moving to the next slot type.
export function fitBuild(entries, party, requirements, mandatory, bonuses, costOf, temporary = {}, prefer = () => 0) {
  const goals = Object.entries(requirements).filter(([, target]) => target > 0);
  const fixed = [...new Set(mandatory)].map((key) => entries.get(key)).filter(Boolean);
  const kind = (item) => gearSlot(item, temporary);
  const fixedKeys = new Set(fixed.map((item) => item.key));
  const limits = { ...gearSlots, artifact: gearSlots.artifact + Number(fixedKeys.has(artifactBag)), used: 1, bag: 1 };
  const negative = fixedKeys.has("a288");
  const elements = ["화염", "냉기", "독", "출혈", "암흑", "번개"];
  const gain = (item, tag) => {
    if (tag.startsWith("유물/"))
      return Number(item.key[0] === "a" && kind(item) === "artifact" && tagsOf(item).includes(tag.slice(3)));
    if (tag === "물리 서브")
      return Number(item.key[0] === "s" && ["물리", "서브"].every((part) => tagsOf(item).includes(part)));
    if (item.key[0] === "a") return bonuses[item.id]?.[tag] ?? Number(temporary[item.id] === tag);
    if (tag.startsWith("공격/") && (kind(item) !== "attack" || tagsOf(item).includes("인챈트"))) return 0;
    return Number(tagsOf(item).includes(tag.replace(/^(스킬|공격)\//, "")));
  };
  const forbiddenByGear = (item) => item.key[0] === "s" &&
    ((!allowsSkill(party.character.id, item)) || (fixedKeys.has("a35") && tagsOf(item).includes("서브")) ||
      (fixedKeys.has("a88") && !tagsOf(item).includes("신성")));
  const remaining = { ...limits };
  for (const item of fixed) remaining[kind(item)]--;
  if (Object.values(remaining).some((n) => n < 0) || fixed.some(forbiddenByGear)) return null;
  const totals = goals.map(([tag, target]) => Math.min(target, (party.traits[tag] ?? 0)
    - Number(negative && elements.includes(tag)) + fixed.reduce((sum, item) => sum + gain(item, tag), 0)));
  const initial = { totals, score: 0, extra: [] };
  const full = (v) => goals.every(([, target], i) => v[i] >= target);
  const result = (state) => ({ items: [...fixed, ...state.extra], missing: Object.fromEntries(
    goals.map(([tag, target], i) => [tag, target - state.totals[i]]).filter(([, n]) => n > 0)), score: state.score });
  if (full(totals)) return result(initial);
  const candidates = { attack: [], buff: [], artifact: [], used: [] };
  for (const item of entries.values()) {
    if (fixedKeys.has(item.key) || (item.key[0] !== "a" && item.key[0] !== "s")) continue;
    if (item.key[0] === "a" && ((!bonuses[item.id] && !temporary[item.id] &&
      !goals.some(([tag]) => tag.startsWith("유물/"))) || item.id === 88 ||
      (item.id === 288 && goals.some(([tag]) => elements.includes(tag))))) continue;
    const slot = kind(item);
    if (!candidates[slot] || !remaining[slot] || forbiddenByGear(item)) continue;
    const gains = goals.map(([tag]) => gain(item, tag));
    if (!gains.some(Boolean)) continue;
    const cost = costOf(item);
    if (Number.isFinite(cost)) candidates[slot].push({ item, gains,
      cost: cost * 1000 + (slot === "used" ? 35 : slot === "artifact" ? 2 : 3) - prefer(item) });
  }
  let states = new Map([[totals.join(","), initial]]);
  const keep = (map, key, next) => { if (!map.has(key) || map.get(key).score > next.score) map.set(key, next); };
  for (const [slot, options] of Object.entries(candidates)) {
    const layers = [states, ...Array.from({ length: remaining[slot] }, () => new Map())];
    for (const { item, gains, cost } of options) {
      for (let n = layers.length - 1; n > 0; n--) {
        for (const [prevKey, previous] of layers[n - 1]) {
          const v = previous.totals.map((total, i) => Math.min(goals[i][1], total + gains[i]));
          const key = v.join(",");
          if (key !== prevKey && (!layers[n].has(key) || layers[n].get(key).score > previous.score + cost))
            layers[n].set(key, { totals: v, score: previous.score + cost, extra: [...previous.extra, item] });
        }
      }
    }
    states = new Map();
    for (const layer of layers) for (const [key, state] of layer) keep(states, key, state);
  }
  const deficit = (state) => goals.reduce((n, [, target], i) => n + Math.max(0, target - state.totals[i]), 0);
  let best = initial;
  for (const state of states.values()) {
    if (deficit(state) < deficit(best) || (deficit(state) === deficit(best) && state.score < best.score)) best = state;
  }
  return result(best);
}
