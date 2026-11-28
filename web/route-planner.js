import { gearView } from "./gear-view.js";
import { resolveParty } from "./party.js";
import { indexEntries } from "./route-solver.js";

const $ = (id) => document.getElementById(id);
function node(tag, value, className) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  if (className) el.className = className;
  return el;
}
function line(parent, heading, value) {
  if (!value) return;
  const p = node("p", "", "route-line");
  p.append(node("strong", heading), document.createTextNode(value));
  parent.append(p);
}
const listNames = (items) => items.map((x) => x.name).join(" · ");
function taskList(tasks, selected) {
  const list = node("ul", "", "route-task-list");
  for (const task of tasks) {
    const row = node("li");
    const heading = node("div", "", "route-task-head");
    heading.append(node("strong", task.entry.name));
    if (!selected.has(task.key)) heading.append(node("span", "선행 해금", "route-meta"));
    if (!task.lobby) heading.append(node("span", task.place, "route-meta"));
    if (task.progress) heading.append(node("span", "세이브 " + task.progress, "route-progress"));
    row.append(heading, node("p", task.action));
    list.append(row);
  }
  return list;
}
function displayPlan(plan, iconFrame) {
  const result = $("route-result");
  const selected = new Set(plan.selected.map((e) => e.key));
  const fragment = document.createDocumentFragment();
  if (plan.complete.length === plan.selected.length) {
    fragment.append(node("h3", "선택한 목표를 모두 해금했어요."), node("p", listNames(plan.complete), "route-caption"));
    result.replaceChildren(fragment);
    return;
  }
  const minimum = plan.branchMinimum === plan.runs.length && !plan.pending.length;
  const title = plan.runs.length ? (minimum ? "지역 동선 · 최소 " : "권장 동선 · 출전 ") + plan.runs.length + "판" : plan.pending.length ? "출전 구성 확인" : "로비에서 마무리";
  fragment.append(node("h3", title));
  if (plan.complete.length) line(fragment, "이미 해금", listNames(plan.complete));
  if (plan.hasRegional) line(fragment, "악마의 왼쪽 손", plan.regionalCounts.join(" · "));
  if (plan.before.length) {
    const prep = node("details", "", "route-stage");
    prep.open = !plan.runs.length;
    prep.append(node("summary", "출발 전 · 로비 " + plan.before.length + "개"), taskList(plan.before, selected));
    fragment.append(prep);
  }
  const index = node("nav", "", "route-index");
  index.setAttribute("aria-label", "판별 경로 바로가기");
  if (plan.runs.length > 1) fragment.append(index);
  for (const [i, run] of plan.runs.entries()) {
    const section = node("details", "", "route-stage");
    section.open = i === 0;
    const head = node("summary", "", "route-run-head");
    head.append(node("span", String(i + 1) + "판", "route-run-number"), node("strong", run.path));
    section.append(head);
    const jump = node("button", String(i + 1) + "판", "quiet");
    jump.type = "button";
    jump.addEventListener("click", () => {
      section.open = true;
      section.scrollIntoView({ block: "start" });
      head.focus({ preventScroll: true });
    });
    index.append(jump);
    const switched = JSON.stringify(run.party.choice) !== JSON.stringify(plan.current.choice);
    line(section, switched ? "이번 판 교체" : "출전", run.party.label);
    if (run.party.unconfirmed.length) line(section, "보유 확인 필요", run.party.unconfirmed.join(" · "));
    line(section, "목표 시너지", Object.entries(run.req).map(([tag, n]) =>
      tag.startsWith("스킬/") ? tag.slice(3) + " 스킬 " + n + "종"
        : tag.startsWith("공격/") ? tag.slice(3) + " 공격 스킬 " + n + "종"
        : tag.startsWith("유물/") ? tag.slice(3) + " 유물 " + n + "종"
        : tag === "물리 서브" ? "물리 서브 스킬 " + n + "종" : tag + " " + n).join(" · "));
    section.append(gearView(run.loadout, iconFrame));
    if (run.continued?.length) line(section, "누적 이어가기", run.continued.join(" · "));
    if (run.tips.length) {
      const details = node("details", "", "route-tips");
      details.append(node("summary", "진행 팁"));
      for (const tip of run.tips) details.append(node("p", tip));
      section.append(details);
    }
    section.append(taskList(run.tasks, selected));
    if (run.after.length) {
      section.append(node("h5", "귀환 후 · 로비"), taskList(run.after, selected));
    }
    fragment.append(section);
  }
  if (plan.pending.length) {
    const missing = node("section", "", "route-stage route-missing");
    missing.append(node("h4", "추가 준비가 필요한 목표"));
    for (const p of plan.problems) missing.append(node("p", p));
    for (const e of plan.pending) line(missing, e.name, e.condition);
    fragment.append(missing);
  }
  result.replaceChildren(fragment);
}

export function createRoutePlanner(favorites, busy, iconFrame) {
  let snapshot, entries = new Map(), options, loaded = false, shown = false, worker;
  let preferences = { goals: [], party: null };
  let queue = Promise.resolve(), revision = 0;
  const picker = $("route-picker");
  const pickerSearch = $("route-picker-search");
  const pickerKind = $("route-picker-kind");
  const picked = new Set();
  const report = (message) => {
    $("route-notice").textContent = message;
    $("route-notice").hidden = !message;
  };
  async function request(change) {
    const init = change ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) } : {};
    const r = await fetch("./planner", { ...init, cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error("목표 묶음을 저장하거나 불러올 수 없어요. 새로고침해 주세요.");
    return r.json();
  }
  function calculate() {
    worker?.terminate();
    worker = null;
    $("route-hide").hidden = !shown || !preferences.goals.length;
    if (!snapshot || !shown || !preferences.goals.length) { $("route-result").hidden = true; return; }
    const result = $("route-result");
    result.hidden = false;
    result.setAttribute("aria-busy", "true");
    result.replaceChildren(node("p", "현재 세이브와 출전 구성으로 경로를 계산하는 중…", "route-caption"));
    worker = new Worker(new URL("./route-worker.js", import.meta.url), { type: "module" });
    const running = worker;
    const finish = (plan, error) => {
      if (running !== worker) return;
      running.terminate();
      worker = null;
      result.setAttribute("aria-busy", "false");
      if (plan) displayPlan(plan, iconFrame);
      else result.replaceChildren(node("p", error || "계산에 실패했어요. 최단경로를 다시 눌러 주세요.", "notice"));
    };
    running.onmessage = ({ data }) => finish(data.plan, data.error);
    running.onerror = () => finish();
    running.postMessage({ snapshot, keys: preferences.goals, party: options.choice });
  }
  function availableGoals() {
    const added = new Set(preferences.goals);
    return [...entries.values()].filter((entry) => !entry.unlocked && !added.has(entry.key));
  }
  function updatePickerAdd() {
    const button = $("route-picker-add");
    button.disabled = !picked.size || !loaded || busy();
    button.textContent = picked.size ? picked.size + "개 담기" : "담기";
  }
  function renderPicker() {
    const normalizeName = (name) => name.normalize("NFC").toLowerCase().replace(/\s+/g, "");
    const query = normalizeName(pickerSearch.value);
    const available = availableGoals();
    const validKeys = new Set(available.map((entry) => entry.key));
    for (const key of picked) if (!validKeys.has(key)) picked.delete(key);

    const rows = document.createDocumentFragment();
    for (const entry of available) {
      const skill = entry.key[0] === "s";
      const kind = skill ? "skill" : "artifact";
      if (pickerKind.value !== "all" && pickerKind.value !== kind) continue;
      if (query && !normalizeName(entry.name).includes(query)) continue;

      const row = node("li");
      const label = node("label", "", "route-picker-item");
      const box = node("input", "", "route-check");
      box.type = "checkbox";
      box.checked = picked.has(entry.key);
      box.setAttribute("aria-label", entry.name + " 선택");
      box.addEventListener("change", () => {
        if (box.checked) picked.add(entry.key);
        else picked.delete(entry.key);
        updatePickerAdd();
      });

      const text = node("span");
      const type = skill ? "스킬" : entry.kindLabel || "유물";
      const description = entry.grade ? type + " · " + entry.grade : type;
      text.append(node("strong", entry.name), node("span", description, "route-meta"));
      if (entry.condition) text.append(node("span", entry.condition, "route-caption route-picker-condition"));
      label.append(box, text);
      row.append(label);
      rows.append(row);
    }
    const list = $("route-picker-list");
    list.hidden = !rows.childNodes.length;
    $("route-picker-empty").hidden = !list.hidden;
    list.replaceChildren(rows);
    list.scrollTop = 0;
    updatePickerAdd();
  }
  function updateControls() {
    const disable = !loaded || !snapshot || busy();
    for (const id of ["party-character", "party-weapon", "party-pet"]) $(id).disabled = disable;
    $("route-calculate").disabled = disable || !preferences.goals.length;
    $("route-clear").disabled = disable || !preferences.goals.length;
    $("route-picker-open").disabled = disable;
    $("route-favorites").disabled = disable || ![...(favorites() ?? [])].some((k) => entries.has(k) && !preferences.goals.includes(k));
    for (const control of document.querySelectorAll("[data-route-key]")) {
      control.checked = preferences.goals.includes(control.dataset.routeKey);
      control.disabled = disable;
    }
    for (const button of $("route-basket").querySelectorAll("button")) button.disabled = disable;
    if (picker.open) updatePickerAdd();
  }
  function fill(select, rows, chosen) {
    select.replaceChildren(...rows.map(([value, label]) => new Option(label, value)));
    select.value = String(chosen);
  }
  function render() {
    if (!snapshot) return;
    options = resolveParty(snapshot, preferences.party);
    const { characters, pets } = snapshot.equipment;
    const state = snapshot.routeState;
    const ownership = (owned) => owned ? "" : " · 보유 미확인";
    fill($("party-character"), characters.map((c) => {
      const s = state.characters[c.id];
      return [c.id, c.name + (s?.unlocked ? " · Lv." + s.level : " · 보유 미확인")];
    }), options.character.id);
    const ownedWeapons = state.characters[options.character.id]?.weapons ?? [];
    fill($("party-weapon"), options.character.weapons.map((w) => [w.id, w.name + ownership(w.id === 0 || ownedWeapons.includes(w.id))]), options.weapon.id);
    fill($("party-pet"), [["", "미장착"], ...pets.map((p) => [p.id, p.name + ownership(state.pets.includes(p.id))])], options.pet?.id ?? "");
    const tags = Object.entries(options.traits).map(([tag,n]) => tag + " +" + n).join(" · ");
    $("party-info").textContent = (tags ? "출전 시너지  " + tags : "출전 장비 시너지 없음")
      + (options.unconfirmed.length ? "  /  보유 확인 필요  " + options.unconfirmed.join(" · ") : "")
      + (/불가|획득 가능/.test(options.character.passive) ? "  /  " + options.character.passive : "");
    const basket = $("route-basket");
    const chips = document.createDocumentFragment();
    for (const key of preferences.goals) {
      const e = entries.get(key);
      if (!e) continue;
      const chip = node("button", e.name + (e.unlocked ? " ✓" : "") + " ×", "route-chip");
      chip.type = "button";
      chip.setAttribute("aria-label", e.name + " 묶음에서 빼기");
      chip.addEventListener("click", () => change({ action: "remove", keys: [key] }));
      chips.append(chip);
    }
    if (!chips.childNodes.length) chips.append(node("span", "함께 해금할 목표를 담아 주세요.", "route-caption"));
    basket.replaceChildren(chips);
    $("route-count").textContent = preferences.goals.length + "개";
    $("route-count").hidden = !preferences.goals.length;
    if (picker.open) renderPicker();
    updateControls();
    calculate();
  }
  function change(patch) {
    if (!loaded || !snapshot || busy()) return;
    const id = ++revision;
    const goals = new Set(preferences.goals);
    if (patch.action === "clear") goals.clear();
    if (patch.action === "add") patch.keys.forEach((k) => goals.add(k));
    if (patch.action === "remove") patch.keys.forEach((k) => goals.delete(k));
    preferences = { goals: [...goals], party: patch.party ?? preferences.party };
    if (!goals.size) shown = false;
    render();
    queue = queue.then(async () => {
      try {
        const saved = await request(patch);
        if (id === revision) {
          report("");
          if (JSON.stringify(saved) !== JSON.stringify(preferences)) { preferences = saved; render(); }
        }
      } catch {
        report("변경 사항을 저장하지 못했어요. 새로고침해 저장된 선택을 다시 확인하세요.");
      }
    });
  }
  $("route-picker-open").addEventListener("click", () => {
    picked.clear();
    pickerSearch.value = "";
    pickerKind.value = "all";
    renderPicker();
    picker.showModal();
  });
  pickerSearch.addEventListener("input", renderPicker);
  pickerKind.addEventListener("change", renderPicker);
  $("route-picker-close").addEventListener("click", () => picker.close());
  $("route-picker-add").addEventListener("click", () => {
    const available = new Set(availableGoals().map((entry) => entry.key));
    const keys = [...picked].filter((key) => available.has(key));
    if (!keys.length || !loaded || busy()) return;
    picker.close();
    change({ action: "add", keys });
  });
  $("route-favorites").addEventListener("click", () => change({ action: "add", keys: [...(favorites() ?? [])].filter((k) => entries.has(k)) }));
  $("route-clear").addEventListener("click", () => change({ action: "clear" }));
  $("route-hide").addEventListener("click", () => { shown = false; calculate(); $("route-calculate").focus(); });
  $("route-calculate").addEventListener("click", () => { shown = true; calculate(); });
  $("party-character").addEventListener("change", (e) => change({ action: "party",
    party: { character: e.target.value, weapon: 0, pet: options.choice.pet } }));
  $("party-weapon").addEventListener("change", (e) => change({ action: "party",
    party: { ...options.choice, weapon: Number(e.target.value) } }));
  $("party-pet").addEventListener("change", (e) => change({ action: "party",
    party: { ...options.choice, pet: e.target.value === "" ? null : Number(e.target.value) } }));
  return {
    async load() {
      await queue;
      try { preferences = await request(); loaded = true; report(""); }
      catch { report("저장된 목표를 불러오지 못했어요. 새로고침해 주세요."); }
    },
    update(data) { snapshot = data; entries = indexEntries(data); render(); },
    updateControls, party: () => options,
    checkbox(key, name) {
      const box = node("input", "", "route-check");
      box.type = "checkbox";
      box.dataset.routeKey = key;
      box.setAttribute("aria-label", name + " 경로에 담기");
      box.title = "해금 경로에 담기";
      box.checked = preferences.goals.includes(key);
      box.disabled = !loaded || busy();
      box.addEventListener("change", () => change({ action: box.checked ? "add" : "remove", keys: [key] }));
      return box;
    },
  };
}
