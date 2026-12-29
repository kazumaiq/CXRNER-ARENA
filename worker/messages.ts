export function escapeTelegram(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const marks: Record<string,string> = {
  opponent_found: "⚔️", battle_started: "▶️", voting_ending_soon: "⏳",
  victory: "🏆", rank_up: "⚡", throne_defense: "👑", battle_finished: "🏁",
  challenge_received: "⚔️", collab_invite: "🎧", achievement_unlocked: "✦"
};

export function gameCaption(opts: {kind:string; title:string; body:string; requestedPoster?:boolean}) {
  const mark = opts.requestedPoster ? "✦" : marks[opts.kind] || "◆";
  const title = escapeTelegram(Array.from(opts.title).slice(0,110).join(""));
  const body = escapeTelegram(Array.from(opts.body).slice(0,380).join(""));
  const details = opts.kind === "opponent_found" ? body.split("\n\n") : [body];
  const text = details.length > 1 ? "<blockquote>" + details[0] + "</blockquote>\n" + details.slice(1).join("\n") : body;
  return mark + " <b>" + title + "</b>\n\n" + text + "\n\n<i>CXRNER ARENA</i>";
}
