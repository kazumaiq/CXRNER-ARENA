import type { MatchStatus, UserRole } from "../shared/types";

export type FinishCommand = {
  action: "request" | "withdraw" | "accept" | "decline" | "admin";
  requestId?: string;
  round: number;
  confirmed?: boolean;
};

type Duel = {
  is_auto?: number; is_sandbox?: number; status: MatchStatus; voting_round: number;
  voting_closes_at: string | null; user_a_id?: string | null; user_b_id?: string | null;
  track_a_id?: string | null; track_b_id?: string | null;
};
type Viewer = { userId: string | null; role: UserRole | "stage" };
export type FinishRequest = { request_id: string; sender: string };

export function finishAccess(match: Duel, viewer: Viewer | null, now = Date.now()) {
  const a = match.user_a_id, b = match.user_b_id;
  if (!viewer?.userId || match.is_auto !== 1 || match.is_sandbox === 1 ||
      !match.track_a_id || !match.track_b_id || !a || !b || a === b || match.status !== "voting" ||
      (match.voting_closes_at && Date.parse(match.voting_closes_at) <= now)) return null;
  const opponent = viewer.userId === a ? b : viewer.userId === b ? a : null;
  const admin = viewer.role === "admin";
  return admin || opponent ? { admin, opponent } : null;
}

export function canRespond(request: FinishRequest | undefined, actorId: string, opponent: string, command: FinishCommand) {
  if (command.action === "request") return !request && !command.requestId;
  if (!request || request.request_id !== command.requestId) return false;
  if (command.action === "withdraw") return request.sender === actorId;
  return (command.action === "decline" || command.action === "accept") && request.sender === opponent;
}
