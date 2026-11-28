import { artifactBag, tagsOf } from "./party.js";
import { temporaryTraits } from "./unlock-loadouts.js";

const make = (tag, className, content = "") => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
};

function row(label, items, loadout, iconFrame) {
  const line = make("div", "gear-row");
  line.append(make("strong", "gear-label", label));
  const list = make("ul", "gear-items");
  list.setAttribute("aria-label", label);
  const counted = new Map();
  for (const item of items) {
    const key = item.key + "." + (item.upgrade?.mask ?? 0);
    const entry = counted.get(key);
    if (entry) {
      entry.count++;
      for (const note of item.upgrade?.notes ?? []) entry.notes.add(note);
    } else counted.set(key, { item, count: 1, notes: new Set(item.upgrade?.notes) });
  }
  for (const { item, count, notes } of counted.values()) {
    const pick = make("li", "loadout-item");
    pick.dataset.gearKey = item.key;
    if (item.icon >= 0) pick.append(iconFrame(item.icon));
    pick.append(make("span", "loadout-name", item.name + (count > 1 ? " ×" + count : "")));
    if (item.key === loadout.expandedRelic)
      pick.append(make("span", "gear-mark", "7번째 칸"));
    if (item.key === artifactBag) pick.append(make("span", "gear-mark", "유물 슬롯 +1"));
    if (item.key === "a227") pick.append(make("span", "gear-mark", "스킬 칸 3개"));
    if (item.key === "a35") pick.append(make("span", "gear-mark", "서브 발동 불가"));
    if (item.key === "a88") pick.append(make("span", "gear-mark", "신성만 발동"));
    if (item.key === "a90") pick.append(make("span", "gear-mark", "기본 기술 중심"));
    if (item.key === "a104") pick.append(make("span", "gear-mark", "조작 반전"));
    if (item.upgrade) {
      const { mask, normal, special } = item.upgrade;
      const label = special ? "특수 개조" : "일반 개조 " + normal + "회";
      pick.dataset.upgradeMask = mask;
      pick.title = [...notes].join("\n");
      pick.append(make("span", special ? "gear-mark gear-special-upgrade" : "gear-mark", label));
    }
    if (loadout.consumables?.includes(item.key) && temporaryTraits[item.id]) {
      const duration = temporaryTraits[item.id] + " +1 · 2스테이지" + (item.id >= 211 ? " · 피격 시 해제" : "");
      pick.append(make("span", "gear-mark", duration));
    }
    list.append(pick);
  }
  line.append(list);
  return line;
}

export function gearView(loadout, iconFrame) {
  const result = make("div", "run-gear");
  for (const [kind, label] of [["required", "필수"], ["optional", "남는 자리"]]) {
    const section = make("section", "gear-group");
    section.dataset.gearGroup = kind;
    const heading = make("div", "gear-head");
    heading.append(make("h4", "", label));
    if (kind === "optional" && loadout.bonuses?.length)
      heading.append(make("span", "gear-synergies", loadout.bonuses.join(" · ")));
    section.append(heading);
    const attacks = [], support = [], relics = [], used = [];
    for (const item of loadout[kind]) {
      if (item.key[0] === "s") {
        (tagsOf(item).some((tag) => tag === "버프" || tag === "인챈트") ? support : attacks).push(item);
      } else {
        (item.key === artifactBag || loadout.consumables?.includes(item.key) ? used : relics).push(item);
      }
    }
    if (kind === "optional" && loadout.bag && !loadout.required.some((item) => item.key === artifactBag)) used.push(loadout.bag);
    for (const [title, list] of [["공격 스킬", attacks], ["버프·인챈트", support], ["유물", relics], ["획득·사용", used]]) {
      if (list.length) section.append(row(title, list, loadout, iconFrame));
    }
    if (section.childElementCount === 1)
      section.append(make("p", "gear-empty", kind === "required" ? "지정 장비 없음" : "추가 추천 없음"));
    result.append(section);
  }
  return result;
}
