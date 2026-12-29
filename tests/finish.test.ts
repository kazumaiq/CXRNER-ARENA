import { describe, expect, it } from "vitest";
import { canRespond, finishAccess } from "../worker/finish";

const duel = {
  is_auto: 1, status: "voting" as const, voting_round: 1, voting_closes_at: null,
  user_a_id: "a", user_b_id: "b", track_a_id: "ta", track_b_id: "tb",
};
const admin = { userId: "owner", role: "admin" as const };
const pending = { sender: "a", request_id: "r1" };
const accept = { action:"accept" as const, round:1, requestId:"r1" };

describe("artist duel finish", () => {
  it("distinguishes unilateral control from participation", () => {
    expect(finishAccess(duel, admin)).toEqual({ admin:true, opponent:null });
    expect(finishAccess(duel, { userId:"a", role:"artist" })).toEqual({admin:false, opponent:"b"});
    expect(finishAccess(duel, { userId:"b", role:"admin" })).toEqual({admin:true, opponent:"a"});
    expect(finishAccess(duel, { userId:"visitor", role:"host" })).toBeNull();
    expect(finishAccess(duel, null)).toBeNull();
  });
  it("excludes studio, practice, incomplete and expired matches even for admins", () => {
    for (const patch of [{ is_auto:0 }, { is_sandbox:1 }, { user_b_id:"a" }, { track_a_id:null },
      { user_a_id:null }, { status:"revealed" as const }, {voting_closes_at:new Date(100).toISOString()}]) {
      expect(finishAccess({...duel, ...patch}, admin, 100)).toBeNull();
    }
  });
  it("only accepts the current request on the other side", () => {
    expect(canRespond(pending,"b","a",accept)).toBe(true);
    expect(canRespond(pending,"a","b",accept)).toBe(false);
    expect(canRespond(undefined,"b","a",accept)).toBe(false);
    expect(canRespond(pending,"b","a",{...accept, requestId:"old"})).toBe(false);
    expect(canRespond(undefined,"a","b",{...accept, action:"request"})).toBe(false);
    expect(canRespond(pending,"b","a",{action:"request",round:1})).toBe(false);
    expect(canRespond(pending,"b","a",{...accept,action:"decline"})).toBe(true);
    expect(canRespond(pending,"b","a",{...accept,action:"withdraw"})).toBe(false);
    expect(canRespond(pending,"a","b",{...accept,action:"withdraw"})).toBe(true);
  });
});
