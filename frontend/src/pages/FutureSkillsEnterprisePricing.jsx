import { useState } from "react";
import { newEnterprise, parseEnterprise, serializeEnterprise, paise, money } from "./futureSkillsEnterpriseData";
import "./FutureSkillsEnterpriseTimeline.css";

function calculations(value) {
  const costs = value.rows.map((row) => paise(row.amount));
  const complete = costs.length > 0 && costs.every((cost) => cost !== null);
  const total = complete ? costs.reduce((sum, cost) => sum + cost, 0) : null;
  const price = paise(value.price);
  const quantity = /^\d{1,6}$/.test(value.quantity.trim()) ? Number(value.quantity.trim()) : null;
  const revenue = price !== null && quantity !== null ? price * quantity : null;
  return { costs, total, revenue, profit: total !== null && revenue !== null ? revenue - total : null };
}

export function EnterprisePricingReview({ value }) {
  const { costs, total, revenue, profit } = calculations(value);
  const max = Math.max(1, ...costs.filter((cost) => cost !== null));
  return <section className="ev-timeline-review" aria-label="Bookmark pricing model">
    <h5>Fictional batch costs</h5>
    {value.rows.length ? <ul className="ev-timeline">{value.rows.map((row, i) =>
      <li key={row.id}><strong>{row.name || "Unnamed cost"}</strong><p>{row.detail || "No details added"}</p>
        <p>{costs[i] === null ? "Amount incomplete" : money(costs[i])}</p>
        {costs[i] !== null && <div aria-hidden="true" style={{ height: "0.6rem", width: `${Math.max(2, costs[i] / max * 100)}%`, background: "#166149", borderRadius: "1rem" }} />}
      </li>)}</ul> : <p>No cost items yet.</p>}
    <p><strong>Batch cost:</strong> {total === null ? "Enter valid amounts for all cost items." : money(total)}</p>
    <p><strong>Proposed price per bookmark:</strong> {paise(value.price) === null ? "Not yet valid" : money(paise(value.price))}</p>
    <p><strong>Assumed bookmarks sold:</strong> {value.quantity || "Not yet added"}</p>
    <p><strong>Projected revenue:</strong> {revenue === null ? "Enter a price and whole number sold." : money(revenue)}</p>
    <p><strong>Projected profit or loss:</strong> {profit === null ? "Complete costs and revenue." : profit < 0 ? `Loss ${money(-profit)}` : money(profit)}</p>
    <p>Revenue = price × assumed number sold. Profit or loss = revenue − total batch costs. These are projections, not guaranteed outcomes.</p>
    <p><strong>Price and value explanation:</strong> {value.notes || "Not yet added"}</p>
  </section>;
}

export default function FutureSkillsEnterprisePricing({ artifact, onChange, disabled }) {
  const value = parseEnterprise(artifact, "E02");
  const [selected, setSelected] = useState(null);
  const [undo, setUndo] = useState(null);
  if (artifact && !value) return <div><p>This earlier written draft is preserved in its original format.</p>
    <label htmlFor="ev-price-legacy">Your written work</label>
    <textarea id="ev-price-legacy" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
  </div>;
  const data = value || newEnterprise("E02");
  const row = data.rows.find((item) => item.id === selected);
  function commit(next, structural = false) {
    setUndo(structural ? artifact : null);
    onChange(serializeEnterprise(next));
  }
  function changeRow(key, text) {
    commit({ ...data, rows: data.rows.map((item) => item.id === selected ? { ...item, [key]: text } : item) });
  }
  return <section className="ev-workspace" aria-label="Bookmark price studio">
    <h4>Build a fictional bookmark price</h4>
    <p>Enter your own fictional costs for the whole batch. Select a cost to edit it. Set a price and an assumed number sold to compare revenue with batch costs.</p>
    <fieldset disabled={disabled}>
      <div className="ev-actions">{data.rows.map((item) =>
        <button type="button" className="ev-select" style={{ width: "auto" }} key={item.id} aria-pressed={item.id === selected} onClick={() => setSelected(item.id)}>
          {item.name || "Unnamed cost"} · {paise(item.amount) === null ? "amount needed" : money(paise(item.amount))}
        </button>)}</div>
      <div className="ev-actions">
        <button type="button" disabled={data.rows.length >= 20} onClick={() => {
          const item = { id: crypto.randomUUID(), name: "", detail: "", amount: "" };
          commit({ ...data, rows: [...data.rows, item] }, true);
          setSelected(item.id);
        }}>Add batch cost</button>
        <button type="button" disabled={undo === null} onClick={() => { onChange(undo); setUndo(null); setSelected(null); }}>Undo last structural change</button>
      </div>
      {row && <div className="ev-editor">
        <h5>Edit selected cost</h5>
        <label>Cost item <input maxLength={200} value={row.name} onChange={(event) => changeRow("name", event.target.value)} /></label>
        <label>What does this cover? <textarea rows={4} maxLength={200} value={row.detail} onChange={(event) => changeRow("detail", event.target.value)} /></label>
        <label>Batch cost in rupees <input inputMode="decimal" maxLength={9} value={row.amount} onChange={(event) => changeRow("amount", event.target.value)} /></label>
        <button type="button" onClick={() => { commit({ ...data, rows: data.rows.filter((item) => item.id !== selected) }, true); setSelected(null); }}>Remove selected cost</button>
      </div>}
      <label>Proposed price per bookmark in rupees <input inputMode="decimal" maxLength={9} value={data.price} onChange={(event) => commit({ ...data, price: event.target.value })} /></label>
      <label>Assumed number of bookmarks sold <input inputMode="numeric" maxLength={6} value={data.quantity} onChange={(event) => commit({ ...data, quantity: event.target.value })} /></label>
      <label>Explain your price and value <textarea maxLength={2000} value={data.notes} onChange={(event) => commit({ ...data, notes: event.target.value })} /></label>
    </fieldset>
    <EnterprisePricingReview value={data} />
  </section>;
}
