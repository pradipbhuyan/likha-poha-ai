export const PREFIX = "CLASSROOM DESIGN v1\n";
export const LIBRARY = [
  ["desk", "Student desk", "▤"], ["seat", "Student seat", "◉"],
  ["teacher", "Teacher desk", "▣"], ["board", "Whiteboard", "▭"],
  ["door", "Door / entrance", "⇥"], ["storage", "Storage shelves", "▥"],
  ["reading", "Reading corner", "▧"], ["quiet", "Quiet learning area", "◌"],
  ["group", "Collaborative table", "▦"], ["route", "Clear circulation space", "↔"],
  ["sign", "Visual sign", "◇"], ["adjustable", "Adjustable desk", "⇅"],
];
const shape = (v, keys) => v && keys.every((k) => typeof v[k] === "string");
export function parseClassroom(text) {
  if (typeof text !== "string" || !text.startsWith(PREFIX)) return null;
  try {
    const v = JSON.parse(text.slice(PREFIX.length));
    if (!shape(v, ["scenario", "customPriority", "rationale", "improvement"]) || ![6, 8].includes(v.width) || ![4, 6].includes(v.height) || !Number.isSafeInteger(v.nextId) || v.nextId < 1 || !Array.isArray(v.priorities) || !v.priorities.every((p) => typeof p === "string") || !Array.isArray(v.objects) || v.objects.length > 30 || !Array.isArray(v.annotations) || v.annotations.length > 24) return null;
    if (!v.objects.every((o) => shape(o, ["id", "type", "label"]) && LIBRARY.some(([t]) => t === o.type) && Number.isInteger(o.x) && o.x >= 0 && o.x < v.width && Number.isInteger(o.y) && o.y >= 0 && o.y < v.height && [0, 90, 180, 270].includes(o.rotation))) return null;
    if (new Set(v.objects.map((o) => o.id)).size !== v.objects.length || new Set(v.objects.map((o) => `${o.x},${o.y}`)).size !== v.objects.length) return null;
    if (!v.annotations.every((a) => shape(a, ["id", "label", "help"]) && Number.isInteger(a.x) && a.x >= 0 && a.x < v.width && Number.isInteger(a.y) && a.y >= 0 && a.y < v.height)) return null;
    if (v.route !== null && (!v.route || typeof v.route.start !== "string" || typeof v.route.end !== "string" || typeof v.route.signature !== "string" || !Array.isArray(v.route.path))) return null;
    return v;
  } catch { return null; }
}
export const signature = (v) => JSON.stringify([v.width, v.height, v.objects.map(({ id, type, x, y }) => [id, type, x, y])]);
export function findClassroomRoute(v, startId, endId) {
  const start = v.objects.find((o) => o.id === startId && o.type === "door");
  const end = v.objects.find((o) => o.id === endId && o.id !== startId);
  if (!start || !end) return null;
  const key = (x, y) => `${x},${y}`;
  const blocked = new Set(v.objects.filter((o) => !["door", "route", "sign"].includes(o.type) && o.id !== end.id).map((o) => key(o.x, o.y)));
  const queue = [[start.x, start.y]], previous = new Map([[key(start.x, start.y), null]]);
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    if (x === end.x && y === end.y) {
      const path = [];
      for (let k = key(x, y); k !== null; k = previous.get(k)) path.push(k);
      return path.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, k = key(nx, ny);
      if (nx >= 0 && nx < v.width && ny >= 0 && ny < v.height && !blocked.has(k) && !previous.has(k)) {
        previous.set(k, key(x, y)); queue.push([nx, ny]);
      }
    }
  }
  return [];
}
