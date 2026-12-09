import { useState } from "react";
import { interestBand } from "./FutureSkillsAdventure";

export default function FutureSkillsInterestWeb({ categories, scores }) {
  const [selectedKey, setSelectedKey] = useState(null);
  if (categories.length !== 5 || categories.some((category) => !interestBand(scores?.[category.key]))) {
    return <section aria-labelledby="fs-interest-web-title"><h4 id="fs-interest-web-title">Your Interest Web</h4><p>Interest web unavailable right now.</p></section>;
  }
  const point = (index, value) => {
    const angle = -Math.PI / 2 + index * 2 * Math.PI / 5;
    return [150 + Math.cos(angle) * value, 150 + Math.sin(angle) * value];
  };
  const polygon = (values) => values.map((value, index) => point(index, value).join(",")).join(" ");
  return <section className="fs-interest-web" aria-labelledby="fs-interest-web-title">
    <h4 id="fs-interest-web-title">Your Interest Web</h4>
    <p>Your answers show what interests you today. They are not a measure of ability.</p>
    <svg viewBox="0 0 300 300" role="img" aria-label="Five-axis interest web. Exact scores are available in the table below.">
      {[25, 50, 75, 100].map((ring) => <polygon key={ring} points={polygon(categories.map(() => ring))} fill="none" stroke="currentColor" opacity=".25" />)}
      {categories.map((category, index) => {
        const [x, y] = point(index, 100);
        const [labelX, labelY] = point(index, 118);
        return <g key={category.key}>
          <line x1="150" y1="150" x2={x} y2={y} stroke="currentColor" opacity=".25" />
          <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="central" fill="currentColor" fontSize="13" fontWeight="700">{index + 1}</text>
        </g>;
      })}
      <polygon points={polygon(categories.map((category) => scores[category.key]))} fill="#2563eb" fillOpacity=".28" stroke="#2563eb" strokeWidth="3" />
      {categories.map((category, index) => {
        const [x, y] = point(index, scores[category.key]);
        return <circle key={category.key} cx={x} cy={y} r={selectedKey === category.key ? "7" : "4"} fill="#2563eb" stroke={selectedKey === category.key ? "currentColor" : "none"} strokeWidth="2" />;
      })}
    </svg>
    <p>Choose an interest to highlight it on the web.</p>
    <ol>{categories.map((category) => <li key={category.key}>
      <button type="button" className="fs-interest-axis" aria-pressed={selectedKey === category.key} onClick={() => setSelectedKey(category.key)}>
        {category.label}
      </button>
    </li>)}</ol>
    {selectedKey && categories.some((category) => category.key === selectedKey) && <p role="status">
      {categories.find((category) => category.key === selectedKey).label}: {scores[selectedKey]} / 100 on the self-reported interest scale.
    </p>}
  </section>;
}
