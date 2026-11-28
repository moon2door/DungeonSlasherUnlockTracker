import { damageLoadout } from "./damage-build.js";
import { indexEntries, shortestRoute } from "./route-solver.js";

self.onmessage = handleRequest;
let context;
function handleRequest({ data }) {
  if (data.init) {
    context = data.init;
    return;
  }
  try {
    const { snapshot, party } = context ?? data;
    const plan = shortestRoute(snapshot, data.keys, party);
    const entries = indexEntries(snapshot);
    const known = new Set(plan.before.map(({ key }) => key));
    for (const run of plan.runs) {
      if (!data.goal || run.tasks.some(({ key }) => key === data.goal)) {
        run.loadout = damageLoadout(snapshot, entries, run, known);
        if (data.goal) break;
      }
      for (const task of [...run.tasks, ...run.after]) if (task.id === task.key) known.add(task.key);
    }
    if (data.goal) {
      const index = plan.runs.findIndex((run) => run.tasks.some((task) => task.key === data.goal));
      const run = plan.runs[index];
      const preview = run ? { loadout: run.loadout, party: run.party.label, stage: index + 1, path: run.path }
        : { note: plan.problems[0] ?? (plan.pending.length ? "선행 해금 조건을 확인하세요." : "로비에서 해금") };
      self.postMessage({ goal: data.goal, preview });
    } else {
      self.postMessage({ plan });
    }
  } catch {
    self.postMessage({ goal: data.goal, error: "구성을 계산하지 못했어요. 새로고침한 뒤 다시 시도해 주세요." });
  }
}
