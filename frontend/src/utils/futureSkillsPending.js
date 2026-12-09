const PREFIX = "future-skills-pending:";

function key(studentId) {
  if (typeof studentId !== "string" || !studentId) throw new Error("Student identity unavailable.");
  return PREFIX + encodeURIComponent(studentId);
}

export function readPending(studentId) {
  const raw = sessionStorage.getItem(key(studentId));
  if (!raw) return null;
  const item = JSON.parse(raw);
  if (!item || typeof item.challenge !== "string" || !item.challenge ||
      !Number.isInteger(item.version) || item.version < 1 ||
      !Number.isInteger(item.expected_revision) || item.expected_revision < 1 ||
      typeof item.request_id !== "string" || !item.request_id || item.request_id.length > 128) {
    throw new Error("Saved submission metadata is invalid.");
  }
  return { challenge: item.challenge, version: item.version,
    expected_revision: item.expected_revision, request_id: item.request_id };
}

export function savePending(studentId, item) {
  sessionStorage.setItem(key(studentId), JSON.stringify({
    challenge: item.challenge, version: item.version,
    expected_revision: item.expected_revision, request_id: item.request_id,
  }));
}

export function clearPending(studentId) {
  sessionStorage.removeItem(key(studentId));
}
