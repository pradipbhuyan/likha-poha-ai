/**
 * AdminBulkTools.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Bulk admin operations panel.
 * Tabs: Assign Teacher | Reset Passwords | Grant Access | Export | Import CSV
 *
 * Props:
 *  accessToken   — admin JWT
 *  allStudents   — in-memory students array
 *  allTeachers   — in-memory teachers array
 *  allParents    — in-memory parents array
 */

import { useRef, useState } from "react";
import { saveOrShareBlob } from "../utils/nativeSave";

const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

async function apiFetch(path, opts = {}, token) {
  const r = await fetch(`${API}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(opts.headers || {}) },
  });
  const data = await r.json();
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : data?.error || `Request failed (${r.status})`);
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.success !== "boolean") {
    throw new Error("Incomplete bulk response");
  }
  return data;
}

// ── Sub-section styles ────────────────────────────────────────────────────────
const cardStyle = {
  background: "var(--panel, #fff)",
  border: "1px solid var(--border, #e5e7eb)",
  borderRadius: 10,
  padding: "16px 18px",
  marginBottom: 14,
};

const inputStyle = {
  padding: "8px 10px",
  borderRadius: 7,
  border: "1px solid var(--border, #e5e7eb)",
  background: "var(--surface2, #f8fafc)",
  fontFamily: "inherit",
  fontSize: ".85rem",
  color: "var(--text, #1e293b)",
  width: "100%",
};

// ── Checkbox list helper ──────────────────────────────────────────────────────
function CheckList({ items, selected, onToggle, onClear, labelKey = "username", idKey = "id", subKey = "email" }) {
  const [filter, setFilter] = useState("");
  const filtered = items.filter(
    (i) => String(i[labelKey] ?? "").toLowerCase().includes(filter.toLowerCase()) ||
             String(i[subKey] ?? "").toLowerCase().includes(filter.toLowerCase())
  );
  return (
    <div>
      <input
        style={{ ...inputStyle, marginBottom: 8 }}
        placeholder="Filter by name or email…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label="Filter list"
      />
      <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--border, #e5e7eb)", borderRadius: 7 }}>
        {filtered.length === 0 && <div style={{ padding: "10px 12px", color: "var(--muted, #64748b)", fontSize: ".82rem" }}>No matches.</div>}
        {filtered.map((item, index) => (
          <label key={item[idKey] || `unavailable-${index}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", cursor: "pointer", borderBottom: "1px solid var(--border, #f1f5f9)" }}>
            <input
              type="checkbox"
              disabled={typeof item[idKey] !== "string" || !item[idKey].trim()}
              checked={selected.has(item[idKey])}
              onChange={() => onToggle(item[idKey])}
            />
            <span style={{ fontSize: ".82rem", fontWeight: 600 }}>{String(item[labelKey] ?? "Unnamed record")}{!item[idKey] && " (ID unavailable)"}</span>
            <span style={{ fontSize: ".72rem", color: "var(--muted, #94a3b8)", marginLeft: 4 }}>{String(item[subKey] ?? "")}</span>
          </label>
        ))}
      </div>
      <div style={{ fontSize: ".72rem", color: "var(--muted, #94a3b8)", marginTop: 4 }}>
        {selected.size} selected of {items.length}
        {selected.size > 0 && (
          <button onClick={onClear}
            style={{ marginLeft: 8, background: "none", border: "none", cursor: "pointer", color: "#ef4444", fontSize: ".72rem", fontFamily: "inherit" }}>
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function AdminBulkTools({ accessToken, allStudents: studentRecords = [], allTeachers: teacherRecords = [], allParents: parentRecords = [] }) {
  const validRecords = records => Array.isArray(records) ? records.filter(record => record && typeof record === "object" && !Array.isArray(record)) : [];
  const allStudents = validRecords(studentRecords);
  const allTeachers = validRecords(teacherRecords);
  const allParents = validRecords(parentRecords);
  const unavailableRecords = [studentRecords, teacherRecords, parentRecords].some(records =>
    !Array.isArray(records) || records.some(record => !record || typeof record !== "object" || Array.isArray(record))
  );
  const [tab, setTab]           = useState("assign");
  const [loading, setLoading]   = useState(false);
  const [result, setResult]     = useState(null);
  const requestInFlight = useRef(false);

  // Assign teacher
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [selectedStudents, setSelectedStudents]   = useState(new Set());

  // Reset passwords / grant access
  const [selectedUsers, setSelectedUsers] = useState(new Set());

  // CSV import
  const [csvText, setCsvText]           = useState("");
  const [csvPreview, setCsvPreview]     = useState(null);

  const allUsers = [...allStudents, ...allParents];

  function toggleUser(id) {
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleStudent(id) {
    setSelectedStudents((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function validSelection(selected, records, limit) {
    const available = new Set(records.map(record => record.id).filter(id => typeof id === "string" && id.trim()));
    if (!selected.size || selected.size > limit || [...selected].some(id => !id || !available.has(id))) {
      setResult({ success: false, error: `Selection is empty, unavailable, or exceeds the ${limit}-record limit. Review the loaded records and selection.` });
      return false;
    }
    return true;
  }

  async function runBulkAssign() {
    if (!allTeachers.some(teacher => teacher.id && teacher.id === selectedTeacherId)) {
      setResult({ success: false, error: "Select an available teacher." });
      return;
    }
    if (!validSelection(selectedStudents, allStudents, 100)) return;
    await runMutation("/api/admin/bulk/assign-teacher", { teacher_id: selectedTeacherId, student_ids: [...selectedStudents] });
  }

  async function runBulkReset() {
    if (!validSelection(selectedStudents, allStudents, 50)) return;
    if (!window.confirm(`Reset passwords for ${selectedStudents.size} student(s)? New temporary passwords will be shown once only.`)) return;
    await runMutation("/api/admin/bulk/reset-passwords", { student_ids: [...selectedStudents] });
  }

  async function runBulkGrant() {
    if (!validSelection(selectedUsers, allUsers, 200)) return;
    if (!window.confirm(`Grant Platform Access to ${selectedUsers.size} user(s)? Active paid subscriptions will be skipped.`)) return;
    await runMutation("/api/admin/bulk/grant-access", { user_ids: [...selectedUsers], skip_active_paid: true });
  }

  async function runMutation(path, body) {
    if (requestInFlight.current) return null;
    requestInFlight.current = true;
    setLoading(true);
    setResult(null);
    try {
      const data = await apiFetch(path, { method: "POST", body: JSON.stringify(body) }, accessToken);
      setResult(data);
      return data;
    } catch (err) {
      setResult({ success: false, error: `${err.message || "Request failed"}. Outcome may be unknown; verify records before retrying.` });
      return null;
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }

  async function runBulkExport() {
    if (requestInFlight.current || !validSelection(selectedUsers, allUsers, 1000)) return;
    requestInFlight.current = true;
    setLoading(true);
    setResult(null);
    try {
      const r = await fetch(`${API}/api/admin/bulk/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ user_ids: [...selectedUsers] }),
      });
      const contentType = (r.headers?.get("content-type") || "").toLowerCase();
      if (!r.ok || contentType.includes("application/json")) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.error || data.detail || `Export failed (${r.status})`);
      }
      if (!contentType.split(";")[0].trim().match(/^text\/csv$/)) {
        throw new Error("Export did not return a CSV file. Check the service and retry.");
      }
      const blob = await r.blob();
      if (!blob.size) throw new Error("Export returned an empty file. Check the service and retry.");
      await saveOrShareBlob(blob, `bulk_export_${new Date().toISOString().slice(0,10)}.csv`);
      setResult({ success: true, message: `Export requested for ${selectedUsers.size} user(s). The server may return fewer records.` });
    } catch (err) {
      setResult({ success: false, error: err.message || "Export failed." });
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }

  function parseCsv(text) {
    const records = [];
    let row = [], field = "", quoted = false, closed = false;
    const source = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (quoted) {
        if (c === '"' && source[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') { quoted = false; closed = true; }
        else field += c;
      } else if (c === '"' && field === "" && !closed) quoted = true;
      else if (c === "," || c === "\n" || c === "\r") {
        row.push(field); field = ""; closed = false;
        if (c !== ",") {
          if (c === "\r" && source[i + 1] === "\n") i++;
          records.push(row); row = [];
        }
      } else if (closed || c === '"') throw new Error("Invalid CSV quoting.");
      else field += c;
    }
    if (quoted) throw new Error("Unclosed quoted CSV field.");
    if (field !== "" || row.length) { row.push(field); records.push(row); }
    while (records.length && records[records.length - 1].every(v => !v.trim())) records.pop();
    if (records.length < 2) return [];
    const headers = records[0].map(h => h.trim().toLowerCase());
    if (!headers.includes("name") || new Set(headers).size !== headers.length) throw new Error("CSV must contain a name column and unique headers.");
    if (records.length - 1 > 1000) throw new Error("Import is limited to 1,000 rows.");
    if (records.slice(1).some(vals => vals.length !== headers.length)) throw new Error("Each CSV row must match the header column count.");
    return records.slice(1).map((vals) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = (vals[i] ?? "").trim(); });
      return { name: obj.name || "", grade: obj.grade || "Grade 9", email: obj.email || null, temporary_password: obj.temporary_password || null };
    });
  }

  function handleCsvPreview() {
    let rows;
    try { rows = parseCsv(csvText); }
    catch (err) { setCsvPreview(null); setResult({ success: false, error: err.message }); return; }
    if (rows.length === 0) { setCsvPreview(null); setResult({ success: false, error: "Provide a header and at least one data row." }); return; }
    // Client-side preview validation
    const preview = rows.map((r, i) => ({
      row: i + 1, name: r.name, grade: r.grade, email: r.email,
      errors: !r.name ? ["name required"] : !r.grade.startsWith("Grade ") ? ["invalid grade"] : [],
    }));
    setCsvPreview(preview);
    setResult(null);
  }

  async function runCsvImport(confirmed) {
    if (!csvPreview || csvPreview.some(row => row.errors.length)) return;
    let rows;
    try { rows = parseCsv(csvText); }
    catch (err) { setResult({ success: false, error: err.message }); return; }
    const data = await runMutation("/api/admin/bulk/import-students", { rows, confirmed });
    if (confirmed && data?.success) setCsvPreview(null);
  }

  const TABS = [
    { key: "assign", label: "Assign Teacher" },
    { key: "reset",  label: "Reset Passwords" },
    { key: "grant",  label: "Grant Access" },
    { key: "export", label: "Export" },
    { key: "import", label: "Import CSV" },
  ];

  return (
    <div data-testid="admin-bulk-tools">
      <p>Loaded students are selectable for assignment and reset; loaded students and parents are selectable for grant and export. Server limits: assignment 100, reset 50, grant 200, export 1,000 users, import 1,000 rows. Results may include skipped or failed records.</p>
      {unavailableRecords && <p role="alert">Some loaded records are unavailable or malformed and cannot be selected. Refresh the source records before proceeding.</p>}
      {/* Sub-tab nav */}
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 16 }}>
        {TABS.map((t) => (
          <button key={t.key} disabled={loading} onClick={() => { setTab(t.key); setResult(null); }}
            style={{
              padding: "6px 14px", borderRadius: 7, border: "1px solid var(--border, #e5e7eb)",
              background: tab === t.key ? "var(--primary, #6366f1)" : "var(--panel, #fff)",
              color: tab === t.key ? "#fff" : "var(--text, #374151)",
              fontWeight: 600, fontSize: ".82rem", cursor: "pointer", fontFamily: "inherit",
            }}
          >{t.label}</button>
        ))}
      </div>

      {/* Result banner */}
      {result && (
        <div role={result.success ? "status" : "alert"} style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 8,
          background: result.success ? "#f0fdf4" : "#fef2f2",
          border: `1px solid ${result.success ? "#bbf7d0" : "#fecaca"}`,
          color: result.success ? "#166534" : "#dc2626", fontSize: ".82rem" }}>
          {result.success ? (
            <span>Result: {result.message || `Assigned: ${result.assigned ?? "—"}; Skipped: ${result.skipped ?? result.skipped_active_paid ?? "—"}; Failed: ${result.failed ?? result.failed_count ?? "—"}; Reset: ${result.reset_count ?? "—"}; Granted: ${result.granted ?? "—"}; Created: ${result.created ?? "—"}`}. {result.warning} {result.errors?.length > 0 && `Details (up to 20): ${result.errors.map(e => typeof e === "string" ? e : JSON.stringify(e)).join("; ")}`} {result.results?.some(r => r.success === false) && `Failed records: ${result.results.filter(r => r.success === false).map(r => `${r.username || r.name || r.row || r.student_id || "Record"}: ${r.error || "failed"}`).join("; ")}`}</span>
          ) : (
            <span>✗ {result.error || "The server reported failure. Verify records before retrying."} {result.validation_errors?.length > 0 && `Details: ${result.validation_errors.map(e => typeof e === "string" ? e : JSON.stringify(e)).join("; ")}`}</span>
          )}
        </div>
      )}

      {/* ── Assign Teacher ── */}
      {tab === "assign" && (
        <div style={cardStyle}>
          <h4 style={{ margin: "0 0 12px", fontSize: ".92rem" }}>Bulk Assign Students to Teacher</h4>
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ fontSize: ".82rem", fontWeight: 600 }}>Select Teacher</span>
            <select value={selectedTeacherId} onChange={e => setSelectedTeacherId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
              <option value="">— choose teacher —</option>
              {allTeachers.map((t, index) => <option key={t.id || `unavailable-${index}`} value={t.id || ""} disabled={typeof t.id !== "string" || !t.id.trim()}>{String(t.username ?? "Unnamed teacher")} ({String(t.email ?? "email unavailable")})</option>)}
            </select>
          </label>
          <div style={{ marginBottom: 10 }}>
            <span style={{ fontSize: ".82rem", fontWeight: 600 }}>Select Students</span>
            <div style={{ marginTop: 4 }}>
              <CheckList items={allStudents} selected={selectedStudents} onToggle={toggleStudent} onClear={() => setSelectedStudents(new Set())} />
            </div>
          </div>
          <button onClick={runBulkAssign} disabled={loading || !selectedTeacherId || selectedStudents.size === 0}
            className="primary-btn" style={{ marginTop: 4 }}>
            {loading ? "Assigning…" : `Assign ${selectedStudents.size} Student(s)`}
          </button>
        </div>
      )}

      {/* ── Reset Passwords ── */}
      {tab === "reset" && (
        <div style={cardStyle}>
          <h4 style={{ margin: "0 0 12px", fontSize: ".92rem" }}>Bulk Reset Passwords</h4>
          <p style={{ color: "var(--muted, #64748b)", fontSize: ".82rem", marginBottom: 10 }}>
            New temporary passwords will be generated server-side and shown <strong>once only</strong>.
          </p>
          <CheckList items={allStudents} selected={selectedStudents} onToggle={toggleStudent} onClear={() => setSelectedStudents(new Set())} />
          <button onClick={runBulkReset} disabled={loading || selectedStudents.size === 0}
            className="danger-btn" style={{ marginTop: 12 }}>
            {loading ? "Resetting…" : `Reset ${selectedStudents.size} Password(s)`}
          </button>
          {/* Show generated passwords */}
          {result?.results?.filter(r => r.success && r.temp_password).map((r, i) => (
            <div key={i} style={{ marginTop: 6, padding: "6px 10px", background: "var(--surface2, #f8fafc)", borderRadius: 7, fontSize: ".78rem" }}>
              <strong>{r.username}</strong> / {r.email} → <code style={{ color: "#f59e0b" }}>{r.temp_password}</code>
            </div>
          ))}
        </div>
      )}

      {/* ── Grant Access ── */}
      {tab === "grant" && (
        <div style={cardStyle}>
          <h4 style={{ margin: "0 0 12px", fontSize: ".92rem" }}>Bulk Grant Access</h4>
          <p style={{ color: "var(--muted, #64748b)", fontSize: ".82rem", marginBottom: 10 }}>
            Sets <strong>Platform Access</strong> on selected users. Active paid subscriptions are skipped. Use this to manually enable access for users who need it.
          </p>
          <CheckList items={allUsers} selected={selectedUsers} onToggle={toggleUser} onClear={() => setSelectedUsers(new Set())} />
          <button onClick={runBulkGrant} disabled={loading || selectedUsers.size === 0}
            className="primary-btn" style={{ marginTop: 12 }}>
            {loading ? "Granting…" : `Grant Platform Access to ${selectedUsers.size} User(s)`}
          </button>
        </div>
      )}

      {/* ── Export ── */}
      {tab === "export" && (
        <div style={cardStyle}>
          <h4 style={{ margin: "0 0 12px", fontSize: ".92rem" }}>Bulk Export Users</h4>
          <p style={{ color: "var(--muted, #64748b)", fontSize: ".82rem", marginBottom: 10 }}>
            Exports selected users as CSV. No secrets, passwords, or tokens included.
          </p>
          <CheckList items={allUsers} selected={selectedUsers} onToggle={toggleUser} onClear={() => setSelectedUsers(new Set())} />
          <button onClick={runBulkExport} disabled={loading || selectedUsers.size === 0}
            className="primary-btn" style={{ marginTop: 12 }}>
            {loading ? "Exporting…" : `Export ${selectedUsers.size} User(s) as CSV`}
          </button>
        </div>
      )}

      {/* ── Import CSV ── */}
      {tab === "import" && (
        <div style={cardStyle}>
          <h4 style={{ margin: "0 0 12px", fontSize: ".92rem" }}>Import Students from CSV</h4>
          <p style={{ color: "var(--muted, #64748b)", fontSize: ".82rem", marginBottom: 6 }}>
            CSV columns: <code>name</code> (required), <code>grade</code>, <code>email</code>, <code>temporary_password</code>
          </p>
          <p style={{ fontSize: ".75rem", color: "var(--muted, #94a3b8)", marginBottom: 10 }}>
            Example: <code>name,grade,email</code><br/>
            <code>Arjun Sharma,Grade 8,arjun@example.com</code>
          </p>
          <textarea
            value={csvText}
            disabled={loading}
            onChange={e => { setCsvText(e.target.value); setCsvPreview(null); setResult(null); }}
            aria-label="Student import CSV"
            placeholder="Paste CSV content here…"
            style={{ ...inputStyle, height: 140, resize: "vertical", marginBottom: 8 }}
            data-testid="csv-import-textarea"
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={handleCsvPreview} disabled={loading || !csvText.trim()}
              className="secondary-btn">
              👁 Preview & Validate
            </button>
            {csvPreview && csvPreview.every(r => r.errors.length === 0) && (
              <button onClick={() => runCsvImport(true)} disabled={loading}
                className="primary-btn">
                {loading ? "Importing…" : `✅ Import ${csvPreview.length} Student(s)`}
              </button>
            )}
          </div>

          {/* Preview table */}
          {csvPreview && (
            <div style={{ marginTop: 12, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".78rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border, #e5e7eb)", color: "var(--muted, #64748b)" }}>
                    <th style={{ padding: "4px 8px", textAlign: "left" }}>Row</th>
                    <th style={{ padding: "4px 8px", textAlign: "left" }}>Name</th>
                    <th style={{ padding: "4px 8px", textAlign: "left" }}>Grade</th>
                    <th style={{ padding: "4px 8px", textAlign: "left" }}>Email</th>
                    <th style={{ padding: "4px 8px", textAlign: "left" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {csvPreview.map((r) => (
                    <tr key={r.row} style={{ borderBottom: "1px solid var(--border, #f1f5f9)", background: r.errors.length ? "#fef2f2" : "transparent" }}>
                      <td style={{ padding: "4px 8px" }}>{r.row}</td>
                      <td style={{ padding: "4px 8px", fontWeight: 600 }}>{r.name}</td>
                      <td style={{ padding: "4px 8px" }}>{r.grade}</td>
                      <td style={{ padding: "4px 8px", color: "var(--muted, #94a3b8)" }}>{r.email || "—"}</td>
                      <td style={{ padding: "4px 8px" }}>
                        {r.errors.length > 0 ? (
                          <span style={{ color: "#dc2626", fontWeight: 600 }}>✗ {r.errors.join(", ")}</span>
                        ) : (
                          <span style={{ color: "#166534" }}>✓ OK</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Import results */}
          {result?.results && (
            <div style={{ marginTop: 12 }}>
              {result.results.filter(r => r.success && r.temp_password).map((r, i) => (
                <div key={i} style={{ padding: "5px 10px", background: "var(--surface2, #f8fafc)", borderRadius: 6, fontSize: ".75rem", marginBottom: 4 }}>
                  Row {r.row}: <strong>{r.name}</strong> / {r.email} → <code style={{ color: "#f59e0b" }}>{r.temp_password}</code>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
