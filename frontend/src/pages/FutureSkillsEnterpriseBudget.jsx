import { useState } from "react";
import { newEnterprise, parseEnterprise, serializeEnterprise, paise, money } from "./futureSkillsEnterpriseData";
import "./FutureSkillsEnterpriseTimeline.css";

const BUDGET = 50000;

export function EnterpriseBudgetReview({ value }) {
  const amounts = value.rows.map((row) => paise(row.amount));
  const total = amounts.length > 0 && amounts.every((amount) => amount !== null)
    ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
  return <section className="ev-timeline-review" aria-label="Mini business budget plan">
    <h5>Your fictional stall plan</h5>
    <p><strong>Users and value:</strong> {value.context || "Not yet added"}</p>
    <p><strong>Plan:</strong> {value.purpose || "Not yet added"}</p>
    <h5>Budget allocations</h5>
    {value.rows.length ? <ul className="ev-timeline">{value.rows.map((row, index) => <li key={row.id}>
      <strong>{row.name || "Unnamed expense"}</strong>
      <p>{row.detail || "No explanation added"}</p>
      <p>{amounts[index] === null ? "Amount incomplete" : money(amounts[index])}</p>
    </li>)}</ul> : <p>No expenses added.</p>}
    <p><strong>Total expenses:</strong> {total === null ? "Enter valid amounts for all expenses." : money(total)}</p>
    <p><strong>Budget:</strong> Rs 500.00</p>
    {total !== null && <>
      <meter min="0" max="50000" value={Math.min(total, BUDGET)} aria-label="Budget used" />
      <p><strong>{total > BUDGET ? "Over budget" : "Remaining"}:</strong> {money(Math.abs(BUDGET - total))}</p>
    </>}
    <p><strong>Promotion idea:</strong> {value.promotion || "Not yet added"}</p>
    <p><strong>Risks and practical choices:</strong> {value.risk || "Not yet added"}</p>
    <p><strong>Reflection:</strong> {value.notes || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsEnterpriseBudget({ artifact, onChange, disabled }) {
  const value = parseEnterprise(artifact, "E03");
  const [selected, setSelected] = useState(null);
  const [undo, setUndo] = useState(null);
  if (artifact && !value) return <div><p>This earlier written draft is preserved in its original format.</p>
    <label htmlFor="ev-budget-legacy">Your written work</label>
    <textarea id="ev-budget-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const data = value || newEnterprise("E03");
  const row = data.rows.find((item) => item.id === selected);
  function commit(next, structural = false) {
    setUndo(structural ? artifact : null);
    onChange(serializeEnterprise(next));
  }
  function edit(key, text) {
    commit({ ...data, rows: data.rows.map((item) => item.id === selected ? { ...item, [key]: text } : item) });
  }
  return <section className="ev-workspace" aria-label="Mini business budget workspace">
    <h4>Allocate your Rs 500 budget</h4>
    <p>Design a fictional stall. Add your own estimated expenses and select an allocation to revise it. The budget is Rs 500; amounts are your estimates, not authoritative prices.</p>
    <fieldset disabled={disabled}>
      <label>Who will use your stall and what value will it offer?
        <textarea maxLength={2000} value={data.context} onChange={(event) => commit({ ...data, context: event.target.value })} />
      </label>
      <label>Simple stall plan
        <textarea maxLength={2000} value={data.purpose} onChange={(event) => commit({ ...data, purpose: event.target.value })} />
      </label>
      <div className="ev-actions" aria-label="Select budget allocation">{data.rows.map((item) =>
        <button type="button" className="ev-select" style={{ width: "auto" }} key={item.id} aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>
          {item.name || "Unnamed expense"} · {paise(item.amount) === null ? "amount needed" : money(paise(item.amount))}
        </button>)}</div>
      <div className="ev-actions">
        <button type="button" disabled={data.rows.length >= 20} onClick={() => {
          const item = { id: crypto.randomUUID(), name: "", detail: "", amount: "" };
          commit({ ...data, rows: [...data.rows, item] }, true);
          setSelected(item.id);
        }}>Add expense</button>
        <button type="button" disabled={undo === null} onClick={() => { onChange(undo); setUndo(null); setSelected(null); }}>Undo last structural change</button>
      </div>
      {row && <div className="ev-editor">
        <h5>Edit selected expense</h5>
        <label>Expense <input maxLength={200} value={row.name} onChange={(event) => edit("name", event.target.value)} /></label>
        <label>Why is it needed? <input maxLength={200} value={row.detail} onChange={(event) => edit("detail", event.target.value)} /></label>
        <label>Estimated cost in rupees <input inputMode="decimal" maxLength={9} value={row.amount} onChange={(event) => edit("amount", event.target.value)} /></label>
        <button type="button" onClick={() => { commit({ ...data, rows: data.rows.filter((item) => item.id !== selected) }, true); setSelected(null); }}>Remove selected expense</button>
      </div>}
      <label>Promotion idea <textarea maxLength={2000} value={data.promotion} onChange={(event) => commit({ ...data, promotion: event.target.value })} /></label>
      <label>Risks and practical choices <textarea maxLength={2000} value={data.risk} onChange={(event) => commit({ ...data, risk: event.target.value })} /></label>
      <label>What would you revise? <textarea maxLength={2000} value={data.notes} onChange={(event) => commit({ ...data, notes: event.target.value })} /></label>
    </fieldset>
    <EnterpriseBudgetReview value={data} />
  </section>;
}
