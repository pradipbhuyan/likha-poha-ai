import { useState } from "react";
import "./FutureSkillsLearningGame.css";

const PREFIX = "LEARNING GAME DESIGN v1\n";
const formats = ["Board game", "Card game", "Quiz game", "Other original game"];
const ruleFields = [
  ["begin", "How to begin"],
  ["turn", "What players do on a turn"],
  ["progress", "How players make progress"],
  ["end", "How the game ends or a winner is determined, if applicable"],
];
const testFields = [
  ["tested", "What was tested"],
  ["understood", "Did players understand the rules?"],
  ["worked", "What worked"],
  ["difficulty", "What caused difficulty"],
  ["improve", "What should be improved"],
];
const stages = ["Discover", "Design your game", "Play-test", "Improve & review"];
const blankItem = () => ({ label: "", category: "General", use: "" });
const emptyGame = () => ({
  title: "", concept: "", players: "", goal: "", format: "", layout: "Grid",
  spaces: Array.from({ length: 12 }, () => ({ label: "", role: "Space" })),
  pieces: [], cards: [], elements: [],
  rules: Object.fromEntries(ruleFields.map(([key]) => [key, ""])),
  test: Object.fromEntries(testFields.map(([key]) => [key, ""])),
  improvement: "",
});

export function parseLearningGame(artifact) {
  if (typeof artifact !== "string" || !artifact.startsWith(PREFIX)) return null;
  try {
    const value = JSON.parse(artifact.slice(PREFIX.length));
    const strings = (object, keys) => object && keys.every((key) => typeof object[key] === "string");
    const items = (list) => Array.isArray(list) && list.length <= 24 && list.every((item) => strings(item, ["label", "category", "use"]));
    if (!strings(value, ["title", "concept", "players", "goal", "format", "layout", "improvement"]) ||
        !["", ...formats].includes(value.format) || !["Grid", "Path"].includes(value.layout) ||
        !Array.isArray(value.spaces) || value.spaces.length !== 12 ||
        !value.spaces.every((space) => strings(space, ["label", "role"])) ||
        !items(value.pieces) || !items(value.cards) || !items(value.elements) ||
        !strings(value.rules, ruleFields.map(([key]) => key)) ||
        !strings(value.test, testFields.map(([key]) => key))) return null;
    return value;
  } catch {
    return null;
  }
}

function GamePreview({ game, selected, onSelect }) {
  const board = game.format === "Board game";
  const cards = game.format === "Card game" || game.format === "Quiz game";
  const items = board ? game.pieces : cards ? game.cards : game.elements;
  return <section className="fs-game-preview" aria-label="Game design preview">
    <div className="fs-game-preview-heading"><div><span>YOUR GAME TABLE</span><h5>{game.title || "Your game title"}</h5><p>{game.goal || "Your learning goal will appear here."}</p></div><span className="fs-game-format-badge">{game.format || "Choose a format"}</span></div>
    {board ? <>
      <div className={`fs-game-board ${game.layout === "Path" ? "is-path" : ""}`} aria-label={`${game.layout} board`}>
        {game.spaces.map((space, index) => <button type="button" key={index} disabled={!onSelect}
          aria-label={`Space ${index + 1}: ${space.label || "unlabelled"}, ${space.role}`}
          aria-pressed={onSelect ? selected?.kind === "space" && selected.index === index : undefined}
          onClick={() => onSelect?.({ kind: "space", index })}>
          <small className="fs-game-space-meta"><span>{index + 1}</span><span>{space.role}</span></small>
          <strong className="fs-game-space-label">{space.label || "Add label"}</strong>
        </button>)}
      </div>
      <details className="fs-game-space-disclosure">
        <summary>View full board space labels</summary>
        <ol>{game.spaces.map((space, index) => <li key={index}>
          <strong>{space.role}:</strong> {space.label || "Not yet labelled"}
        </li>)}</ol>
      </details>
    </> : <div className="fs-game-cards">
      {items.map((item, index) => <button type="button" key={index} disabled={!onSelect}
        aria-label={`${cards ? "Card" : "Element"} ${index + 1}: ${item.label || "unnamed"}`}
        aria-pressed={onSelect ? selected?.kind === "item" && selected.index === index : undefined}
        onClick={() => onSelect?.({ kind: "item", index })}>
        <small>{item.category}</small><strong>{item.label || (cards ? "New card or prompt" : "New game element")}</strong>
        {item.use && <span>{item.use}</span>}
      </button>)}
      {!items.length && <p>{cards ? "Add a card or prompt to see it here." : "Add an original game element to see it here."}</p>}
    </div>}
    {board && <div className="fs-game-pieces"><strong>Playing pieces</strong>
      {game.pieces.map((piece, index) => <button type="button" key={index} disabled={!onSelect}
        aria-label={`Piece ${index + 1}: ${piece.label || "unnamed"}`}
        aria-pressed={onSelect ? selected?.kind === "item" && selected.index === index : undefined}
        onClick={() => onSelect?.({ kind: "item", index })}><span aria-hidden="true">●</span> {piece.label || "New piece"} · {piece.category}{piece.use && ` — ${piece.use}`}</button>)}
      {!game.pieces.length && <span>No pieces added yet.</span>}
    </div>}
  </section>;
}

export function LearningGameReview({ value, onEdit }) {
  return <div className="fs-game-review">
    <div className="fs-game-review-head"><div><p className="fs-game-kicker">YOUR GAME DESIGN</p><h4>{value.title || "Untitled game"}</h4><p><strong>Learning goal:</strong> {value.goal || "Not yet added"}</p><p><strong>Concept:</strong> {value.concept || "Not yet added"} · <strong>Players:</strong> {value.players || "Not yet added"}</p></div>
      {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(0)}>Edit discovery</button>}</div>
    <GamePreview game={value} />
    {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(1)}>Edit game design</button>}
    <div className="fs-game-review-columns"><section><h5>Game rules</h5>{ruleFields.map(([key, label]) => <p key={key}><strong>{label}:</strong> {value.rules[key] || "Not yet added"}</p>)}</section>
      <section><h5>Play-test observations</h5>{testFields.map(([key, label]) => <p key={key}><strong>{label}:</strong> {value.test[key] || "Not yet recorded"}</p>)}
        {onEdit && <button type="button" className="fs-secondary" onClick={() => onEdit(2)}>Edit play-test</button>}</section></div>
    <p><strong>Proposed improvement:</strong> {value.improvement || "Not yet added"}</p>
  </div>;
}

export default function FutureSkillsLearningGame({ artifact, onChange, disabled, challenge }) {
  const [stage, setStage] = useState(0);
  const [selected, setSelected] = useState({ kind: "space", index: 0 });
  const [panel, setPanel] = useState("elements");
  const [error, setError] = useState("");
  const parsed = parseLearningGame(artifact);
  const game = parsed || emptyGame();
  const legacy = !!artifact && !parsed;
  function update(next) {
    const text = PREFIX + JSON.stringify(next);
    if (Array.from(text).length > 20000) {
      setError("Your draft has reached the 20,000 character limit. Shorten your work before adding more.");
      return;
    }
    setError("");
    onChange(text);
  }
  function field(key, value) { update({ ...game, [key]: value }); }
  const board = game.format === "Board game";
  const cards = game.format === "Card game" || game.format === "Quiz game";
  const itemKey = board ? "pieces" : cards ? "cards" : "elements";
  const items = game[itemKey];
  const current = selected.kind === "item" ? items[selected.index] : null;
  function updateItem(key, value) {
    update({ ...game, [itemKey]: items.map((item, index) => index === selected.index ? { ...item, [key]: value } : item) });
  }
  function addItem() {
    if (items.length >= 24) return;
    update({ ...game, [itemKey]: [...items, blankItem()] });
    setSelected({ kind: "item", index: items.length });
  }
  if (legacy) return <div><p>Your earlier written work is preserved and can still be edited and submitted.</p>
    <label htmlFor="fs-artifact">Your written work</label>
    <textarea id="fs-artifact" rows="8" maxLength={20000} value={artifact} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></div>;
  return <div className="fs-game-workshop">
    <nav aria-label="Game project stages"><ol>{stages.map((name, index) => <li key={name}><button type="button" aria-current={stage === index ? "step" : undefined} onClick={() => setStage(index)}><span>{index + 1}</span>{name}</button></li>)}</ol></nav>
    <p className="fs-game-kicker">STAGE {stage + 1} OF 4 · GAME DESIGN WORKSHOP</p>
    {error && <p role="alert">{error}</p>}
    {stage === 0 && <section className="fs-game-discover"><div><h4>Discover your game idea</h4><p>Choose a school concept and imagine who will learn through play. Your ideas are your own.</p>
      <label>Game title<input value={game.title} maxLength={150} disabled={disabled} onChange={(event) => field("title", event.target.value)} /></label>
      <label>School concept<input value={game.concept} maxLength={400} disabled={disabled} onChange={(event) => field("concept", event.target.value)} /></label>
      <label>Players or age group<input value={game.players} maxLength={300} disabled={disabled} onChange={(event) => field("players", event.target.value)} /></label>
      <label>Learning goal<textarea rows="2" maxLength={600} value={game.goal} disabled={disabled} onChange={(event) => field("goal", event.target.value)} /></label></div>
      <fieldset disabled={disabled}><legend>Choose a game format</legend><p>Choose one, or invent your own.</p><div className="fs-game-format-options">{formats.map((format, index) => <button type="button" key={format} aria-pressed={game.format === format} onClick={() => { field("format", format); setSelected({ kind: format === "Board game" ? "space" : "item", index: 0 }); }}><span aria-hidden="true">{["▦", "▤", "?", "✦"][index]}</span><strong>{format}</strong></button>)}</div></fieldset>
    </section>}
    {stage === 1 && <section><h4>Design your game</h4><p>Select a space or element in the preview to edit it. Your changes appear immediately.</p>
      <div className="fs-game-designer"><GamePreview game={game} selected={selected} onSelect={setSelected} />
        <div className="fs-game-editor">
          <label>Game title<input value={game.title} maxLength={150} disabled={disabled} onChange={(event) => field("title", event.target.value)} /></label>
          <label>Game format<select value={game.format} disabled={disabled} onChange={(event) => { field("format", event.target.value); setSelected({ kind: event.target.value === "Board game" ? "space" : "item", index: 0 }); }}><option value="">Choose a format</option>{formats.map((format) => <option key={format}>{format}</option>)}</select></label>
          <div className="fs-game-tabs" role="group" aria-label="Designer panel"><button type="button" aria-pressed={panel === "elements"} onClick={() => setPanel("elements")}>Game elements</button><button type="button" aria-pressed={panel === "rules"} onClick={() => setPanel("rules")}>Rules</button></div>
          {panel === "rules" ? <div><h5>Write your rules</h5><p>Use any of these prompts that suit your game.</p>{ruleFields.map(([key, label]) => <label key={key}>{label}<textarea rows="2" maxLength={1000} value={game.rules[key]} disabled={disabled} onChange={(event) => update({ ...game, rules: { ...game.rules, [key]: event.target.value } })} /></label>)}</div> : <>
            {board && <label>Board layout<select value={game.layout} disabled={disabled} onChange={(event) => field("layout", event.target.value)}><option>Grid</option><option>Path</option></select></label>}
            {board && selected.kind === "space" && <fieldset disabled={disabled}><legend>Space {selected.index + 1}</legend>
              <label>Space label<input maxLength={100} value={game.spaces[selected.index].label} onChange={(event) => update({ ...game, spaces: game.spaces.map((space, index) => index === selected.index ? { ...space, label: event.target.value } : space) })} /></label>
              <label>Space role<select value={game.spaces[selected.index].role} onChange={(event) => update({ ...game, spaces: game.spaces.map((space, index) => index === selected.index ? { ...space, role: event.target.value } : space) })}>{["Space", "Start", "Finish", "Challenge", "Choice", "Rest"].map((role) => <option key={role}>{role}</option>)}</select></label>
            </fieldset>}
            {current && selected.kind === "item" && <fieldset disabled={disabled}><legend>{board ? "Playing piece" : cards ? "Card or prompt" : "Game element"} {selected.index + 1}</legend>
              <label>Element label<input maxLength={200} value={current.label} onChange={(event) => updateItem("label", event.target.value)} /></label>
              <label>Visual category<select value={current.category} onChange={(event) => updateItem("category", event.target.value)}>{["General", "Question", "Action", "Resource", "Character", "Challenge"].map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>How players use it<textarea rows="2" maxLength={500} value={current.use} onChange={(event) => updateItem("use", event.target.value)} /></label>
              <button type="button" className="fs-secondary" onClick={() => { field(itemKey, items.filter((_, index) => index !== selected.index)); setSelected({ kind: board ? "space" : "item", index: 0 }); }}>Remove selected element</button>
            </fieldset>}
            <button type="button" disabled={disabled || items.length >= 24} onClick={addItem}>Add {board ? "playing piece" : cards ? "card or prompt" : "game element"}</button>
          </>}
        </div>
      </div>
    </section>}
    {stage === 2 && <section><h4>Play-test log</h4><p>Try your idea when you can, then record only what you observed. No test is simulated here.</p><div className="fs-game-test">
      <div>{testFields.map(([key, label]) => <label key={key}>{label}<textarea rows="2" maxLength={1000} value={game.test[key]} disabled={disabled} onChange={(event) => update({ ...game, test: { ...game.test, [key]: event.target.value } })} /></label>)}</div>
      <aside aria-label="Test-round summary"><p className="fs-game-kicker">TEST ROUND</p><h5>Your observations</h5>{testFields.map(([key, label]) => <div key={key}><strong>{label}</strong><p>{game.test[key] || "Not yet recorded"}</p></div>)}</aside>
    </div></section>}
    {stage === 3 && <section><h4>Improve & review</h4><p>Use your observations to plan an improvement. These prompts are guidance, not additional submission requirements.</p>
      <label>Proposed improvement<textarea rows="3" maxLength={1500} value={game.improvement} disabled={disabled} onChange={(event) => field("improvement", event.target.value)} /></label>
      <LearningGameReview value={game} onEdit={setStage} />
      <h5>Success criteria</h5><ul>{challenge.success_criteria.map((criterion) => <li key={criterion}>{criterion}</li>)}</ul>
    </section>}
    <div className="fs-actions fs-game-navigation"><button type="button" className="fs-secondary" disabled={stage === 0} onClick={() => setStage(stage - 1)}>Previous stage</button><button type="button" disabled={stage === 3} onClick={() => setStage(stage + 1)}>Next stage</button></div>
  </div>;
}
