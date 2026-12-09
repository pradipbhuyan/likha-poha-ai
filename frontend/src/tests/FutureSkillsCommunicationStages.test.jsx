import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FutureSkillsListeningBoard from "../pages/FutureSkillsListeningBoard";
import FutureSkillsCommunicationStages from "../pages/FutureSkillsCommunicationStages";
import { parseCommunication } from "../pages/futureSkillsCommunicationData";

function Harness({ quest, initial = "" }) {
  const [artifact, setArtifact] = useState(initial);
  return <>{quest === "M02"
    ? <FutureSkillsListeningBoard artifact={artifact} onChange={setArtifact} />
    : <FutureSkillsCommunicationStages quest={quest} artifact={artifact} onChange={setArtifact} />}
    <output data-testid="artifact">{artifact}</output>
  </>;
}

describe("Communication Bridge", () => {
  it("keeps five questions and recommendation independent", () => {
    render(<Harness quest="M02" />);
    const cards = within(screen.getByLabelText("Interview cards"));
    for (let i = 1; i <= 5; i++) {
      fireEvent.click(cards.getByRole("button", { name: new RegExp(`Discovery question ${i}`) }));
      fireEvent.change(screen.getByLabelText("Your words"), { target: { value: `Question ${i}?` } });
    }
    fireEvent.click(cards.getByRole("button", { name: /Justified recommendation/ }));
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "Choose a notebook because it meets the stated need." } });
    fireEvent.change(screen.getByLabelText("Fictional needs and stated budget"), { target: { value: "Fictional learner needs writing paper and has Rs 50." } });
    const data = parseCommunication(screen.getByTestId("artifact").textContent, "M02");
    expect(data.cards.slice(0, 5).map((card) => card.text)).toEqual(["Question 1?", "Question 2?", "Question 3?", "Question 4?", "Question 5?"]);
    expect(data.cards[5].text).toContain("notebook");
    fireEvent.click(screen.getByText("Preview all five questions and recommendation"));
    expect(within(screen.getByLabelText("Interview and recommendation preview")).getByText("Question 5?")).toBeTruthy();
  });

  it("reorders pitch cards without losing edits and keeps a manual timer", () => {
    render(<Harness quest="M03" />);
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "Our school needs a reading corner." } });
    fireEvent.click(screen.getByRole("button", { name: "Move card later" }));
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "Students need a quiet reading corner." } });
    fireEvent.click(screen.getByRole("button", { name: "Undo order change" }));
    const artifact = screen.getByTestId("artifact").textContent;
    const data = parseCommunication(artifact, "M03");
    expect(data.cards[0]).toEqual({ id: "problem", text: "Students need a quiet reading corner." });
    expect(parseCommunication(artifact, "M04")).toBeNull();
    expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("60 seconds remaining");
  });

  it("records stakeholder needs and compares student-entered options", () => {
    render(<Harness quest="M02" />);
    fireEvent.change(screen.getByLabelText("Stakeholder name"), { target: { value: "Classmate" } });
    fireEvent.change(screen.getByLabelText("Fictional response"), { target: { value: "I need paper for notes." } });
    fireEvent.change(screen.getByLabelText("Need or preference"), { target: { value: "Writing paper" } });
    fireEvent.change(screen.getByLabelText("Budget or resource constraint"), { target: { value: "Rs 50 maximum" } });
    fireEvent.click(screen.getByRole("button", { name: /Choice 1/ }));
    fireEvent.change(screen.getByLabelText("Choice name"), { target: { value: "Notebook" } });
    fireEvent.change(screen.getByLabelText("Cost or resources"), { target: { value: "Rs 40, fictional" } });
    fireEvent.change(screen.getByLabelText("Supported needs"), { target: { value: "Note taking" } });
    fireEvent.change(screen.getByLabelText("Unmet needs"), { target: { value: "Drawing colours" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Select this choice" })[0]);
    fireEvent.change(screen.getByLabelText("Trade-off"), { target: { value: "Paper fits the budget but colours do not." } });
    const data = parseCommunication(screen.getByTestId("artifact").textContent, "M02");
    expect(data.stakeholders[0].need).toBe("Writing paper");
    expect(data.choices[0].name).toBe("Notebook");
    expect(data.selectedChoice).toBe("choice-1");
    expect(data.tradeoff).toContain("budget");
  });

  it("counts down, pauses and resets the rehearsal timer", () => {
    vi.useFakeTimers();
    try {
      render(<Harness quest="M03" />);
      fireEvent.click(screen.getByRole("button", { name: "Start timer" }));
      act(() => vi.advanceTimersByTime(2200));
      expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("58 seconds remaining");
      fireEvent.click(screen.getByRole("button", { name: "Pause timer" }));
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("58 seconds remaining");
      fireEvent.click(screen.getByRole("button", { name: "Reset timer" }));
      expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("60 seconds remaining");
    } finally {
      vi.useRealTimers();
    }
  });

  it("accumulates elapsed time across sub-second pauses", () => {
    vi.useFakeTimers();
    try {
      render(<Harness quest="M03" />);
      for (let i = 0; i < 3; i++) {
        fireEvent.click(screen.getByRole("button", { name: "Start timer" }));
        act(() => vi.advanceTimersByTime(400));
        fireEvent.click(screen.getByRole("button", { name: "Pause timer" }));
      }
      expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("59 seconds remaining");
      expect(screen.getByLabelText("Optional rehearsal timer").textContent).toContain("1 seconds elapsed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves optional fields when restoring older v1 drafts", () => {
    const old = "COMMUNICATION BRIDGE v1\n" + JSON.stringify({ quest: "M02", cards: ["question-1", "question-2", "question-3", "question-4", "question-5", "recommendation"].map((id) => ({ id, text: "Existing " + id })), context: "Existing context", reflection: "Existing reflection" });
    const data = parseCommunication(old, "M02");
    expect(data.cards[0].text).toBe("Existing question-1");
    expect(data.context).toBe("Existing context");
    expect(data.choices).toHaveLength(2);
    render(<Harness quest="M02" initial={old} />);
    expect(screen.getByLabelText("Your words").value).toBe("Existing question-1");
  });

  it("keeps roleplay turns distinct and preserves legacy work", () => {
    const view = render(<Harness quest="M04" />);
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "This is too expensive." } });
    fireEvent.click(within(screen.getByLabelText("Roleplay cards")).getByRole("button", { name: /Ask before replying/ }));
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "What price range works for you?" } });
    const data = parseCommunication(screen.getByTestId("artifact").textContent, "M04");
    expect(data.cards[0].text).toBe("This is too expensive.");
    expect(data.cards[1].text).toBe("What price range works for you?");
    fireEvent.change(screen.getByLabelText("Alternative response"), { target: { value: "Ask about their budget." } });
    fireEvent.change(screen.getByLabelText("Imagined consequence"), { target: { value: "The customer might explain their needs." } });
    fireEvent.click(screen.getByRole("button", { name: "Approach 2", exact: true }));
    fireEvent.change(screen.getByLabelText("Alternative response"), { target: { value: "Offer a simpler option." } });
    fireEvent.change(screen.getByLabelText("Imagined consequence"), { target: { value: "The customer might consider it." } });
    fireEvent.click(screen.getByRole("button", { name: "Prefer approach 1" }));
    fireEvent.change(screen.getByLabelText("Why do you prefer this approach?"), { target: { value: "Listening avoids pressure." } });
    const compared = parseCommunication(screen.getByTestId("artifact").textContent, "M04");
    expect(compared.approaches.map((item) => item.response)).toEqual(["Ask about their budget.", "Offer a simpler option."]);
    expect(compared.preferredApproach).toBe("approach-1");
    view.unmount();
    render(<Harness quest="M04" initial="Earlier written roleplay" />);
    expect(screen.getByLabelText("Your written work").value).toBe("Earlier written roleplay");
  });
});
