import { gearSlots } from "./party.js";
import { artifactTraits } from "./unlock-loadouts.js";
import { attackUpgrade, enchantUpgrades, hasMod, modParam, supportUpgrades } from "./skill-upgrades.js";

export const elements = ["번개", "독", "화염", "냉기", "암흑", "출혈", "신성"];
export const chooseTier = (rows, count) => (rows ?? []).findLast(([threshold]) => threshold <= count) ?? [];
const percent = (n) => (n ?? 0) / 100;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const risingStacks = (rate, seconds, limit) => Math.min(limit, rate * seconds);
const statusNames = ["번개", "독", "화염", "출혈", "냉기"];
const roleTags = ["메인", "서브", "소환"];

function affects(relic, skill) {
  const tags = relic.stat.tags ?? [];
  return relic.stat.any && tags.length ? tags.some((tag) => skill.tags.has(tag)) : tags.every((tag) => skill.tags.has(tag));
}

export function countTraits(gear, party) {
  const counts = { ...party.traits };
  const add = (tag, n = 1) => { counts[tag] = (counts[tag] ?? 0) + n; };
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
  if (seen.has("a288")) for (const tag of elements.slice(0, -1)) add(tag, -1);
  if (seen.has("a287") && seen.has("a286")) add("암흑");
  return counts;
}

const extraRelicStats = ["power", "chance", "haste", "cooldown", "count", "countScale", "chain", "duration", "scale"];
function relicEffects(relics, skill) {
  const stats = { power: 0, chance: 0, haste: 0, cooldown: 0, count: 0, countScale: 0, chain: 0, duration: 0, scale: 0, repeat: 0 };
  for (const relic of relics) {
    if (!affects(relic, skill)) continue;
    for (const field of extraRelicStats) stats[field] += relic.stat[field] ?? 0;
    if ([29, 30, 54].includes(relic.id)) stats.repeat += percent(relic.stat.effectChance);
    if (relic.id === 75) stats.repeat++;
  }
  return stats;
}

function connections(skill, bounces, cycle, interval, effect, boss) {
  if (!skill.tags.has("연쇄")) return 1;
  // The curse repeats on the same target. Other chains need additional targets
  // unless an explicit upgrade allows them to bounce back to the first target.
  if (skill.id === 85) return Math.min(bounces, Math.max(1, cycle / (interval || .5)));
  if (boss) return 1 + (effect.singleBounce ?? 0) * Math.max(0, bounces - 1);
  return 1 + .14 * clamp(bounces - 1, 0, 14);
}

function statusChanceFor(skill, tag, tiers, poisonChance) {
  const isOwnElement = skill.tags.has(tag);
  const base = isOwnElement ? skill.stat.statusChance ?? 0 : 0;
  const synergy = isOwnElement && (tag === "번개" || tag === "출혈") ? tiers[tag]?.[1] ?? 0 : 0;
  const poison = tag === "독" && isOwnElement ? poisonChance : 0;
  return clamp(percent(base + synergy + (skill.mode.status[tag] ?? 0) + poison), 0, 1);
}

function attacksOnTarget(attacks, tiers, available, basics, support, enchant, boss) {
  const releases = { 번개: support.shieldShock, 독: basics * percent(support.poisonChance) + enchant.poisonRate,
    화염: basics * percent(support.burnChance), 출혈: support.bloodRate * percent(support.bloodChance) * support.bloodStacks, 냉기: support.frostRelease };
  const bleedChance = tiers["출혈"]?.[1] ?? 0;
  for (const [tag, chance] of [["번개", tiers["번개"]?.[1] ?? 0], ["독", 15], ["화염", 20], ["냉기", 15], ["출혈", bleedChance]]) {
    if (enchant.rates[tag]) releases[tag] += basics * percent(chance);
  }
  for (const pick of attacks) {
    if (pick.id === 27 && hasMod(pick, 2)) continue;
    const approximateCasts = pick.tags.has("메인") ? basics * clamp(.15 + percent(pick.stat.chance) + percent(pick.mode.stats.chance), .03, 1)
      : 1 / Math.max(1, pick.stat.cooldown || 6);
    for (const tag of statusNames) {
      const chance = statusChanceFor(pick, tag, tiers, support.poisonSkillChance);
      if (chance) releases[tag] += approximateCasts * chance * (1 + .32 * Math.max(0, (pick.stat.count ?? 1) + (pick.mode.stats.count ?? 0) - 1));
    }
  }
  return {
    boss, tiers, rate: basics, summons: attacks.filter((x) => x.tags.has("소환")).length, bleedChance,
    shockUptime: clamp(releases["번개"] * 1.5, 0, 1), bleedUptime: clamp(releases["출혈"] * 2, 0, 1),
    poisonLevel: risingStacks(releases["독"], 6 + support.poisonSeconds, support.poisonLimit) + (available.has(66) ? 2 : 0),
    holyShields: (tiers["신성"]?.[2] ?? 0) + support.holyShields,
  };
}

function triggerEstimate(target, child, parent, mode, casts, effectiveHits, boss) {
  const inherit = Boolean(parent.spawnAfterHits);
  const stat = child?.stat ?? target;
  if (!stat) return 0;
  const mod = inherit ? mode?.stats : child?.mode.stats;
  const speed = Math.max(.25, 1 + percent(mod?.hitSpeed));
  const duration = ((stat.duration ?? 0) + (mod?.life ?? 0)) * (1 + percent(mod?.lifeScale));
  const ticks = duration > 0 && stat.interval ? clamp(Math.ceil(duration / (stat.interval * speed)), 1, 12) : 1;
  const count = (stat.count ?? 1) + (mod?.count ?? 0);
  const procs = parent.spawnAfterHits ? effectiveHits / parent.spawnAfterHits : casts * (parent.spawnRate ?? 1);
  return procs * (stat.power ?? 0) * (1 + percent(mod?.power)) * ticks * (1 + .55 * Math.max(0, count - 1)) * (boss ? .8 : 1);
}

export function scoreBuild(gear, data, party, focus, late, boss, modeCatalog) {
  const counts = countTraits(gear, party);
  const tiers = {};
  for (const [tag, count] of Object.entries(counts)) if (data.traits[tag]) tiers[tag] = chooseTier(data.traits[tag], count);
  const relics = gear.filter((x) => x.slot === "artifact");
  const equipped = new Map(relics.map((x) => [x.id, x.stat]));
  const power = (id) => equipped.get(id)?.effectPower ?? 0;
  const skills = gear.filter((x) => x.key[0] === "s");
  const permitted = (x) => !equipped.has(88) || x.tags.has("신성");
  const buffs = new Map(skills.filter((x) => x.slot === "buff" && permitted(x)).map((x) => [x.id, x]));
  const active = skills.filter((x) => x.slot === "attack").slice(0, equipped.has(227) ? 3 : gearSlots.attack);
  const enchants = active.filter((x) => x.tags.has("인챈트") && permitted(x));
  const enchant = enchantUpgrades(enchants, active, tiers["인챈트"]);
  const blocked = (skill) => equipped.has(35) && skill.tags.has("서브") || !permitted(skill)
    || (enchant.suppressed || equipped.has(90)) && roleTags.some((tag) => skill.tags.has(tag));
  const attacks = active.filter((x) => !x.tags.has("인챈트") && !blocked(x));
  if ([...(focus.active ?? []), ...focus.keys].some((key) =>
    ![...attacks, ...buffs.values()].some((skill) => skill.key === key))
      || (focus.dice && !attacks.some((x) => x.tags.has("물리") && x.tags.has("서브")))) return -Infinity;
  const bombTypes = new Set(attacks.filter((x) => x.tags.has("폭탄")).map((x) => x.id)).size;
  const physical = tiers["물리"] ?? [], dark = tiers["암흑"] ?? [], divine = tiers["신성"] ?? [], poison = tiers["독"] ?? [];
  const globalRelicPower = relics.filter((x) => !x.stat.tags?.length).reduce((n, x) => n + (x.stat.power ?? 0), 0);
  const extraAttack = relics.reduce((n, { stat }) => n + (stat.attack ?? 0), 0);
  const egg = equipped.get(90);
  const eggUpgrades = egg ? active.filter((skill) => roleTags.some((tag) => skill.tags.has(tag)))
    .reduce((n, skill) => n + skill.mode.normal + Number(hasMod(skill, 3)), 0) : 0;
  const support = supportUpgrades(attacks, buffs, tiers, { hearts: late ? 4.5 : 3,
    basics: 2.2, normalHit: boss ? .62 : .78, guardUptime: .65, basicFromRelics: Math.max(0, globalRelicPower),
    stacks: { attack: 45 + extraAttack, poisonTypes: new Set(skills.filter((x) => x.tags.has("독")).map((x) => x.id)).size },
  }, boss);
  const attack = (1 + (extraAttack + support.flatAttack) / 45) * (1 + percent(physical[1]) + percent(support.attack + enchant.attack + eggUpgrades * power(90))
    + (equipped.has(161) ? (late ? .30 : .15) : 0) + (equipped.has(282) ? (late ? .15 : .06) : 0)
    + (equipped.has(278) ? (late ? .20 : .07) : 0));
  const basics = 2.2 * Math.max(.35, 1 + percent(support.speed + eggUpgrades * (egg?.eggSpeed ?? 0)
    + relics.reduce((n, { stat }) => n + (stat.speed ?? 0), 0)));
  const critChance = clamp(.15 + percent(physical[2]) + percent(dark[1]) + percent(enchant.crit + support.crit + eggUpgrades * (egg?.eggCrit ?? 0))
    + relics.reduce((n, { stat }) => n + percent(stat.crit), 0), 0, 1);
  const critDamage = .35 + percent(dark[2]) + percent(power(110)) + percent(support.critDamage);
  const baseCrit = 1 + critChance * critDamage;
  const magic = 1 + percent(tiers["마법"]?.[1]);
  const flatHit = ((equipped.has(160) ? late ? 15 : 5 : 0) + support.flatHit) / 45;
  const basicDamage = basics * ((1 + percent(power(143) + support.basicPower + enchant.basicPower)) * attack * baseCrit + flatHit);
  const state = attacksOnTarget(attacks, tiers, equipped, basics, support, enchant, boss);
  const releases = { 번개: support.shieldShock, 독: enchant.poisonRate, 화염: basics * percent(support.burnChance), 냉기: 0,
    출혈: support.bloodRate * percent(support.bloodChance) * support.bloodStacks };
  const shock = tiers["번개"] ?? [], frost = tiers["냉기"] ?? [], burn = tiers["화염"] ?? [], bleed = tiers["출혈"] ?? [];
  if (enchant.rates["번개"]) releases["번개"] += basics * percent(shock[1]);
  if (enchant.rates["독"]) releases["독"] += basics * .15;
  if (enchant.rates["화염"]) releases["화염"] += basics * .20;
  if (enchant.rates["냉기"]) releases["냉기"] += basics * .15;
  if (enchant.rates["출혈"]) releases["출혈"] += basics * percent(bleed[1]);
  const firePace = attacks.reduce((n, x) => n + (x.tags.has("화염") ? x.tags.has("메인") ? basics * .5 : 1 / (x.stat.cooldown || 6) : 0), 0);
  const heat = risingStacks(firePace, support.fireSeconds, support.fireStacks);
  const heatFull = support.fireStacks > 0 ? clamp((heat / support.fireStacks) ** 2, 0, 1) : 0;
  const slam = attacks.find((x) => x.id === 13);
  const mainChance = support.proc + (slam ? (slam.stat.value ?? 8) * .4 + modParam(slam, 1) * .4 : 0);
  const marked = {};
  const hitsBySkill = [];
  const copies = new Map();
  let curseUptime = 0, assassinate = 0, critResist = 0, critBurst = 0, bleedResist = 0, bleedRamp = 0, totalHits = basics;
  const spellAura = attacks.reduce((value, x) => x.id === 77 ? Math.max(value, modParam(x, 3)) : value, 0);
  const summonLimit = attacks.filter((x) => x.tags.has("소환")).length + (equipped.has(166) ? 2 : 0);

  for (const skill of attacks) {
    const { stat, mode, tags, id } = skill;
    const mod = mode.stats;
    const r = relicEffects(relics, skill);
    const bomb = tags.has("폭탄"), summon = tags.has("소환"), holy = tags.has("신성"), fire = tags.has("화염");
    const sub = tags.has("서브"), main = tags.has("메인"), projectile = tags.has("투사체"), melee = tags.has("근접");
    const pierce = Math.max(0, (stat.pierce ?? 0) + (mod.pierce ?? 0) + (projectile ? tiers["투사체"]?.[2] ?? 0 : 0));
    const scale = (mod.scale ?? 0) + r.scale + (melee ? tiers["근접"]?.[1] ?? 0 : 0);
    const baseCount = Math.max(1, (stat.count || 1) + (mod.count ?? 0) + r.count) * (1 + percent(r.countScale));
    let count = baseCount + (bomb ? (tiers["폭탄"]?.[1] ?? 0) + (equipped.get(237)?.effectCount ?? 0) : 0);
    if (holy && divine[0] && equipped.has(88)) count += (divine[2] ?? 0) + Number(equipped.has(33));
    const effect = attackUpgrade(skill, { ...state, count, scale, pierce, summons: summonLimit });
    count = effect.single ? 1 : count + effect.count;
    const haste = support.haste + (mod.haste ?? 0) + r.haste + (holy ? support.holyHaste : 0) + (fire ? support.fullFireHaste * heatFull : 0);
    const cooldown = Math.max(.5, ((stat.cooldown || 6) + r.cooldown - (mod.cooldownDown ?? 0) - effect.cooldown) / Math.max(.35, 1 + percent(haste)));
    const duration = Math.max(0, (stat.duration ?? 0) + (mod.life ?? 0) + (effect.life ?? 0))
      * Math.max(.05, 1 + percent((mod.lifeScale ?? 0) + r.duration + (effect.lifeScale ?? 0)));
    const cycle = summon ? Math.max(duration, cooldown) : id === 101 ? cooldown * count : cooldown;
    const chance = Math.max(.01, .15 + percent((stat.chance ?? 0) + mainChance + (mod.chance ?? 0) + r.chance
      + (effect.chance ?? 0) + (fire ? support.fullFireChance * heatFull : 0)));
    let casts = main ? basics * (holy && divine[0] ? chance : Math.min(1, chance)) : 1 / cycle;
    casts += effect.extraCast ?? 0;
    if (stat.makeTime && stat.pattern === "순차" && count > 1) {
      const interval = stat.makeTime * Math.max(.15, 1 + percent(mod.intervalScale))
        / Math.max(.3, 1 + percent(mod.castSpeed));
      casts = Math.min(casts, 1 / Math.max(.03, (count - 1) * interval));
    }
    if (id === 74) {
      assassinate = Math.max(assassinate, Math.min(1, duration * casts) * percent(stat.value));
      marked["물리"] = Math.max(marked["물리"] ?? 0, Math.min(1, (effect.markTime ?? 0) * casts) * (effect.mark ?? 0));
      critBurst = Math.max(critBurst, percent(effect.critBurst) * casts);
      if (tiers["저주"]?.[0]) curseUptime = Math.max(curseUptime, Math.min(1, duration * casts));
      continue;
    }
    const travelSpeed = (stat.travelSpeed ?? 0) * Math.max(.15, 1 + percent(mod.moveSpeed));
    const hitWidth = (stat.hitWidth ?? 0) * Math.max(.30, 1 + percent(scale + (mod.range ?? 0)));
    // Size, movement and cast sequences affect how many parts of a skill land.
    // A radial projectile artifact fires away from the boss in most directions.
    const contact = boss && projectile && travelSpeed > 0 && hitWidth > 0 ? Math.min(duration, hitWidth / travelSpeed) : duration;
    const interval = (stat.interval ?? 0) * Math.max(.12, 1 + percent((mod.hitSpeed ?? 0) + effect.intervals - (summon && equipped.has(166) ? 50 : 0)));
    const ticks = id !== 50 && interval > 0 && duration > 0 ? clamp(Math.ceil(contact / interval), 1, 24) : 1;
    const bounces = (stat.chain ?? 1) + (mod.chain ?? 0) + r.chain + (tiers["연쇄"]?.[1] ?? 0) + (equipped.has(373) ? .65 : 0);
    const chain = connections(skill, bounces, cycle, interval, effect, boss);
    const chainAmp = tags.has("연쇄") && equipped.has(370) ? 1 + .035 * clamp(chain - 1, 0, 12) : 1;
    const copiesOnTarget = boss && equipped.has(21) && projectile ? Math.min(count, 1.25) : count;
    const delay = bomb ? Math.max(0, (effect.delay ?? (effect.delayChange ?? 0) + .70) * (equipped.has(134) ? bombTypes >= 2 ? 0 : .5 : 1)) : 0;
    const hitFraction = (effect.spread ?? (projectile && boss ? .44 : .67));
    const hits = Math.max(1, (stat.hits ?? 1) + (mod.hits ?? 0)) * chain * ticks * (1 + hitFraction * Math.max(0, copiesOnTarget - 1));
    const hitRate = clamp(1 - delay * (boss ? .09 : .18) + percent(scale + (mod.range ?? 0)) * (boss ? .04 : .12)
      + (effect.area ?? 0) * (boss ? .04 : .15) + (effect.direct ? .08 : 0), .55, 1.22);
    const repeats = 1 + r.repeat + effect.repeat + (sub ? percent(support.subRepeat) : 0);
    const before = copies.get(id) ?? 0;
    copies.set(id, before + 1);
    const effectiveHits = hits * casts * hitRate * repeats * ((main ? .70 : .82) ** before);
    totalHits += effectiveHits;
    const bomberPower = equipped.has(134) && bomb ? bombTypes >= 6 ? 75 : bombTypes >= 4 ? 25 : 0 : 0;
    const intrinsicPower = effect.bonusPower + (mod.power ?? 0) + r.power + enchant.skillPower
      + (enchant.dominant && tags.has(enchant.dominant) ? enchant.tierPower : 0)
      + (equipped.has(148) ? late ? 25 : 15 : 0) + (equipped.has(286) ? late ? 110 : 35 : 0) - support.convertRelics;
    const frostShields = (frost[1] ?? 0) + support.frozenShields + enchant.frostShields + Number(equipped.has(168));
    const additive = intrinsicPower + bomberPower + (bomb ? tiers["폭탄"]?.[2] ?? 0 : 0)
      + (summon ? tiers["소환"]?.[1] ?? 0 : 0)
      + (holy ? support.holyPower : 0) + (tags.has("주문") ? spellAura : 0)
      + (tags.has("냉기") ? (frost[5] ?? 0) + frostShields * (frost[6] ?? 0) : 0)
      + (projectile && !effect.noPierce ? pierce * (tiers["투사체"]?.[3] ?? 0) : 0)
      + (melee ? Math.max(0, scale) * (tiers["근접"]?.[2] ?? 0) + support.meleePower : 0)
      + (fire ? heat * support.firePowerPerStack : 0)
      + (tags.has("독") ? state.poisonLevel * support.poisonSkillPerStack : 0);
    const base = (stat.power ?? 0) * (stat.powerScale ?? 1) * (equipped.has(227) ? 2 : 1);
    const amplitude = Math.max(.05, 1 + percent(additive)) * chainAmp * magic * effect.damage;
    let damage = effectiveHits * (base * amplitude * attack + flatHit);
    if (effect.spawn) {
      const child = effect.spawn === 41 ? null : attacks.find((x) => x.id === effect.spawn);
      const childMode = modeCatalog.get(effect.spawn)?.find((x) => x.mask === mode.mask);
      const triggered = triggerEstimate(data.skills[effect.spawn], child, effect, childMode, casts, effectiveHits, boss);
      damage += triggered * attack * magic;
    }
    const uptime = Math.min(1, Math.max(duration, (effect.markTime ?? 0)) * casts);
    if (tags.has("저주") && effectiveHits > 0) curseUptime = Math.max(curseUptime, Math.min(1, uptime + .15));
    const element = elements.find((tag) => tags.has(tag));
    if (element && effect.mark) {
      const coverage = Math.min(Math.max(duration, effect.markTime), ticks * effect.markTime);
      marked[element] = Math.max(marked[element] ?? 0, effect.mark * Math.min(1, coverage * casts));
    }
    if (!effect.noStatus) {
      for (const tag of statusNames) {
        const chance = statusChanceFor(skill, tag, tiers, support.poisonSkillChance)
          + (tag === "냉기" && tags.has(tag) ? percent(support.frostChance + (effect.frostChance ?? 0)) : 0);
        releases[tag] += effectiveHits * Math.min(1, chance) * ((tag === "독" || tag === "출혈" || tag === "화염") ? 1 + effect.stacks : 1);
      }
    }
    if (effect.critDown) critResist = Math.max(critResist, percent(effect.critDown) * clamp(effect.critDuration * casts, 0, 1));
    if (effect.bleedResist) bleedResist = Math.max(bleedResist, effect.bleedResist * clamp(effect.markTime * casts, 0, 1));
    if (effect.bleedRamp) bleedRamp = Math.max(bleedRamp, Math.min(20, effectiveHits * 3));
    hitsBySkill.push({ skill, damage, element, melee, ownCrit: effect.ownCrit ?? 0 });
  }

  releases["독"] += totalHits * percent(support.poisonChance);
  releases["출혈"] += releases["독"] * percent(support.poisonBleed);
  if (focus.status && !releases[focus.status]) return -Infinity;
  const shockUptime = clamp(releases["번개"] * 1.5, 0, 1);
  const shockLevel = risingStacks(releases["번개"], 3 + (shock[4] ?? 0), (shock[5] ?? 0) + enchant.shockLimit);
  const shockAmp = 1 + percent(shock[2]) * shockLevel;
  const curse = 1 + percent(tiers["저주"]?.[2]) * curseUptime;
  const electrified = 1 + percent(power(72) + support.shockedPower) * shockUptime;
  const execute = dark[4] ? 1 / (1 - percent(dark[4] + (equipped.has(331) ? 5 : 0))) : 1;
  const poisonTime = (6 + support.poisonSeconds) * (1 + percent(support.poisonLifetime));
  const poisonAverage = risingStacks(releases["독"], poisonTime, support.poisonLimit);
  const poisonDamage = poisonAverage * .14 / 6 * (1 + percent((poison[1] ?? 0) + support.poisonPower + poisonAverage * support.poisonDamagePerStack))
    * (1 + percent((poison[2] ?? 0) + support.poisonHaste + power(66) * .55 + (equipped.has(366) ? poisonAverage * .25 : 0))) * (poison[4] || 1);
  const bleedDamage = Math.min(10, releases["출혈"]) * .11 * (1 + percent((bleed[2] ?? 0) + bleedResist + bleedRamp))
    + enchant.bleedWave * Math.min(1 / enchant.bleedWaveCooldown, releases["출혈"] / 3);
  const burnDamage = Math.min(6, releases["화염"]) * .16 * (1 + percent((burn[1] ?? 0) + enchant.burnPower + support.burnPower));
  const burnBurst = equipped.has(253) ? Math.min(basics, releases["화염"]) * .32 : 0;
  const frostDamage = (equipped.has(129) ? Math.min(1, releases["냉기"]) * .7 : 0) + support.frostRelease;
  const staticDamage = equipped.has(247) && releases["번개"] > 0 ? percent(equipped.get(247).effectDamage) * shockUptime * .8 : 0;
  const holyDamage = enchant.holyChance * basics * (1 + percent(enchant.holyWidth + enchant.holyDuration)) * (divine[0] ? .8 : .4);
  const upgradedCrit = clamp(critChance + critBurst * (1 - critChance), 0, 1);
  const convertedBonus = Object.entries(enchant.rates).reduce((n, [tag, ratio]) =>
    n + ratio * ((tag === "번개" ? shockAmp : 1) * (1 + (marked[tag] ?? 0)) - 1), 0);
  const skillDamage = hitsBySkill.reduce((sum, { skill, damage, element, melee, ownCrit }) => {
    const crit = dark[0] || (melee && support.meleeCrit) ? 1 + upgradedCrit * (critDamage + critResist + percent(ownCrit)) : 1;
    const target = (element === "번개" ? shockAmp : 1) * (1 + (marked[element] ?? 0))
      * (1 + (skill.tags.has("물리") ? marked["물리"] ?? 0 : 0));
    const credited = focus.keys.has(skill.key) || focus.dice && skill.tags.has("물리") && skill.tags.has("서브");
    const matching = focus.tags.some((tag) => skill.tags.has(tag));
    return sum + damage * crit * target * (credited ? 2.6 : matching ? 1.24 : 1);
  }, 0);
  const directSupport = support.shieldDamage + support.bloodRate * support.bloodPower + holyDamage;
  const individual = { 독: poisonDamage, 출혈: bleedDamage, 화염: burnDamage + burnBurst, 냉기: frostDamage, 번개: staticDamage };
  const damageOverTime = Object.values(individual).reduce((n, damage) => n + damage, 0);
  const amplifier = curse * electrified * execute * (1 + assassinate) * (1 + percent(support.bossPower));
  const total = basicDamage * (1 + convertedBonus) + skillDamage + attack * (damageOverTime + directSupport);
  return (focus.status ? .25 * total + 5 * attack * (individual[focus.status] ?? 0) : total) * amplifier;
}
