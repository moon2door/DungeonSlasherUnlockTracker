import { allowsSkill, artifactBag, gearSlot, gearSlots, tagsOf } from "./party.js";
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

const elements = ["번개", "독", "화염", "냉기", "암흑", "출혈", "신성"];
const blockingRelics = new Set([35, 88, 90, 104, 227, 288]); // Includes reversed controls and disabled skill slots.
const extraEffects = new Set([29, 30, 54, 66, 72, 75, 110, 129, 143, 148, 160, 161, 166, 237, 247,
  253, 278, 282, 286, 331, 366, 370, 373]);
const numericEffects = ["power", "chance", "haste", "cooldown", "count", "countScale", "chain", "duration",
  "attack", "speed", "crit", "scale"];
const percent = (n) => (n ?? 0) / 100;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const chooseTier = (rows, count) => (rows ?? []).findLast(([threshold]) => threshold <= count) ?? [];
function affects(relic, skill) {
  const tags = relic.stat.tags ?? [];
  return relic.stat.any && tags.length ? tags.some((tag) => skill.tags.has(tag)) : tags.every((tag) => skill.tags.has(tag));
}
const repeatable = (pick) => pick.slot === "attack" && ["메인", "서브"].some((tag) => pick.tags.has(tag));

function chainHits(skill, bounces, boss) {
  if (skill.id === 85) return Math.min(12, bounces);
  if (!skill.tags.has("연쇄")) return 1;
  // Use an isolated boss for the base comparison, with spillover in room clears.
  // Chain of Death uses its chain count as repeated hits on the same target.
  return boss ? 1 : 1 + .14 * clamp(bounces - 1, 0, 14);
}

function prepare(item, combat) {
  const stat = (item.key[0] === "s" ? combat.skills[item.id] : combat.artifacts[item.id]) ?? {};
  const slot = gearSlot(item, temporaryTraits);
  return { item, key: item.key, id: item.id, stat, tags: new Set(tagsOf(item)),
    slot: slot === "artifact" && stat.used ? "used" : slot };
}

function countTraits(gear, party) {
  const counts = { ...party.traits };
  const add = (tag, n = 1) => { if (tag) counts[tag] = (counts[tag] ?? 0) + n; };
  const seen = new Set();
  for (const pick of gear) {
    if (seen.has(pick.key)) continue;
    seen.add(pick.key);
    if (pick.key[0] === "s") {
      for (const tag of pick.tags) add(tag);
    } else if (pick.slot === "artifact") {
      for (const [tag, count] of Object.entries(artifactTraits[pick.id] ?? {})) add(tag, count);
    }
  }
  if (gear.some(({ key }) => key === "a288")) for (const tag of elements.slice(0, -1)) add(tag, -1);
  if (gear.some(({ key }) => key === "a287") && gear.some(({ key }) => key === "a286")) add("암흑");
  return counts;
}

function scoreBuild(gear, data, party, focus, late, boss) {
  const counts = countTraits(gear, party);
  const tiers = Object.fromEntries(Object.entries(counts).filter(([tag]) => data.traits[tag])
    .map(([tag, count]) => [tag, chooseTier(data.traits[tag], count)]));
  const relics = gear.filter((x) => x.slot === "artifact");
  const equipped = new Map(relics.map((x) => [x.id, x.stat]));
  const power = (id) => equipped.get(id)?.effectPower ?? 0;
  const skills = gear.filter((x) => x.key[0] === "s");
  const buffs = new Set(skills.filter((x) => x.slot === "buff").map((x) => x.id));
  const shield = late && buffs.has(37) ? data.skills[37] : null;
  const enchants = skills.filter((x) => x.tags.has("인챈트"));
  const lightningStrike = enchants.find((x) => x.id === 98)?.stat;
  const strikeConversion = lightningStrike ? (lightningStrike.power ?? 0) * 100
    + (late ? lightningStrike.extraConversion ?? 0 : 0) : 0;
  const strikePower = late && lightningStrike
    ? Math.min(lightningStrike.conversionPowerCap ?? 0, strikeConversion * (lightningStrike.powerPerConversion ?? 0)) : 0;
  const attacks = skills.filter((x) => x.slot === "attack").slice(0, equipped.has(227) ? 3 : gearSlots.attack)
    .filter((x) => !x.tags.has("인챈트"));
  const bombTypes = new Set(attacks.filter((x) => x.tags.has("폭탄")).map((x) => x.id)).size;
  const physical = tiers["물리"] ?? [], dark = tiers["암흑"] ?? [], divine = tiers["신성"] ?? [];

  // A common boss-fight baseline keeps runs comparable. Cast estimates assume
  // regular basic hits and only partial overlap for spread and bounce attacks.
  const extraAttack = relics.reduce((sum, { stat }) => sum + (stat.attack ?? 0), 0);
  const attack = (1 + extraAttack / 45) * (1 + percent(physical[1]) + (buffs.has(10) ? .10 : 0)
    + (buffs.has(78) ? .05 : 0) + (equipped.has(161) ? (late ? .30 : .15) : 0)
    + (equipped.has(282) ? (late ? .15 : .06) : 0) + (equipped.has(278) ? (late ? .20 : .07) : 0));
  const basicRate = 2.2 * Math.max(.35, 1 + relics.reduce((sum, { stat }) => sum + percent(stat.speed), 0)
    + (buffs.has(7) ? .07 : 0) + (buffs.has(78) ? .05 : 0));
  const critChance = clamp(.15 + percent(physical[2]) + percent(dark[1]) + (enchants.some((x) => x.id === 94) ? .10 : 0)
    + relics.reduce((sum, { stat }) => sum + percent(stat.crit), 0), 0, 1);
  const critDamage = .35 + percent(dark[2]) + percent(power(110));
  const critFactor = 1 + critChance * critDamage;
  const magic = 1 + percent(tiers["마법"]?.[1]);
  const skillCrit = dark[0] ? critFactor : 1;
  const haste = buffs.has(8) ? .10 : 0;
  const chance = (buffs.has(9) ? .05 : 0) + (attacks.some((x) => x.id === 13) ? .035 : 0);
  const flatHit = equipped.has(160) ? (late ? 15 : 5) / 45 : 0;
  const basicPower = 1 + percent(power(143)) + (buffs.has(47) ? .08 : 0) + (buffs.has(38) ? .05 : 0);
  let basicDamage = basicRate * (basicPower * attack * critFactor + flatHit);
  if (buffs.has(48)) basicDamage += basicRate / 5 * 1.6 * attack * skillCrit;
  if (buffs.has(37)) basicDamage += .10 * attack;
  const shieldShocks = shield?.counterInterval ? percent(shield.counterShock) / shield.counterInterval : 0;
  const releases = { 번개: shieldShocks, 독: buffs.has(28) ? basicRate * .2 : 0, 화염: 0, 출혈: buffs.has(48) ? basicRate / 5 : 0, 냉기: 0 };
  const bySkill = [];
  const copies = new Map();
  let curseUptime = 0;
  let assassinateUptime = 0;
  let lightningMark = 0;
  for (const skill of attacks) {
    const { stat, tags, id } = skill;
    if ((equipped.has(35) && tags.has("서브")) || (equipped.has(88) && !tags.has("신성"))) continue;
    if (equipped.has(90) && ["메인", "서브", "소환"].some((tag) => tags.has(tag))) continue;
    const stats = { power: 0, chance: 0, haste: 0, cooldown: 0, count: 0, countScale: 0, chain: 0, duration: 0, scale: 0 };
    let repeat = 1;
    for (const relic of relics) {
      if (!affects(relic, skill)) continue;
      for (const field in stats) stats[field] += relic.stat[field] ?? 0;
      if ([29, 30, 54].includes(relic.id)) repeat += percent(relic.stat.effectChance);
      if (relic.id === 75) repeat++;
    }
    if (equipped.has(148)) stats.power += late ? 25 : 15;
    if (equipped.has(286)) stats.power += late ? 110 : 35;
    const lightning = tags.has("번개");
    const bomb = tags.has("폭탄");
    const summon = tags.has("소환");
    const holy = tags.has("신성");
    const probability = Math.max(.01, .14 + percent(stat.chance) + chance + percent(stats.chance));
    const cooldown = Math.max(.5, ((stat.cooldown || 6) + stats.cooldown) / Math.max(.35, 1 + haste + percent(stats.haste)));
    const duration = ((stat.duration ?? 0) + (late ? stat.extraDuration ?? 0 : 0)) * (1 + percent(stats.duration));
    const cycle = summon ? Math.max(duration, cooldown) : cooldown;
    const casts = tags.has("메인") ? basicRate * (holy && divine[0] ? probability : Math.min(1, probability)) : 1 / cycle;
    if (id === 74) {
      assassinateUptime = Math.min(1, duration * casts);
      continue;
    }
    const count = Math.max(1, ((stat.count || 1) + stats.count)
      * (1 + percent(stats.countScale))) + (bomb ? (tiers["폭탄"]?.[1] ?? 0) + (equipped.get(237)?.effectCount ?? 0) : 0);
    const extraHoly = holy && divine[0] && equipped.has(88) ? Math.min(3, (divine[2] ?? 0) + Number(equipped.has(33))) : 0;
    // The drone's count is already its number of shots, not additional drones.
    const contact = boss && stat.travelSpeed && stat.hitWidth ? Math.min(duration, stat.hitWidth / stat.travelSpeed) : duration;
    const ticks = id !== 50 && stat.interval > 0 && duration > 0
      ? clamp(Math.ceil(contact / stat.interval) * (summon && equipped.has(166) ? 2 : 1), 1, 14) : 1;
    const bounces = (stat.chain ?? 1) + stats.chain + (tiers["연쇄"]?.[1] ?? 0) + (equipped.has(373) ? .65 : 0);
    const connections = chainHits(skill, bounces, boss);
    const chainAmp = tags.has("연쇄") && equipped.has(370) ? 1 + .035 * clamp(connections - 1, 0, 12) : 1;
    // Torn Journal V fires projectiles in different directions. One path is
    // aimed at an isolated boss, with extra hits only in the room-clear estimate.
    const copiesOnTarget = boss && equipped.has(21) && tags.has("투사체") ? 1 : count + extraHoly;
    const hits = Math.max(1, stat.hits ?? 1) * connections * ticks * (1 + .67 * Math.max(0, copiesOnTarget - 1));
    const bomberPower = equipped.has(134) && bomb ? bombTypes >= 6 ? 75 : bombTypes >= 4 ? 25 : 0 : 0;
    const powerBonus = stats.power + bomberPower + strikePower + (bomb ? tiers["폭탄"]?.[2] ?? 0 : 0)
      + (summon ? tiers["소환"]?.[1] ?? 0 : 0)
      + (tags.has("냉기") ? tiers["냉기"]?.[5] ?? 0 : 0)
      + (tags.has("투사체") ? (tiers["투사체"]?.[2] ?? 0) * (tiers["투사체"]?.[3] ?? 0) : 0)
      + (tags.has("근접") ? Math.max(0, stats.scale + (tiers["근접"]?.[1] ?? 0)) * (tiers["근접"]?.[2] ?? 0) : 0)
      + (tags.has("화염") && buffs.has(104) ? 8 : 0);
    const copiesBefore = copies.get(id) ?? 0;
    copies.set(id, copiesBefore + 1);
    const effectiveHits = hits * casts * repeat * ((tags.has("메인") ? .70 : .82) ** copiesBefore);
    const amplitude = Math.max(.05, 1 + percent(powerBonus)) * chainAmp * magic;
    const basePower = (stat.power ?? 0) * (stat.powerScale ?? 1) * (equipped.has(227) ? 2 : 1);
    const damage = effectiveHits * (basePower * amplitude * attack * skillCrit + flatHit);
    if (late && stat.markPower) {
      const covered = Math.min(duration, ticks * (stat.markTime ?? 0));
      lightningMark = Math.max(lightningMark, percent(stat.markPower) * Math.min(1, covered / cycle));
    }
    for (const tag of Object.keys(releases)) {
      if (tags.has(tag)) releases[tag] += effectiveHits * Math.min(1, percent(stat.statusChance)
        + (tag === "번개" ? percent(tiers[tag]?.[1]) : tag === "출혈" ? percent(tiers[tag]?.[1]) : 0));
    }
    if (tags.has("저주") && damage > 0) curseUptime = Math.max(curseUptime, Math.min(1, duration * casts + .25));
    bySkill.push({ skill, damage, lightning });
  }

  const shock = tiers["번개"] ?? [];
  if (lightningStrike) releases["번개"] += basicRate * percent(shock[1]);
  if (enchants.some((x) => x.id === 95)) releases["독"] += basicRate * .15;
  const shockUptime = clamp(releases["번개"] * 1.5, 0, 1);
  const stackLimit = (shock[5] ?? 0) + (late ? lightningStrike?.extraShockStacks ?? 0 : 0);
  const shockBonus = 1 + percent(shock[2]) * Math.min(stackLimit, releases["번개"] * (3 + (shock[4] ?? 0)));
  const curseBonus = 1 + percent(tiers["저주"]?.[2]) * curseUptime;
  const coil = 1 + percent(power(72)) * shockUptime;
  const shieldAmplify = 1 + percent(shield?.shockTargetPower) * shockUptime;
  const execute = dark[4] ? 1 / (1 - percent(dark[4] + (equipped.has(331) ? 5 : 0))) : 1;
  const poison = tiers["독"] ?? [];
  const bleed = tiers["출혈"] ?? [];
  const burn = tiers["화염"] ?? [];
  const poisonDamage = Math.min(7, releases["독"] * (buffs.has(103) ? 1.5 : 1)) * .14 * (1 + percent(poison[1]))
    * (1 + percent((poison[2] ?? 0) + power(66) * .55 + (equipped.has(366) ? 12 : 0))) * (poison[4] || 1);
  const bleedDamage = Math.min(6, releases["출혈"]) * .11 * (1 + percent(bleed[2]));
  const burnDamage = Math.min(4, releases["화염"]) * .16 * (1 + percent(burn[1]));
  const burnBurst = equipped.has(253) ? Math.min(basicRate, releases["화염"]) * .32 : 0;
  const frostDamage = equipped.has(129) ? Math.min(1, releases["냉기"]) * .7 : 0;
  const staticDamage = equipped.has(247) && releases["번개"] > 0
    ? percent(equipped.get(247).effectDamage) * shockUptime * .8 : 0;
  const skillDamage = bySkill.reduce((sum, { skill, damage, lightning }) => {
    const credited = focus.keys.has(skill.key) || focus.dice && skill.tags.has("물리") && skill.tags.has("서브");
    const matching = focus.tags.some((tag) => skill.tags.has(tag));
    return sum + damage * (lightning ? shockBonus * (1 + lightningMark) : 1) * (credited ? 2.6 : matching ? 1.24 : 1);
  }, 0);
  const damage = ((basicDamage + skillDamage + (poisonDamage + bleedDamage + burnDamage + burnBurst + frostDamage + staticDamage) * attack)
    * coil * shieldAmplify * curseBonus * execute * (1 + .10 * assassinateUptime));
  return damage;
}

export function damageLoadout(snapshot, entries, run, known = new Set()) {
  const combat = snapshot.combat;
  const required = run.build.items;
  if (!combat) return { required, optional: [] };
  const permitted = (item) => item.unlocked || known.has(item.key);
  const targets = new Set(run.tasks.map(({ key }) => key));
  const gear = required.map((item) => prepare(item, combat));
  const requiredKeys = new Set(gear.map((x) => x.key));
  const lockedRelics = new Set(gear.filter((x) => x.slot === "artifact").map((x) => x.id));
  const late = run.tasks.some((task) => task.rank >= 30);
  const boss = run.tasks.some((task) => /보스|호테프|베네딕트|템펠|아크론|켈시|폭탄마/.test(task.action));
  const namedKills = run.tasks.filter((task) => /스킬.{0,35}(?:로|[을를]\s*(?:이용|사용)해)\s*적|막타/.test(task.action));
  const killSkills = new Set(gear.filter((x) => x.slot === "attack"
    && namedKills.some((task) => task.action.includes(x.item.name))).map((x) => x.key));
  const focusTags = Object.keys(run.req).map((tag) => tag.replace(/^(?:공격|스킬|유물)\//, ""));
  if (focusTags.includes("연쇄") && requiredKeys.has("s4")) focusTags.push("번개");
  const focus = { keys: killSkills, dice: Boolean(run.req["물리 서브"]), tags: focusTags };
  const pool = [...entries.values()].filter((item) => permitted(item) && !targets.has(item.key)
    && (item.key[0] === "a" || item.key[0] === "s" && allowsSkill(run.party.character.id, item)))
    .map((item) => prepare(item, combat)).filter((pick) => {
      if (requiredKeys.has(pick.key) && !repeatable(pick)) return false;
      if (pick.slot === "artifact") return !blockingRelics.has(pick.id)
        && (extraEffects.has(pick.id) || numericEffects.some((key) => pick.stat[key]) || artifactTraits[pick.id]);
      if (pick.slot !== "attack" && pick.slot !== "buff") return false;
      if (lockedRelics.has(35) && pick.tags.has("서브") || lockedRelics.has(88) && !pick.tags.has("신성")) return false;
      return pick.slot === "buff" || pick.tags.has("인챈트") || !killSkills.size || killSkills.has(pick.key);
    });
  const bag = entries.get(artifactBag);
  const expanded = requiredKeys.has(artifactBag);
  const limits = { ...gearSlots, artifact: gearSlots.artifact + Number(expanded || bag && permitted(bag)) };
  if (lockedRelics.has(227)) limits.attack = Math.min(limits.attack, 3);
  const free = { ...limits };
  for (const { slot } of gear) if (slot in free) free[slot]--;
  const themesByFit = themes.map((theme) => ({ ...theme, fit: theme.tags.reduce((sum, tag) => sum
    + (run.req[tag] ?? run.req["스킬/" + tag] ?? run.req["공격/" + tag] ?? 0)
    + gear.filter((x) => x.tags.has(tag)).length + (run.party.traits[tag] ?? 0), 0)
    + theme.skills.filter((id) => pool.some((p) => p.key === "s" + id)).length * .3 }))
    .sort((a, b) => b.fit - a.fit);
  const rawScore = (items) => scoreBuild([...gear, ...items], combat, run.party, focus, late, boss);
  const gain = (theme, items) => theme ? items.reduce((sum, x) => sum
    + Number((x.key[0] === "s" ? theme.skills : theme.relics).includes(x.id)), 0) : 0;
  const candidates = pool.filter((x) => free[x.slot] > 0);
  const base = rawScore([]);
  let best = [], bestScore = base;
  const lanes = [null, ...themesByFit.slice(0, 3)].map((theme) => ({ theme }));
  // Evaluate the complementary upgrades together as well as one at a time.
  // Filling greedily can miss a higher Shock tier that needs several picks.
  if (late && focusTags.includes("연쇄") && requiredKeys.has("s4")) {
    const theme = themes[0];
    const byKey = new Map(candidates.map((pick) => [pick.key, pick]));
    for (const keys of [theme.core.slice(0, 2), theme.core]) {
      const wanted = keys.filter((key) => !requiredKeys.has(key));
      if (!wanted.length || wanted.some((key) => !byKey.has(key))) continue;
      const core = wanted.map((key) => byKey.get(key));
      if (Object.keys(free).every((slot) => core.filter((pick) => pick.slot === slot).length <= free[slot]))
        lanes.push({ theme, core });
    }
  }
  const leftHand = entries.get("a227");
  const soleRelic = leftHand && permitted(leftHand) && !targets.has("a227") && !requiredKeys.has("a227")
    && free.artifact > 0 && limits.attack - free.attack <= 3 ? prepare(leftHand, combat) : null;
  if (soleRelic) lanes.push({ theme: themesByFit[0], core: [soleRelic] });
  for (const { theme, core = [] } of lanes) {
    const chosen = [...core];
    const remaining = { ...free };
    for (const pick of core) remaining[pick.slot]--;
    if (core.includes(soleRelic)) {
      remaining.attack = Math.min(remaining.attack, 3 - (limits.attack - free.attack));
    }
    const score = (items) => rawScore(items) + base * .017 * gain(theme, items);
    let current = score(chosen);
    while (true) {
      let next = null, high = current + .0001;
      for (const pick of candidates) {
        if (remaining[pick.slot] <= 0 || !repeatable(pick) && chosen.includes(pick)) continue;
        const value = score([...chosen, pick]);
        if (value > high) { high = value; next = pick; }
      }
      if (!next) break;
      chosen.push(next);
      remaining[next.slot]--;
      current = high;
    }
    for (let i = core.length; i < chosen.length; i++) {
      const trial = [...chosen];
      for (const pick of candidates) {
        if (pick.slot !== chosen[i].slot || pick === chosen[i] || !repeatable(pick) && chosen.includes(pick)) continue;
        trial[i] = pick;
        const value = score(trial);
        if (value > current + .0001) { current = value; chosen[i] = pick; }
      }
    }
    const value = rawScore(chosen);
    if (value > bestScore) { bestScore = value; best = chosen; }
  }
  // Drop individually redundant effects after the final swaps.
  for (let i = best.length - 1; i >= 0; i--) {
    const rest = best.filter((_, j) => j !== i);
    if (rawScore(rest) >= bestScore - .0001) best = rest;
  }
  const relicOrder = [...gear, ...best].filter((x) => x.slot === "artifact");
  const expandedRelic = relicOrder[gearSlots.artifact]?.key;
  const before = countTraits(gear, run.party), after = countTraits([...gear, ...best], run.party);
  const bonuses = [...elements, "폭탄", "연쇄"].filter((tag) =>
    chooseTier(combat.traits[tag], after[tag])[0] > (chooseTier(combat.traits[tag], before[tag])[0] ?? 0))
    .slice(0, 3).map((tag) => tag + " " + after[tag]);
  const upgradeNotes = {};
  if (late && [...gear, ...best].some((pick) => pick.key === "s98") && gear.some((pick) => pick.key === "s4"))
    upgradeNotes.s98 = "일반 개조 추천 · 특수 개조 시 연쇄 번개 발동 불가";
  return { required, optional: best.map((x) => x.item), expandedRelic, upgradeNotes,
    bag: expandedRelic && bag ? bag : null, bonuses, consumables: gear.filter((x) => x.slot === "used").map((x) => x.key) };
}
