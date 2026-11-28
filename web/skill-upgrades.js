const fields = {
  power: "스킬 대미지", scale: "크기", chance: "발동 확률", count: "개수", chain: "연쇄 횟수",
  castSpeed: "시전 속도", moveSpeed: "이동 속도", cooldownDown: "쿨타임 감소", haste: "쿨타임 가속",
  hitSpeed: "타격 간격", hits: "타격 횟수", lifeScale: "지속 시간", life: "지속 시간",
  intervalScale: "시전 간격", range: "탐색 거리", pierce: "관통 횟수", conversion: "전환율",
};
const statusTags = { 감전: "번개", 중독: "독", 화상: "화염", 빙결: "냉기", 출혈: "출혈" };
const signed = (n) => (n >= 0 ? "+" : "−") + Math.abs(n);
const noParameters = [0, 0, 0];
export const fullNormal = 7;
export const special = 8;
export const modCount = (mask) => Number(Boolean(mask & 1)) + Number(Boolean(mask & 2)) + Number(Boolean(mask & 4));
export const hasMod = (skill, i) => Boolean(skill?.mode.mask & (1 << i));
export const modParam = (skill, i, param = 0) => skill?.mode.params[i]?.[param] ?? 0;
export const suppressesSkills = (skill) => skill.tags.has("인챈트") && hasMod(skill, 3);

// A special modification is considered with the three ordinary modifications
// in place. Ordinary modifications may be acquired in any order.
export function skillModes(stat) {
  const available = stat.upgrades ?? [];
  const modes = [];
  for (const mask of [0, 1, 2, 3, 4, 5, 6, fullNormal, fullNormal | special]) {
    if ([0, 1, 2, 3].some((i) => mask & (1 << i) && !available[i])) continue;
    const stats = {};
    const status = {};
    const params = Array(4).fill(noParameters);
    const notes = [];
    for (const [i, mod] of available.entries()) {
      if (!(mask & (1 << i))) continue;
      const lines = [];
      for (const [key, value] of Object.entries(mod.stats)) {
        stats[key] = (stats[key] ?? 0) + value;
        const unit = ["count", "chain", "hits", "pierce"].includes(key) ? ""
          : ["cooldownDown", "life"].includes(key) ? "초" : "%";
        lines.push(fields[key] + " " + signed(value) + unit);
      }
      if (mod.status) {
        const [type, chance] = mod.status;
        const tag = statusTags[type];
        if (tag) status[tag] = (status[tag] ?? 0) + chance;
        lines.push(type + " 확률 " + signed(chance) + "%");
      }
      if (mod.effect) lines.push(mod.effect.replaceAll("//", " · "));
      params[i] = mod.parameters ?? noParameters;
      notes.push(mod.name + (lines.length ? " · " + lines.join(" · ") : ""));
    }
    modes.push({ mask, stats, params, status, notes, normal: modCount(mask) });
  }
  return modes;
}

// Conditions that require a named modification, a minimum number of ordinary
// modifications, or a special modification. Use catalog IDs to disambiguate
// requirements such as "보호막 강타" that name both the skill and its modification.
const namedRequirements = {
  s2: { s1: 2 }, s4: { s5: { normal: 2 } }, s15: { s12: 1 }, s22: { s4: 15 },
  s26: { s28: 7 }, s28: { s19: 15 }, s30: { s24: 7 }, s33: { s22: 7 },
  s35: { s14: 7 }, s42: { s30: 7 }, s81: { s1: 15 }, s82: { s22: 15 },
  a14: { s6: 2 }, a65: { s12: 15 }, a83: { s0: 15 }, a127: { s7: 1 },
  a128: { s29: 15 }, a191: { s6: 7 }, a270: { s50: 15, s36: 15 },
  a55: { s13: 7 }, a59: { s2: { normal: 2 } },
  a73: { s5: { normal: 1 }, s14: { normal: 1 } }, a82: { s28: 7 },
  a84: { s23: 7, s15: 7 }, a259: { s11: 15 },
};

export function requiredSkillUpgrades(tasks, gear) {
  const requirements = new Map();
  function add(key, value) {
    const previous = requirements.get(key) ?? { mask: 0, normal: 0 };
    if (typeof value === "number") previous.mask |= value;
    else previous.normal = Math.max(previous.normal, value.normal);
    requirements.set(key, previous);
  }
  for (const task of tasks) {
    for (const [key, value] of Object.entries(namedRequirements[task.key] ?? {})) add(key, value);
    if (task.key === "a134") for (const pick of gear.filter((x) => x.slot === "attack" && x.tags.has("폭탄")).slice(0, 2)) add(pick.key, fullNormal);
    if (task.key === "a9") {
      const pick = gear.find((x) => x.key[0] === "s" && x.tags.has("물리"));
      if (pick) add(pick.key, { normal: 2 });
    }
  }
  return requirements;
}

export function modeAllowed(mode, required, beforePandora) {
  if (beforePandora && (mode.mask & special) && !(required?.mask & special)) return false;
  return !required || (mode.mask & required.mask) === required.mask && mode.normal >= required.normal;
}

// Effects driven by game scripts keep their numeric parameters from the
// catalog. The score estimates their uptime for one boss or a room of enemies.
export function supportUpgrades(skills, buffs, tiers, base, boss) {
  const get = (id) => buffs.get(id);
  const p = (id, i, j) => modParam(get(id), i, j);
  const on = (id, i) => hasMod(get(id), i);
  const { hearts, basics, normalHit, guardUptime, stacks, basicFromRelics } = base;
  const main = skills.filter((x) => x.tags.has("메인")).length;
  const sub = skills.filter((x) => x.tags.has("서브")).length;
  const haste = (get(8)?.stat.power ?? 0) * 100 + (get(8)?.mode.stats.haste ?? 0) + sub * p(8, 3);
  const proc = (get(9)?.stat.power ?? 0) * 100 + (get(9)?.mode.stats.chance ?? 0) + main * p(9, 1) + p(9, 3);
  const heartPower = Math.min(get(78)?.stat.value ?? 0, hearts + .5 * (p(78, 0) + p(78, 3))) * (get(78)?.stat.value2 ?? 0);
  const activeTraits = Object.values(tiers).filter((row) => row[0]).length;
  const soulGrowth = Math.min(p(80, 1, 1), activeTraits) * p(80, 1);
  const convertRelics = get(80) ? Math.min(get(80).stat.value ?? 100, basicFromRelics) : 0;
  const basePower = (get(47)?.stat.power ?? 0) * 100 + (get(38)?.stat.value ?? 0);
  const blood = get(48);
  const bloodRate = blood ? basics / Math.max(1, (blood.stat.value ?? 5) + p(48, 3)) : 0;
  const chill = get(68);
  const frostShieldRate = chill ? guardUptime / (chill.stat.cooldown || 8) : 0;
  const plasmaRate = p(37, 0) ? 1 / p(37, 0) : guardUptime / (get(37)?.stat.cooldown || 30);
  const poisonStacks = tiers["독"]?.[3] || 20;
  return {
    haste, proc,
    attack: (get(10)?.stat.power ?? 0) * 100 + heartPower + soulGrowth + main * p(9, 1, 1) + p(10, 0, 1) * normalHit
      + p(10, 1) + (hearts <= p(10, 2) * .5 ? .55 * p(10, 2, 1) : 0)
      + haste * p(8, 0) / 100 + Math.min(50, (15 + proc) * p(9, 2, 1)),
    flatAttack: hearts * p(47, 0) + 2 * frostShieldRate * p(68, 3),
    speed: (get(7)?.stat.power ?? 0) * 100 + p(7, 0) + p(7, 2, 1) * normalHit + p(7, 3)
      + p(6, 0) * guardUptime + heartPower + p(78, 2) + soulGrowth,
    crit: p(7, 1) + p(38, 1), critDamage: p(38, 3) + Math.min(p(80, 3), convertRelics),
    basicPower: basePower + p(38, 0) + p(47, 1) * Math.min(p(47, 1, 1), basics * p(47, 1, 2)) + p(47, 2)
      + Math.min(p(47, 3, 1), stacks.attack * p(47, 3)) + p(80, 0) + convertRelics,
    convertRelics, flatHit: guardUptime * p(6, 1), bossPower: boss ? p(10, 3) : 0,
    meleePower: (get(38)?.stat.value ?? 0) + p(38, 0, 1), meleeCrit: on(38, 1),
    subRepeat: p(8, 2), shieldShock: get(37) ? p(37, 1) / 100 * plasmaRate : 0, shockedPower: p(37, 2),
    shieldDamage: guardUptime / 9 * p(6, 2) / 100 + (get(37) ? plasmaRate * 3 : 0)
      + (on(75, 3) ? ((get(75).stat.value ?? 0) + p(75, 2)) / 100 * guardUptime / (get(75).stat.cooldown || 8) : 0),
    poisonChance: get(28)?.stat.statusChance ?? 0, poisonSkillChance: get(103)?.stat.value ?? 0,
    poisonPower: p(28, 0), poisonBleed: p(28, 1),
    poisonHaste: p(28, 2) + p(28, 3), poisonLifetime: p(28, 3, 1), poisonSeconds: p(103, 2),
    poisonLimit: poisonStacks + (on(103, 3) ? stacks.poisonTypes * p(103, 3, 1) : 0),
    poisonDamagePerStack: p(103, 1, 1) / (p(103, 1) || 1),
    poisonSkillPerStack: p(103, 0, 1) / (p(103, 0) || 1),
    bloodRate, bloodPower: (blood?.stat.power ?? 0) * (1 + (blood?.mode.stats.power ?? 0) / 100)
      * (1 + .67 * (blood?.mode.stats.count ?? 0)),
    bloodChance: (blood?.stat.statusChance ?? 0) + (blood?.mode.status["출혈"] ?? 0),
    bloodStacks: 1 + p(48, 0), burnChance: p(78, 3, 1),
    burnPower: p(78, 2, 1) + p(104, 2),
    holyPower: p(83, 1), holyHaste: p(83, 0),
    frostRelease: Number(on(68, 0)) * frostShieldRate * (1 + p(68, 1) / 2),
    frostChance: 2 * frostShieldRate * p(68, 2),
    frozenShields: (get(68) ? 1 : 0) + (get(100) ? clamp01(1 - (30 - p(100, 1)) / 50) * (1 + Number(on(100, 2)) + .5 * p(100, 3)) : 0),
    holyShields: p(83, 2) + Number(on(83, 3)) * p(83, 3, 2) * Math.min(1, 45 / (p(83, 3, 1) || 1)),
    fireStacks: get(104) ? get(104).stat.value2 + p(104, 0) : 0,
    fireSeconds: get(104) ? get(104).stat.value4 + p(104, 1) : 0,
    firePowerPerStack: get(104)?.stat.value ?? 0, fullFireChance: p(104, 3), fullFireHaste: p(104, 3, 1),
  };
}

const clamp01 = (number) => Math.max(0, Math.min(1, number));

export function enchantUpgrades(enchants, skills, tier) {
  const rates = {};
  const applied = enchants.map((pick, index) => {
    const conversion = (pick.stat.power ?? 0) * 100 + (pick.mode.stats.conversion ?? 0)
      + (index === 0 ? (tier?.[1] ?? 0) * skills.reduce((n, x) => n + x.mode.normal, 0) : 0);
    return { pick, conversion: Math.min(100, conversion), element: [...pick.tags].find((tag) => tag !== "인챈트") };
  });
  const total = applied.reduce((n, entry) => n + entry.conversion, 0);
  const factor = Math.min(1, 100 / (total || 1));
  for (const entry of applied) if (entry.element) rates[entry.element] = (rates[entry.element] ?? 0) + factor * entry.conversion / 100;
  const dominant = Object.keys(rates).reduce((best, tag) => !best || rates[tag] > rates[best] ? tag : best, null);
  const from = (id) => enchants.find((pick) => pick.id === id);
  const suppressed = applied.find(({ pick }) => suppressesSkills(pick));
  const inactive = skills.filter((pick) => ["메인", "서브", "소환"].some((tag) => pick.tags.has(tag)));
  const poisonAura = from(95);
  return {
    rates, dominant, tierPower: Math.min(100, total) * (tier?.[3] ?? 0) / (tier?.[2] || 1),
    suppressed: Boolean(suppressed),
    // The special basic-damage bonuses of different Smite skills don't stack.
    basicPower: suppressed ? suppressed.conversion * modParam(suppressed.pick, 3) : 0,
    attack: suppressed ? inactive.reduce((n, pick) => n + pick.mode.normal + Number(hasMod(pick, 3)), 0)
      * modParam(suppressed.pick, 3, 1) : 0,
    skillPower: applied.reduce((n, { pick, conversion }) => n + Math.min(modParam(pick, 1, 1), factor * conversion * modParam(pick, 1)), 0),
    crit: (from(94) ? 10 : 0) + modParam(from(94), 2),
    frostShields: modParam(from(93), 2), shockLimit: modParam(from(98), 2), burnPower: modParam(from(96), 2),
    poisonRate: poisonAura && hasMod(poisonAura, 2) ? modParam(poisonAura, 2, 2) / (modParam(poisonAura, 2, 1) || 1) * .65 : 0,
    bleedWave: modParam(from(92), 2) / 100, bleedWaveCooldown: modParam(from(92), 2, 2) || 3,
    holyChance: (from(97)?.stat.value ?? 0) / 100,
    holyWidth: modParam(from(97), 2), holyDuration: modParam(from(97), 2, 1),
  };
}

export function attackUpgrade(skill, context) {
  const { id, stat } = skill;
  const p = (i, j) => modParam(skill, i, j);
  const on = (i) => hasMod(skill, i);
  const { boss, tiers, rate, count, scale, pierce, poisonLevel, bleedChance, shockUptime, bleedUptime, holyShields } = context;
  const marks = [16, 17, 18, 65, 66, 67, 91];
  const effect = { damage: 1, count: 0, repeat: 0, stacks: 0, cooldown: 0, intervals: 0, bonusPower: 0 };
  if (marks.includes(id)) {
    effect.mark = p(0) / 100;
    effect.markTime = p(0, 1);
  }
  switch (id) {
    case 3:
      effect.damage += Number(on(0)) * (boss ? .55 : .80) + p(3) / 100; break;
    case 4:
      if (!boss) effect.damage += p(2) / 100 * .45;
      break;
    case 12:
      effect.area = Number(on(0)); break;
    case 13:
      effect.damage += p(2) / 100 * Math.max(0, p(2, 1) - 1); break;
    case 15:
      effect.stacks = p(0); break;
    case 19:
      effect.stacks = p(0) + p(2); break;
    case 20:
      if (on(3)) effect.delay = p(3);
      break;
    case 21:
      effect.delayChange = p(2); break;
    case 24:
      effect.spread = on(3) ? .45 : undefined; break;
    case 25:
      effect.damage += p(0) / 100; break;
    case 26:
      if (!boss && on(2)) effect.damage += .35;
      break;
    case 27:
      effect.noStatus = on(2);
      effect.damage += p(3, 1) * (boss ? .7 : .9); break;
    case 29:
      effect.bonusPower += p(1) * poisonLevel;
      if (on(3)) effect.direct = true;
      break;
    case 31:
      effect.damage += pierce * p(1) / 100;
      effect.noPierce = on(1); break;
    case 32:
      effect.damage += p(2) / 100 * Math.floor(count / 3) / Math.max(1, count);
      effect.count += p(3) / 100 * count; break;
    case 33:
      effect.critDuration = p(3); effect.critDown = p(3, 1); break;
    case 34:
      effect.repeat += p(2) * .65; break;
    case 35:
      if (on(3)) effect.spawn = 14;
      break;
    case 36:
      effect.count += p(1) / 100 * count;
      if (on(3)) effect.spawn = 30;
      break;
    case 40:
      if (on(3)) effect.damage *= (p(3) + p(3, 1) * (boss ? .85 : .95)) / 100;
      break;
    case 41:
      effect.bonusPower += p(0, 1) * (tiers["출혈"]?.[0] ?? 0) / 2;
      effect.stacks += p(1) / (p(1, 1) || 1);
      if (on(3) && !boss) effect.repeat += .8;
      break;
    case 46:
      effect.damage *= ((stat.value || 3) + p(0)) / (stat.value || 3);
      effect.intervals -= p(0, 1); break;
    case 49:
      effect.stacks += p(3, 1);
      effect.damage += Math.min(p(3), rate) * .15; break;
    case 50:
      effect.count += count * p(3, 1) / 100;
      effect.intervals -= p(0);
      if (!boss) effect.damage += p(3) / 100;
      break;
    case 51:
      effect.damage += (p(1) + p(2) + p(3)) / 100;
      if (!boss && on(0)) effect.damage += .25;
      effect.ownCrit = p(0); break;
    case 52:
      effect.count += p(1);
      if (on(3) && !boss) effect.damage += .2;
      effect.delayChange = p(0) / 100; break;
    case 53:
      if (on(3)) { effect.damage += count * p(3) / 100; effect.single = true; }
      break;
    case 54:
      effect.bonusPower += shockUptime * p(2);
      if (!boss && on(3)) effect.repeat += .35;
      break;
    case 55:
      effect.count += p(0);
      if (on(3)) effect.repeat += boss ? .45 : .8;
      break;
    case 58:
      effect.bleedResist = -p(3); effect.markTime = p(3, 1); break;
    case 59:
      effect.bonusPower += pierce * p(2);
      if (on(3) && pierce > 0) effect.damage += boss ? .40 : .70;
      break;
    case 61:
      if (on(0)) { effect.damage += Math.max(0, count - 1) * p(0) / 100; effect.single = true; }
      if (on(3) && !boss) effect.repeat += .5;
      break;
    case 62:
      if (on(2) && !boss) { effect.spawn = 41; effect.spawnRate = .4; }
      effect.singleBounce = p(3) / 100; break;
    case 63:
      effect.repeat += p(3) / 100; break;
    case 65:
      effect.critDuration = (stat.value ?? 0) + p(3);
      effect.critDown = (stat.value2 ?? 0) + p(3, 1); break;
    case 69:
      effect.repeat += on(0) ? (1 - p(0) / 100) * (1 + (p(1) + p(2)) / 100) : 0;
      if (on(3) && !boss) effect.repeat += Math.min(count, 3) * .25;
      break;
    case 70:
      effect.count += p(2); if (on(3)) effect.direct = true;
      break;
    case 71:
      effect.repeat += p(0) / 100;
      if (on(3)) effect.stacks += p(3) * p(3, 1);
      break;
    case 72:
      effect.cooldown += on(0) ? (stat.cooldown || 20) * (1 - 1 / (1 + rate)) : 0;
      effect.stacks += Number(on(1)); effect.bleedRamp = Number(on(2));
      if (on(3)) effect.count += (tiers["출혈"]?.[0] ?? 0) / 2;
      break;
    case 73:
      effect.bonusPower += p(0) * bleedUptime;
      if (on(1)) effect.stacks += bleedUptime;
      if (p(3)) effect.count += Math.min(p(3, 1), Math.floor(bleedChance / p(3)));
      break;
    case 74:
      effect.critBurst = p(0) * p(0, 1);
      effect.mark = p(2) / 100; effect.markTime = stat.duration;
      if (on(3) && !boss) effect.cooldown += p(3) / 100 * (stat.cooldown || 6) * .5;
      break;
    case 76:
      effect.damage += ((stat.value ?? 25) + p(0)) / 100 * (stat.value2 ?? 35) / 100;
      effect.bonusPower += boss ? p(3) : 0;
      effect.chance = (p(2) * ((stat.value ?? 25) + p(0))) / 100;
      effect.extraCast = p(1) / 100 * .32; break;
    case 77:
      if (p(0)) { effect.spawn = 5; effect.spawnAfterHits = p(0); }
      effect.cooldown += p(1) * (tiers["번개"]?.[0] ?? 0) / 2;
      effect.direct = on(2); break;
    case 79:
      effect.cooldown += p(0) / 100 * (stat.cooldown || 3);
      effect.count += p(1) + (p(3) ? Math.floor(context.summons / p(3)) * p(3, 1) : 0); break;
    case 81:
      effect.repeat += Number(on(3)); break;
    case 82:
      effect.bonusPower += Math.min(p(0, 1), p(0) * rate * 2) + p(2) * shockUptime; break;
    case 84:
      if (boss) effect.lifeScale = p(3);
      break;
    case 85:
      if (!boss) effect.damage += p(2) / 100 * .65;
      effect.intervals += boss ? p(3) : 0; break;
    case 86:
      effect.bonusPower += Math.min(stat.value2 ?? 50, holyShields * (stat.value ?? 5));
      effect.repeat += Math.min(p(3, 1), p(3) * holyShields) / 100; break;
    case 87:
      if (!boss) effect.life = p(3);
      break;
    case 88:
      effect.count += p(0) * (tiers["신성"]?.[0] ?? 0) / 2;
      effect.damage += p(3) / 100; break;
    case 89:
      if (p(0)) effect.count += Math.floor(Math.max(0, scale) / p(0)) * p(0, 1);
      effect.bonusPower += Math.max(0, count + effect.count - (stat.count || 1)) * p(3, 1);
      effect.damage += .60; break;
    case 90:
      if (on(3)) effect.count += boss ? 1 : 4; break;
    case 99:
      if (on(1) && !boss) effect.frostChance = 15;
      break;
    case 101:
      effect.intervals -= p(0); break;
  }
  return effect;
}
