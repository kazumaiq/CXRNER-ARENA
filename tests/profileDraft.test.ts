import { describe, expect, it } from "vitest";
import { profileChanges } from "../src/lib/profileDraft";

const saved = { displayName: "A", bio: "old", genres: ["Trap"], collabOpen: true };

describe("public profile draft", () => {
  it("submits bio independently of inherited Telegram names", () => {
    for (const displayName of ["A", "x".repeat(60)]) {
      const bio = "Фонк 🎶\nНовый релиз";
      expect(profileChanges({ ...saved, displayName }, { bio })).toEqual({ patch: { bio } });
    }
  });

  it("supports intentional clearing and boolean false", () => {
    expect(profileChanges(saved, { bio: "", genres: "", collabOpen: false })).toEqual({
      patch: { bio: "", genres: [], collabOpen: false },
    });
  });

  it("omits untouched values and trims changed names and genres", () => {
    expect(profileChanges(saved, { displayName: "A", bio: "old", genres: " Trap " })).toEqual({ patch: {} });
    expect(profileChanges(saved, { displayName: " DJ ", genres: " Pop, EDM, " })).toEqual({
      patch: { displayName: "DJ", genres: ["Pop", "EDM"] },
    });
  });

  it("matches the server limits for edited fields", () => {
    expect(profileChanges(saved, { bio: "x".repeat(240) }).patch?.bio).toHaveLength(240);
    for (const draft of [{ bio: "x".repeat(241) }, { displayName: "B" }, { displayName: "x".repeat(41) },
      { genres: "1,2,3,4,5,6,7,8,9" }, { genres: "x".repeat(33) }]) {
      expect(profileChanges(saved, draft).error).toBeTruthy();
    }
  });
});
