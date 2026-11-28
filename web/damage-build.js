import { chooseTier, countTraits, elements, scoreBuild } from "./build-score.js";
import { allowsSkill, artifactBag, gearSlot, gearSlots, tagsOf } from "./party.js";
import { fullNormal, modeAllowed, requiredSkillUpgrades, skillModes, special } from "./skill-upgrades.js";
import { artifactTraits, temporaryTraits } from "./unlock-loadouts.js";

// Starting points from played builds. The score and the player's available gear
// decide which parts survive the search.
const themes = [
  { tags: ["연쇄", "번개"], skills: [4, 16, 7, 37, 98, 55, 22], relics: [246, 373, 193, 30, 370, 247, 59, 26, 227],
    core: ["s16", "s98", "s7", "a193"] },
  { tags: ["번개", "주문"], skills: [5, 16, 7, 37, 98, 22, 55], relics: [24, 193, 247, 30, 54, 286] },
  { tags: ["폭탄"], skills: [21, 20, 55, 43, 102, 70, 38, 47], relics: [331, 286, 237, 248, 30, 134, 287] },
  { tags: ["독"], skills: [28, 103, 91, 29, 2, 26, 12, 19], relics: [66, 278, 165, 57, 366, 112, 111] },
  { tags: ["화염"], skills: [78, 104, 17, 64, 25, 21, 14], relics: [179, 73, 278, 253, 306] },
  { tags: ["냉기"], skills: [68, 47, 18, 34, 76, 93, 24], relics: [129, 286, 158, 168, 39] },
  { tags: ["신성"], skills: [83, 6, 66, 97, 13, 43, 88, 46], relics: [88, 288, 33, 34, 261, 262, 313] },
  { tags: ["출혈"], skills: [47, 48, 52, 3, 0, 58, 73, 62], relics: [75, 165, 110, 9, 278] },
  { tags: ["암흑", "조준"], skills: [38, 47, 50, 11, 74, 65, 85, 94], relics: [166, 278, 331, 165, 30, 286, 110] },
];

const blockingRelics = new Set([35, 88, 90, 104, 227, 288]);
const extraEffects = new Set([29, 30, 54, 66, 72, 75, 110, 129, 143, 148, 160, 161, 166, 237, 247,
  253, 278, 282, 286, 331, 366, 370, 373]);
const numericEffects = ["power", "chance", "haste", "cooldown", "count", "countScale", "chain", "duration",
  "attack", "speed", "crit", "scale"];
const repeatable = (pick) => pick.slot === "attack" && ["메인", "서브"].some((tag) => pick.tags.has(tag));

function prepare(item, combat, mode) {
  const stat = (item.key[0] === "s" ? combat.skills[item.id] : combat.artifacts[item.id]) ?? {};
  const slot = gearSlot(item, temporaryTraits);
  return { item, key: item.key, id: item.id, stat, tags: new Set(tagsOf(item)), mode,
    slot: slot === "artifact" && stat.used ? "used" : slot,
    signature: item.key + (mode?.mask ? "." + mode.mask : "") };
}

function fits(pick, equipped, allowRepeatedSpecial) {
  return !equipped.some((other) => other.key === pick.key
    && (!repeatable(pick) || (!allowRepeatedSpecial && (pick.mode.mask & special) && (other.mode.mask & special))));
}

function publicPick(pick, seenSpecial) {
  if (!pick.mode?.mask) return pick.item;
  const isSpecial = Boolean(pick.mode.mask & special);
  const repeated = isSpecial && seenSpecial.has(pick.key);
  if (isSpecial) seenSpecial.add(pick.key);
  return { ...pick.item, upgrade: { mask: pick.mode.mask,
    normal: pick.mode.normal, special: isSpecial,
    notes: repeated ? [...pick.mode.notes, "같은 스킬의 추가 특수 개조 · 일곱 번째 편지로 획득"] : pick.mode.notes } };
}

function themePriority(theme, focus, gear, party) {
  return theme.tags.reduce((sum, tag) => sum
    + (focus[tag] ?? focus["스킬/" + tag] ?? focus["공격/" + tag] ?? 0)
    + gear.filter((x) => x.tags.has(tag)).length + (party.traits[tag] ?? 0), 0);
}

export function damageLoadout(snapshot, entries, run, known = new Set()) {
  const combat = snapshot.combat;
  const required = run.build.items;
  if (!combat) return { required, optional: [] };
  const allowed = (item) => item.unlocked || known.has(item.key);
  const targets = new Set(run.tasks.map(({ key }) => key));
  const modes = new Map(Object.entries(combat.skills).map(([id, stat]) => [Number(id), skillModes(stat)]));
  const baseGear = required.map((item) => prepare(item, combat));
  const minimum = requiredSkillUpgrades(run.tasks, baseGear);
  const beforePandora = targets.has("a194");
  const late = run.tasks.some((task) => task.rank >= 30);
  const boss = run.tasks.some((task) => /보스|호테프|베네딕트|템펠|아크론|켈시|폭탄마/.test(task.action));
  const letter = entries.get("a220");
  const repeatedSpecial = Boolean(letter && allowed(letter) && !targets.has(letter.key) && run.tasks.some((task) => task.rank >= letter.chapter));
  const canFit = (pick, items) => (!beforePandora || pick.key[0] !== "s" || !items.some((x) => x.key === pick.key))
    && fits(pick, items, repeatedSpecial);
  const rankedModes = new Map();
  function variants(item) {
    if (rankedModes.has(item.key)) return rankedModes.get(item.key);
    let picks;
    if (item.key[0] === "s") {
      const available = modes.get(item.id) ?? skillModes({});
      const permitted = available.filter((mode) => modeAllowed(mode, minimum.get(item.key), beforePandora));
      picks = (permitted.length ? permitted : available.slice(0, 1)).map((mode) => prepare(item, combat, mode));
    } else {
      picks = [prepare(item, combat)];
    }
    rankedModes.set(item.key, picks);
    return picks;
  }
  const requiredKeys = new Set(required.map((x) => x.key));
  const gear = required.map((item) => {
    const choices = variants(item);
    return choices.find((pick) => pick.mode?.mask === fullNormal && late) ?? choices[0];
  });
  const lockedRelics = new Set(gear.filter((x) => x.slot === "artifact").map((x) => x.id));
  const namedKills = run.tasks.filter((task) => /스킬.{0,35}(?:로|[을를]\s*(?:이용|사용)해)\s*적|막타/.test(task.action));
  const killSkills = new Set(gear.filter((x) => x.slot === "attack"
    && namedKills.some((task) => task.action.includes(x.item.name))).map((x) => x.key));
  const activeSkills = new Set(gear.filter((x) => x.key[0] === "s" && run.tasks.some((task) =>
    /시전|사용하세요|재발동|적에게 피해/.test(task.action) && task.action.includes(x.item.name))).map((x) => x.key));
  const focusTags = Object.keys(run.req).map((tag) => tag.replace(/^(?:공격|스킬|유물)\//, ""));
  if (focusTags.includes("연쇄") && requiredKeys.has("s4")) focusTags.push("번개");
  const poisonGoal = run.tasks.some((task) => /중독.{0,7}(?:상태이상|대미지|막타|피해)/.test(task.action));
  const focus = { keys: killSkills, active: activeSkills, dice: Boolean(run.req["물리 서브"]), tags: focusTags,
    status: poisonGoal ? "독" : undefined };
  const pool = [...entries.values()].filter((item) => allowed(item) && !targets.has(item.key)
    && (item.key[0] === "a" || item.key[0] === "s" && allowsSkill(run.party.character.id, item)))
    .map((item) => variants(item)[0]).filter((pick) => {
      if (requiredKeys.has(pick.key) && !repeatable(pick)) return false;
      if (pick.slot === "artifact") return !blockingRelics.has(pick.id)
        && (extraEffects.has(pick.id) || numericEffects.some((key) => pick.stat[key]) || artifactTraits[pick.id]);
      if (pick.slot !== "attack" && pick.slot !== "buff") return false;
      if (lockedRelics.has(35) && pick.tags.has("서브") || lockedRelics.has(88) && !pick.tags.has("신성")) return false;
      return pick.slot === "buff" || pick.tags.has("인챈트") || !killSkills.size || killSkills.has(pick.key);
    });
  const bag = entries.get(artifactBag);
  const limits = { ...gearSlots, artifact: gearSlots.artifact + Number(requiredKeys.has(artifactBag) || bag && allowed(bag)) };
  if (lockedRelics.has(227)) limits.attack = Math.min(limits.attack, 3);
  const free = { ...limits };
  for (const { slot } of gear) if (slot in free) free[slot]--;

  const candidates = pool.filter((x) => free[x.slot] > 0).flatMap((pick) => variants(pick.item));
  const bySlot = Object.fromEntries(Object.keys(free).map((slot) => [slot, candidates.filter((pick) => pick.slot === slot)]));
  const cache = new Map();
  const goals = {
    normal: targets.has("a47") ? 3 : 0,
    complete: targets.has("a80") ? 3 : 0,
    special: targets.has("a187") ? 6 : targets.has("a275") ? 4 : 0,
    equipped: beforePandora ? 5 : 0,
  };
  function value(loadout) {
    const key = loadout.map((pick) => pick.signature).join(",");
    if (cache.has(key)) return cache.get(key);
    const damage = scoreBuild(loadout, combat, run.party, focus, late, boss, modes);
    let normalCount = 0, completeCount = 0, specialCount = 0, occupied = 0, effort = 0;
    for (const { mode } of loadout) {
      if (!mode) continue;
      occupied++;
      normalCount += mode.normal;
      completeCount += Number(mode.normal === 3);
      specialCount += Number(Boolean(mode.mask & special));
      effort += mode.normal * (late ? .01 : .052) + (mode.mask & special ? late ? .024 : .17 : 0);
    }
    // Early routes assign less weight to damage that depends on finding
    // upgrades. A required upgrade is still always included when available.
    const progress = Math.min(goals.normal, normalCount) + Math.min(goals.complete, completeCount)
      + Math.min(goals.special, specialCount) + Math.min(goals.equipped, occupied - specialCount);
    const result = damage * (1 + .6 * progress) / (1 + effort);
    if (cache.size < 24000) cache.set(key, result);
    return result;
  }

  function tuneModes(loadout) {
    let current = value(loadout);
    for (const i of loadout.keys()) {
      const original = loadout[i];
      if (!original.mode) continue;
      const other = loadout.filter((_, index) => i !== index);
      for (const variant of variants(original.item)) {
        if (!canFit(variant, other)) continue;
        const test = [...loadout];
        test[i] = variant;
        const score = value(test);
        if (score > current + .0001) { loadout[i] = variant; current = score; }
      }
    }
    return current;
  }

  tuneModes(gear);
  const base = Math.max(1, value(gear));
  const groups = themes.map((theme) => ({ theme, rank: themePriority(theme, run.req, gear, run.party) }))
    .sort((a, b) => b.rank - a.rank);
  const lanes = [{ theme: null, pool: candidates }];
  // Search each elemental or damage theme, and let the final refinement
  // consider off-theme relics or skills from the same full pool.
  for (const { theme } of groups) {
    const seedPool = candidates.filter((pick) => theme.tags.some((tag) => pick.tags.has(tag))
      || (pick.slot === "artifact" ? theme.relics.includes(pick.id) || !pick.stat.tags?.length : theme.skills.includes(pick.id)));
    if (seedPool.some((pick) => pick.slot === "attack")) lanes.push({ theme, pool: seedPool });
  }
  if (late && focusTags.includes("연쇄") && requiredKeys.has("s4")) {
    const theme = themes[0];
    for (const keys of [theme.core.slice(0, 2), theme.core]) {
      const wanted = keys.filter((key) => !requiredKeys.has(key));
      const core = wanted.map((key) => candidates.find((pick) => pick.key === key && (!pick.mode || pick.mode.mask === 7)));
      if (core.length && core.every(Boolean) && Object.keys(free).every((slot) => core.filter((pick) => pick.slot === slot).length <= free[slot]))
        lanes.push({ theme, pool: candidates, core });
    }
  }
  const leftHand = entries.get("a227");
  if (leftHand && allowed(leftHand) && !targets.has("a227") && !requiredKeys.has("a227")
      && free.artifact > 0 && limits.attack - free.attack <= 3) {
    lanes.push({ theme: null, pool: candidates, core: variants(leftHand), limited: true });
  }
  if (free.artifact > 0) {
    for (const id of [35, 88, 90, 104, 288]) {
      const item = entries.get("a" + id);
      if (!item || !allowed(item) || targets.has(item.key) || requiredKeys.has(item.key)) continue;
      if (id === 288 && elements.some((tag) => tag !== "신성" && run.req[tag])) continue;
      if (!Number.isFinite(value([...gear, ...variants(item)]))) continue;
      const options = id === 35 ? candidates.filter((pick) => !pick.tags.has("서브") || pick.slot === "artifact")
        : id === 88 ? candidates.filter((pick) => pick.tags.has("신성") || pick.slot === "artifact") : candidates;
      lanes.push({ theme: null, pool: options, core: variants(item) });
    }
  }

  function fill(items, remaining, search, priority = () => 0) {
    let current = value(items) + priority(items);
    for (;;) {
      let chosen = null, high = current + .0001;
      for (const pick of search) {
        if (remaining[pick.slot] <= 0 || !canFit(pick, items)) continue;
        const test = [...items, pick];
        const score = value(test) + priority(test);
        if (score > high) { high = score; chosen = pick; }
      }
      if (!chosen) break;
      items.push(chosen);
      remaining[chosen.slot]--;
      current = high;
    }
  }
  const partials = [];
  for (const { theme, pool: options, core = [], limited } of lanes) {
    const loadout = [...gear, ...core];
    const remaining = { ...free };
    for (const pick of core) remaining[pick.slot]--;
    if (limited) remaining.attack = Math.min(remaining.attack, 3 - (limits.attack - free.attack));
    const themeBonus = (items) => theme ? base * .014 * items.reduce((n, x) =>
      n + Number((x.slot === "artifact" ? theme.relics : theme.skills).includes(x.id)), 0) : 0;
    fill(loadout, remaining, options, themeBonus);
    tuneModes(loadout);
    partials.push({ loadout, limited, score: value(loadout) });
  }
  partials.sort((a, b) => b.score - a.score);
  let best = [...gear], bestScore = value(best);
  for (const result of partials.slice(0, 4)) {
    const { loadout, limited } = result;
    let current = value(loadout);
    const topSwaps = [];
    for (let i = gear.length; i < loadout.length; i++) {
      const currentPick = loadout[i];
      if (currentPick.key === "a227") continue;
      const other = loadout.filter((_, index) => i !== index);
      let bestSwap = null, swapScore = -Infinity;
      for (const pick of bySlot[currentPick.slot]) {
        if (!canFit(pick, other) || pick.signature === currentPick.signature) continue;
        const test = [...loadout];
        test[i] = pick;
        const score = value(test);
        if (score > swapScore) { bestSwap = pick; swapScore = score; }
      }
      if (bestSwap && swapScore > current + .0001) {
        loadout[i] = bestSwap;
        current = swapScore;
      } else if (bestSwap) {
        topSwaps.push({ slot: i, pick: bestSwap });
      }
    }
    // A pair can unlock an elemental tier that is invisible to a single swap.
    for (const [i, first] of topSwaps.entries()) {
      for (const next of topSwaps.slice(i + 1)) {
        const test = loadout.filter((_, index) => index !== first.slot && index !== next.slot);
        if (!canFit(first.pick, test) || !canFit(next.pick, [...test, first.pick])) continue;
        const trial = [...loadout];
        trial[first.slot] = first.pick;
        trial[next.slot] = next.pick;
        const score = value(trial);
        if (score > current + .0001) {
          loadout[first.slot] = first.pick;
          loadout[next.slot] = next.pick;
          current = score;
        }
      }
    }
    const left = { ...limits };
    if (limited) left.attack = 3;
    for (const { slot } of loadout) if (slot in left) left[slot]--;
    fill(loadout, left, candidates);
    current = tuneModes(loadout);
    if (current > bestScore) { best = loadout; bestScore = current; }
  }

  for (let i = best.length - 1; i >= gear.length; i--) {
    if (best[i].key === "a227") continue;
    const rest = best.filter((_, index) => i !== index);
    const score = value(rest);
    if (score >= bestScore - .0001) { best = rest; bestScore = score; }
  }
  const relicOrder = best.filter((x) => x.slot === "artifact");
  const expandedRelic = relicOrder[gearSlots.artifact]?.key;
  const fixed = best.slice(0, gear.length);
  const before = countTraits(fixed, run.party), after = countTraits(best, run.party);
  const bonuses = [...elements, "폭탄", "연쇄"].filter((tag) =>
    chooseTier(combat.traits[tag], after[tag])[0] > (chooseTier(combat.traits[tag], before[tag])[0] ?? 0))
    .slice(0, 3).map((tag) => tag + " " + after[tag]);
  const seenSpecial = new Set();
  const picks = best.map((pick) => publicPick(pick, seenSpecial));
  return { required: picks.slice(0, gear.length), optional: picks.slice(gear.length), expandedRelic,
    bag: expandedRelic && bag ? bag : null, bonuses, consumables: fixed.filter((x) => x.slot === "used").map((x) => x.key) };
}
