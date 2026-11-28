import { entryKey } from "./recommendations.js";
import { preparations, unlockPrerequisiteKeys } from "./unlock-routes.js";
import { artifactTraits, requiredGear, temporaryTraits, traitGoals } from "./unlock-loadouts.js";
import { allowsSkill, artifactBag, fitBuild, resolveParty, tagsOf } from "./party.js";

export function indexEntries(snapshot) {
  return new Map([["skill", snapshot.skills], ["artifact", snapshot.artifacts]].flatMap(([type, rows]) =>
    rows.map((row) => { const key = entryKey(row, type); return [key, { ...row, key }]; })));
}

const counters = {
  a42: ["countKillChap1MiddleBossLess10HP_", 30, "회", true], a46: ["countPoisonKill_", 200, "마리"],
  a59: ["countSkill002KillModCount2_", 100, "마리"], a66: ["countPoisonKill_", 500, "마리"],
  a110: ["countKillE201NoHitArcherAndClaw", 4, "회", true], a171: ["countKillE201", 10, "회", true],
  a193: ["countArtifact193", 500, "마리"], a246: ["countArtifact246", 1000, "마리"],
  a278: ["countArtifact278", 1, "회", true], a288: ["countArtifact288", 3, "회", true],
  a315: ["countArtifact315", 3, "회", true], s26: ["countSkill028KillModCount3_", 111, "마리"],
  s27: ["countArtifact046HaveKillCount_", 100, "마리"], s31: ["countHitSkill030OnM212", 100, "회"],
  s34: ["countHitFrozenUseA043", 50, "회"], s35: ["countS014Mod3UseA083", 100, "회"],
  s36: ["countDoChillTagUseA125", 200, "회"], s45: ["countWizardWS000", 66, "회"],
  s84: ["countSkill084", 100, "초"], s87: ["countSkill087", 6, "회"], s101: ["countSkill101", 100, "마리"],
  a331: ["countArtifact331", 20, "회"], s20: ["countKillM007_", 100, "마리"], s21: ["countKillM006_", 100, "마리"],
  a155: ["countKillE201NoHitM207", 2, "회", true], a158: ["countKillE201NoHitM206", 3, "회", true],
  a76: ["countSkill029Kill_", 500, "마리"], s23: ["countSkill022Kill_", 500, "마리"],
};
const regions = { 10: "지하 감옥", 20: "독성 늪지", 30: "니플헤임 외곽" };
const compact = (v) => v.replace(/[\s"'‘’“”·-]/g, "");
const unique = (list) => [...new Set(list)];
const populated = (v) => v && !Object.keys(v.missing).length;
const sameParty = (a, b) => a.character.id === b.character.id && a.weapon.id === b.weapon.id && a.pet?.id === b.pet?.id;

function location(key, text) {
  if (["s70", "s102"].includes(key) || /폭탄마 은신처/.test(text)) return ["hideout", 32, "폭탄마 은신처"];
  if (/베네딕트/.test(text)) return ["snow", 49, "베네딕트"];
  if (/그랑펠|우제트|호테프/.test(text)) {
    if (/호테프/.test(text)) return ["desert", 44, "대서기관 호테프"];
    if (/우제트|클리어|모든 보스/.test(text)) return ["desert", 48, "고대 도시 그랑펠"];
    return ["desert", /진입/.test(text) ? 40 : 42, "고대 도시 그랑펠"];
  }
  if (/요새|템펠/.test(text)) return ["snow", /템펠|클리어/.test(text) ? 48 : 42, "철혈의 요새"];
  if (/아크론/.test(text) || (text.includes("사막") && /사막을 클리어/.test(text))) return ["desert", 38, "고대 병기 아크론"];
  if (/지룡 카라쿰/.test(text)) return ["desert", 34, "지룡 카라쿰"];
  if (/사막|작열하는 태양/.test(text)) return ["desert", /진입/.test(text) ? 30 : 32, "붉은 태양의 사막"];
  if (/니플헤임|스톤 골렘|엘드리치|폴라리스|거짓말쟁이 울|서리 웜/.test(text))
    return ["snow", /클리어|폴라리스|거짓말쟁이 울/.test(text) ? 38 : 32, "니플헤임 외곽"];
  if (/챕터\s*4/.test(text)) return ["either", 48, "챕터 4"];
  if (/챕터\s*3/.test(text)) return ["either", /클리어/.test(text) ? 38 : 32, "챕터 3"];
  if (/늪지|챕터\s*2|켈시|클라우드|Mr\. 탐/.test(text)) return ["either", /켈시|클라우드/.test(text) ? 28 : 22, "독성 늪지"];
  if (/감옥|챕터\s*1|예언자|징벌자|사악한 군집체|탐욕/.test(text))
    return ["either", /탐욕|군집체|챕터\s*1\s*보스/.test(text) ? 18 : 13, "지하 감옥"];
  return ["either", 0, "던전 진행 중"];
}

function itinerary(tasks) {
  const branch = tasks.find((t) => t.area !== "either")?.area;
  const last = Math.max(...tasks.map((t) => t.rank));
  if (branch === "hideout") return "지하 감옥 → 독성 늪지 중간 보스에서 카드키 확보 → 켈시 → 엘리베이터 파란 게이지 → 폭탄마 은신처";
  if (branch === "desert") return "지하 감옥 → 독성 늪지의 켈시 → 엘리베이터 → 붉은 태양의 사막"
    + (last >= 38 ? " → 아크론" : "") + (last >= 40 ? " → 고대 도시 그랑펠" : "") + (last === 44 ? " → 호테프" : "");
  if (branch === "snow") return "지하 감옥 → 독성 늪지 → 니플헤임 외곽" + (last >= 40 ? " → 철혈의 요새" : "")
    + (last === 49 ? " → 템펠 → 베네딕트" : "");
  if (last >= 30) return "지하 감옥 → 독성 늪지 → " + (last >= 40 ? "챕터 4까지 진행" : "챕터 3까지 진행");
  return last >= 20 ? "지하 감옥 → 독성 늪지" : last >= 10 ? "지하 감옥" : "원하는 던전에서 진행";
}

function requirements(key, condition) {
  const traits = {};
  for (const { tag, target } of traitGoals(key, condition)) traits[tag] = Math.max(traits[tag] ?? 0, target);
  for (const match of condition.matchAll(/(물리|마법|근접|번개|화염|냉기|출혈|소환|독|폭탄|연쇄|조준|투사체)\s*(?:태그의?\s*)?(?:서로 다른\s*)?스킬을?\s*(\d+)\s*종/g))
    traits["스킬/" + match[1]] = Number(match[2]);
  if (key === "a331") traits["암흑"] = 6;
  if (key === "a253") traits["화염"] = 4;
  if (key === "a246") traits["공격/연쇄"] = 1;
  if (key === "a75") traits["물리 서브"] = 1;
  if (key === "s104") traits["유물/화염"] = 7;
  if (["s70", "a134", "a357"].includes(key)) traits["공격/폭탄"] = 2;
  if (key === "s102") traits["공격/폭탄"] = 1;
  if (key === "a9") traits["공격/물리"] = 1;
  if (["a46", "a66"].includes(key)) traits["스킬/독"] = 1;
  if (key === "a179") traits["공격/화염"] = 1;
  return traits;
}

export function shortestRoute(snapshot, keys, choice) {
  const entries = indexEntries(snapshot);
  const selected = unique(keys).map((key) => entries.get(key)).filter(Boolean);
  const ordered = selected.toSorted((a, b) => a.key[0].localeCompare(b.key[0]) || a.id - b.id);
  const current = resolveParty(snapshot, choice);
  const preference = (item) => {
    const data = snapshot.combat?.[item.key[0] === "a" ? "artifacts" : "skills"]?.[item.id];
    if (!data) return 0;
    const damage = item.key[0] === "a" ? (data.power ?? 0) + (data.attack ?? 0) * 2
      : 35 * (data.power ?? 0) * (data.count ?? 1) / Math.max(1, (data.cooldown ?? 3) / 3);
    // Break ties inside the same pickup cost and slot count.
    return Math.min(.05, Math.max(0, damage / 6500));
  };
  const stats = snapshot.routeState.counters;
  const tasks = new Map(), blocked = new Map(), planned = new Set(), visiting = new Set();
  const unlocked = new Set([...entries.values()].filter((entry) => entry.unlocked).map((e) => e.key));
  const regional = snapshot.skills.filter((s) => regions[s.chapter]);
  const regionalCounts = Object.entries(regions).map(([chapter, region]) => {
    const skills = regional.filter((s) => s.chapter === Number(chapter));
    const open = skills.filter((s) => s.unlocked).length;
    return region + " " + open + "/" + skills.length + " (" + (skills.length - open) + "개 남음)";
  });
  const directCache = new Map();
  function direct(key) {
    if (directCache.has(key)) return directCache.get(key);
    const entry = entries.get(key);
    if (!entry) return [];
    const text = compact(entry.condition);
    const found = [...unlockPrerequisiteKeys(key)];
    if (key === "a227") found.push(...regional.map((s) => "s" + s.id));
    for (const other of entries.values()) {
      if (other.key === key || !["s", "a"].includes(other.key[0])) continue;
      const name = compact(other.name);
      if (text.includes((other.key[0] === "s" ? "스킬" : "유물") + name) && !text.includes(name + "없이")) found.push(other.key);
    }
    const deps = unique(found).filter((k) => k !== key && entries.has(k));
    directCache.set(key, deps);
    return deps;
  }
  function mark(key) {
    if (planned.has(key) || unlocked.has(key)) return;
    planned.add(key);
    direct(key).forEach(mark);
  }
  for (const goal of ordered) mark(goal.key);
  function acquisition(item, target, req, path = new Set()) {
    if (unlocked.has(item.key)) return 0;
    if (path.has(item.key) || item.key === target || visiting.has(item.key)) return Infinity;
    const own = requirements(item.key, item.condition);
    if (Object.entries(req).some(([tag, count]) => own[tag] >= count)) return Infinity;
    const next = new Set([...path, item.key]);
    const costs = direct(item.key).map((k) => acquisition(entries.get(k), target, req, next));
    return (planned.has(item.key) ? 1 : 3) + costs.reduce((s, n) => s + n, 0);
  }
  function buildFor(entry, text, deps) {
    const req = requirements(entry.key, text);
    const shortCheck = entry.key !== "a246" && !/스킬로 적|태그 스킬로|단계 이상인 상태에서.{0,20}\d+마리/.test(text);
    const explicitGear = entry.key === "a75" ? ["a29", "a30"] : entry.key === "s104" ? [artifactBag] : requiredGear[entry.key] ?? [];
    const mandatory = unique([...explicitGear,
      ...deps.filter((k) => compact(text).includes(compact(entries.get(k).name)))]);
    const explicitCharacter = snapshot.equipment.characters.find((c) => text.includes(c.name) &&
      (text.includes("캐릭터") || /플레이|무기|[가-힣]로 챕터|특성|계약 소환수/.test(text)));
    const forcedWeapon = explicitCharacter?.weapons.find((w) => compact(text).includes(compact(w.name)) && text.includes("무기"));
    const forcedPet = snapshot.equipment.pets.find((p) => text.includes("펫 " + p.name));
    const character = explicitCharacter ?? current.character;
    const initial = resolveParty(snapshot, { character: character.id,
      weapon: forcedWeapon?.id ?? (character.id === current.character.id ? current.weapon.id : 0), pet: forcedPet?.id ?? current.pet?.id });
    const parties = [initial];
    const alternatives = explicitCharacter ? [character] : [character, ...snapshot.equipment.characters.filter((c) =>
      c.id !== character.id && snapshot.routeState.characters[c.id]?.unlocked)];
    for (const c of alternatives) {
      const available = snapshot.routeState.characters[c.id]?.weapons ?? [0];
      const ws = forcedWeapon ? [forcedWeapon] : c.weapons.filter((w) => available.includes(w.id) &&
        (w.id === 0 || Object.keys(req).some((tag) => w.tags[tag])));
      const ps = forcedPet ? [forcedPet] : [current.pet, ...snapshot.equipment.pets.filter((p) =>
        snapshot.routeState.pets.includes(p.id) && Object.keys(req).some((tag) => p.tags[tag]))];
      for (const w of ws) for (const p of ps) {
        const option = resolveParty(snapshot, { character: c.id, weapon: w.id, pet: p?.id });
        if (!parties.some((x) => sameParty(x, option))) parties.push(option);
      }
    }
    const costs = new Map();
    const cost = (item) => {
      if (!costs.has(item.key)) costs.set(item.key, acquisition(item, entry.key, req));
      return costs.get(item.key);
    };
    let partial;
    for (const party of parties) {
      const build = fitBuild(entries, party, req, mandatory, artifactTraits, cost, shortCheck ? temporaryTraits : {}, preference);
      const deficit = (b) => b ? Object.values(b.missing).reduce((sum, n) => sum + n, 0) : Infinity;
      if (build && deficit(build) < deficit(partial?.build)) partial = { build, party };
      if (!populated(build)) continue;
      const support = build.items.filter((x) => !unlocked.has(x.key)).map((item) => item.key);
      // Explicit gear and necessary character switches constrain this task. Flexible tasks
      // can still move to another compatible party when that saves a dungeon entry.
      return { req, mandatory, support, party, shortCheck, character: explicitCharacter?.id,
        weapon: forcedWeapon?.id, pet: forcedPet?.id };
    }
    const missing = Object.entries(partial?.build.missing ?? {}).map(([tag, n]) => tag + " " + n + "개 부족").join(" · ");
    blocked.set(entry.key, entry.name + " · " + (missing || "필수 스킬과 캐릭터의 장착 조건을 확인하세요.")
      + (missing ? " (" + partial.party.label + "). 던전에서 추가 시너지 효과를 확보한 뒤 진행하세요." : ""));
    return null;
  }
  function add(key) {
    if (unlocked.has(key) || tasks.has(key) || blocked.has(key)) return;
    if (visiting.has(key)) { blocked.set(key, entries.get(key).name + " · 선행 해금 순서를 도감에서 확인하세요."); return; }
    visiting.add(key);
    const entry = entries.get(key);
    const dependencies = direct(key).filter((k) => !unlocked.has(k));
    dependencies.forEach(add);
    const level = entry.condition.match(/(.+?) 캐릭터를\s*(\d+)\s*레벨/);
    const counter = counters[key];
    const value = counter ? stats[counter[0]] : undefined;
    const progress = counter ? (Number.isInteger(value) ? Math.min(value, counter[1]).toLocaleString() : "기록 미확인")
      + " / " + counter[1].toLocaleString() + counter[2]
      + (Number.isInteger(value) ? " · 남은 " + Math.max(0, counter[1] - value).toLocaleString() + counter[2] : "") : "";
    function lobby(deps, action) {
      tasks.set(key, { id: key, key, entry, deps, lobby: true, action, progress });
    }
    if (level) {
      const c = snapshot.equipment.characters.find((c) => c.name === level[1]);
      const status = snapshot.routeState.characters[c?.id];
      lobby([], status?.level >= Number(level[2]) ? level[1] + " Lv." + status.level + "로 레벨 조건을 충족했어요. 로비 도감을 확인하세요."
        : (status?.unlocked ? "" : level[1] + " 사용 가능 여부를 확인하고, ") + "로비에서 " + level[1] + " "
          + (status?.level != null ? "Lv." + status.level + " → " : "") + "Lv." + level[2] + "을 달성한 뒤 도감을 확인하세요.");
    } else if (key === "a227" || key === "a252" || (counter && Number.isInteger(value) && value >= counter[1])) {
      lobby(dependencies, key === "a227" ? regionalCounts.join(" · ") + ". 남은 지역 스킬을 해금한 뒤 도감에서 수령하세요."
        : "조건 달성 후 로비 도감에서 " + entry.name + " 해금을 확인하세요.");
    } else {
      const stages = key === "a375" ? entry.condition.split(/\s*그리고\s*/).map((text, i) => ({ text, done: stats["checkArtifact375_" + (i + 1)] > 0 }))
        : [{ text: entry.condition }];
      const stageIds = [];
      for (const [stage, { text, done }] of stages.entries()) {
        if (done) continue;
        const config = buildFor(entry, text, direct(key));
        if (!config) break;
        for (const dep of config.support) if (!dependencies.includes(dep)) { dependencies.push(dep); add(dep); }
        const [area, rank, place] = location(key, text);
        const bossCount = counter?.[3] ? counter[1] : /(?:베네딕트|엘드리치).*?(\d+)회 처치/.exec(text)?.[1];
        const times = Math.max(1, Number(bossCount ?? 1) - (value ?? 0));
        let previous;
        for (let i = 0; i < times; i++) {
          const id = (stages.length === 1 && i === times - 1) ? key : key + "." + stage + "." + i;
          const action = bossCount ? text.replace(/\d+\s*회\s*처치/, "이번 판에 한 번 처치")
            + (times > 1 ? " (" + (Number.isInteger(value) ? "남은 보스전 " : "누적 기록 미확인 · 최대 ")
              + (i + 1) + "/" + times + ")" : "") : text;
          tasks.set(id, { id, key, entry, action, progress, deps: unique([...dependencies, ...(previous ? [previous] : [])]),
            area, rank, place, ...config, end: /사망|죽음을|죽음 을|죽음을 경험/.test(text),
            genericDeath: /죽음/.test(text) && rank === 0, ongoing: counter && !counter[3] && times === 1 });
          previous = id;
        }
        stageIds.push(previous);
      }
      if (stages.length > 1 && !blocked.has(key)) lobby(stageIds, "두 지역의 조건을 달성한 뒤 보온석을 도감에서 확인하세요.");
    }
    visiting.delete(key);
  }
  for (const entry of ordered) add(entry.key);

  const work = [...tasks.values()];
  const start = new Set(unlocked);
  const ready = (t, done) => !blocked.has(t.key) && !done.has(t.id) && t.deps.every((d) => done.has(d));
  function collect(done) {
    const found = [];
    for (;;) {
      const next = work.filter((t) => t.lobby && ready(t, done));
      if (!next.length) return found;
      for (const t of next) { done.add(t.id); found.push(t); }
    }
  }
  const before = collect(start);
  const packCache = new Map();
  function pack(group, done) {
    if (new Set(group.map((t) => t.area).filter((area) => area !== "either")).size > 1) return null;
    if (group.some((t) => t.end && !t.genericDeath && group.some((u) => u.rank > t.rank))) return null;
    if (group.filter((t) => t.end).length > 1 && !group.some((t) => t.genericDeath)) return null;
    const encounters = [["예언자", "징벌자"], ["거짓말쟁이 울", "폴라리스"]];
    if (encounters.some((pair) => pair.every((name) => group.some((t) => t.action.includes(name))))) return null;
    const options = [current, ...group.map((t) => t.party)];
    const req = {}, mandatory = unique(group.flatMap((t) => t.mandatory));
    for (const t of group) for (const [tag, n] of Object.entries(t.req)) req[tag] = Math.max(req[tag] ?? 0, n);
    const checkpoints = group.filter((t) => Object.keys(t.req).length);
    const temporary = checkpoints.every((t) => t.shortCheck) && new Set(checkpoints.map((t) => t.rank)).size <= 1;
    if (Object.values(req).reduce((states, n) => states * (n + 1), 1) > 1500 && group.length > 1) return null;
    if (mandatory.some((k) => !done.has(k))) return null;
    const available = [...done].filter((k) => !unlocked.has(k) && entries.has(k) &&
      ((k[0] === "a" && (Object.keys(req).some((tag) => tag.startsWith("유물/")) ||
        artifactTraits[entries.get(k).id] || (temporary && temporaryTraits[entries.get(k).id]))) ||
        (k[0] === "s" && Object.keys(req).some((tag) => tagsOf(entries.get(k)).includes(tag.replace(/^(스킬|공격)\//, "")))))).sort();
    for (const [i, party] of options.entries()) {
      if (options.slice(0, i).some((p) => sameParty(p, party))) continue;
      if (group.some((t) => (t.character && t.character !== party.character.id) || (t.weapon != null && t.weapon !== party.weapon.id)
        || (t.pet != null && t.pet !== party.pet?.id))) continue;
      const cacheKey = JSON.stringify([party.choice, Object.entries(req).sort(), [...mandatory].sort(), available, temporary]);
      if (!packCache.has(cacheKey)) {
        const build = fitBuild(entries, party, req, mandatory, artifactTraits, (item) => done.has(item.key) ? 0 : Infinity,
          temporary ? temporaryTraits : {}, preference);
        packCache.set(cacheKey, populated(build) ? build : null);
      }
      const build = packCache.get(cacheKey);
      if (build) return { party, build, req };
    }
    return null;
  }
  function advance(done, group, fit) {
    const next = new Set(done);
    group.forEach((t) => next.add(t.id));
    const after = collect(next);
    return { next, run: { tasks: group.toSorted((a,b) => Number(a.genericDeath) - Number(b.genericDeath) || a.rank - b.rank || Number(a.end) - Number(b.end)),
      ...fit, path: itinerary(group), after,
      tips: unique(group.flatMap((t) => [
        ...(preparations[t.key] ?? []),
        ...(/베네딕트/.test(t.action) ? ["도전 모드 첫 클리어 후 템펠의 숨은 페이즈를 누적 5회 처치하세요. 베네딕트에 갈 판에는 지하 감옥에서 라스를 처치하고, 템펠 보스방 앞에서 왕의 그릇(9,999골드)을 구매하세요."] : []),
      ])) } };
  }
  const active = work.filter((t) => !t.lobby);
  const children = new Map();
  for (const t of active) for (const dep of t.deps) {
    if (!children.has(dep)) children.set(dep, []);
    children.get(dep).push(t.id);
  }
  const depths = new Map();
  function depth(id, visiting = new Set()) {
    if (depths.has(id)) return depths.get(id);
    if (visiting.has(id)) return 0;
    const n = 1 + Math.max(0, ...(children.get(id) ?? []).map((c) => depth(c, new Set([...visiting, id]))));
    depths.set(id, n);
    return n;
  }
  function greedy(variant) {
    let done = start;
    const runs = [];
    for (;;) {
      const early = (t) => Number(Boolean(t.ongoing) && keys.includes(t.key));
      const options = active.filter((t) => ready(t, done)).sort((a, b) =>
        (variant === 3 ? early(b) - early(a) : 0) || (depth(b.id) - depth(a.id))
        || (variant === 1 ? b.rank - a.rank : variant === 2 ? a.rank - b.rank : Number(b.area !== "either") - Number(a.area !== "either"))
        || Number(sameParty(current, b.party)) - Number(sameParty(current, a.party)));
      const group = [];
      let fit;
      for (const t of options) {
        const candidate = pack([...group, t], done);
        if (candidate) { group.push(t); fit = candidate; }
      }
      if (!group.length) break;
      const move = advance(done, group, fit);
      runs.push(move.run);
      done = move.next;
    }
    return { runs, done };
  }
  let best = greedy(0), exact = false;
  const left = (plan) => selected.filter((e) => !plan.done.has(e.key)).length;
  const changes = (plan) => plan.runs.filter((r, i) => !sameParty(r.party, i ? plan.runs[i - 1].party : current)).length;
  const orderCost = (plan) => plan.runs.reduce((n, run, i) => n + i * run.tasks.filter((t) => t.ongoing && keys.includes(t.key)).length, 0);
  const travel = (plan) => plan.runs.reduce((n, r) => n + Math.max(...r.tasks.map((t) => t.rank)), 0);
  function better(a, b) {
    const score = (p) => [left(p), p.runs.length, orderCost(p), changes(p), travel(p)];
    const x = score(a), y = score(b);
    const i = x.findIndex((n, j) => n !== y[j]);
    return i >= 0 && x[i] < y[i];
  }
  if (active.length <= 70) for (const v of [1, 2, 3]) {
    const candidate = greedy(v);
    if (better(candidate, best)) best = candidate;
  }
  if (active.length <= 10 && !left(best)) {
    // Explore compatible ready subsets with the same future unlock state only once.
    const queue = [{ done: start, runs: [] }], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const plan = queue[i];
      if (plan.runs.length >= best.runs.length - 1) continue;
      const options = active.filter((t) => ready(t, plan.done));
      for (let mask = (1 << options.length) - 1; mask > 0; mask--) {
        const group = options.filter((_, bit) => mask & (1 << bit));
        const fit = pack(group, plan.done);
        if (!fit) continue;
        const move = advance(plan.done, group, fit);
        const signature = active.filter((t) => move.next.has(t.id)).map((t) => t.id).join(",");
        if (seen.has(signature)) continue;
        seen.add(signature);
        const candidate = { done: move.next, runs: [...plan.runs, move.run] };
        if (!left(candidate)) { if (better(candidate, best)) best = candidate; }
        else queue.push(candidate);
      }
    }
    exact = true;
  }
  // Revisit the order of independent runs. Finish outstanding runs in the
  // equipped party before a forced character or weapon change when possible.
  const remainingRuns = [...best.runs], reordered = { runs: [], done: start };
  let equipped = current;
  while (remainingRuns.length) {
    const available = remainingRuns.filter((run) => run.tasks.every((t) => ready(t, reordered.done)))
      .sort((a, b) => Number(sameParty(b.party, equipped)) - Number(sameParty(a.party, equipped)));
    const run = available.find((r) => pack(r.tasks, reordered.done));
    if (!run) break;
    const move = advance(reordered.done, run.tasks, pack(run.tasks, reordered.done));
    reordered.runs.push(move.run);
    reordered.done = move.next;
    equipped = move.run.party;
    remainingRuns.splice(remainingRuns.indexOf(run), 1);
  }
  if (!remainingRuns.length && better(reordered, best)) best = reordered;
  // Only original objectives and their mandatory prerequisites establish the branch bound.
  // Either path may host a common objective. Snow and desert require separate entrances.
  const minimumVisits = (area) => {
    const visits = new Map();
    for (const task of active.filter((t) => t.area === area && planned.has(t.key))) {
      const repeat = counters[task.key];
      const countKnown = repeat?.[3] && Number.isInteger(stats[repeat[0]]);
      visits.set(task.key, countKnown ? (visits.get(task.key) ?? 0) + 1 : 1);
    }
    return Math.max(0, ...visits.values());
  };
  const branchMinimum = Math.max(minimumVisits("snow") + minimumVisits("desert"), minimumVisits("either"));
  const blackStar = entries.get("a246");
  let trackingStar = false;
  for (const run of best.runs) {
    if (run.tasks.some((t) => t.key === "a246")) { trackingStar = true; continue; }
    if (!trackingStar || !blackStar) continue;
    const skillChain = run.build.items.filter((e) => e.key[0] === "s" && tagsOf(e).includes("연쇄"));
    const chain = (run.party.traits["연쇄"] ?? 0) + skillChain.length
      + run.build.items.filter((e) => e.key === "a59").length;
    if (chain >= 4 && skillChain.some((s) => !tagsOf(s).includes("버프"))) run.continued = [
      blackStar.name + "이 남았으면 연쇄 4 이상을 유지하고 연쇄 공격 스킬로 막타를 내세요."];
  }
  return { before, runs: best.runs, exact, branchMinimum, current, selected, complete: selected.filter((e) => unlocked.has(e.key)),
    pending: selected.filter((e) => !best.done.has(e.key)),
    problems: [...blocked.values()], regionalCounts, hasRegional: keys.includes("a227") && !unlocked.has("a227") };
}
