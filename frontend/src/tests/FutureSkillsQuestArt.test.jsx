import process from "node:process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import catalog from "../../../backend/app/future_skills/content/challenges.v1.json";
import { questArt } from "../pages/futureSkillsQuestArt";

test("art references are present for the 24 catalog identities and reject mismatches", () => {
  expect(catalog.challenges).toHaveLength(24);
  for (const challenge of catalog.challenges) {
    const art = questArt(challenge);
    expect(art, challenge.id).not.toBeNull();
    expect(existsSync(resolve(process.cwd(), "public", art.desktop.slice(1)))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "public", art.mobile.slice(1)))).toBe(true);
    expect(questArt({ ...challenge, version: 999 })).toBeNull();
    expect(questArt({ ...challenge, title: `${challenge.title} changed` })).toBeNull();
    expect(questArt({ ...challenge, track: "wrong" })).toBeNull();
  }
});

test("Imagination Island quest illustrations use their matching hero files", () => {
  for (const id of ["C01", "C02", "C03", "C04"]) {
    const challenge = catalog.challenges.find((item) => item.id === id);
    const path = `/future-skills/art/quests/imagination-island/${id}-hero.webp`;
    expect(questArt(challenge)).toEqual({ desktop: path, mobile: path });
  }
});
