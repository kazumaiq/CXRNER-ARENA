import type { QuestDTO } from "../../shared/types";
import { IconBolt, IconCheck, IconHeart, IconSwords, IconTrophy } from "./Icons";

export function QuestList({ quests, onClaim, claimingId, showScope }: {
  quests: QuestDTO[];
  onClaim: (id: string) => void;
  claimingId?: string | null;
  showScope?: boolean;
}) {
  return <div className="mission-list">
    {quests.map(q => {
      const Icon = q.actionType.includes("react") ? IconHeart : q.actionType === "join_queue" ? IconSwords :
        q.actionType.includes("win") ? IconTrophy : IconBolt;
      return <article className="mission" key={q.id}>
        <span className="mission-icon"><Icon size={21}/></span>
        <div>
          {showScope && <small>{{ daily:"На день", weekly:"На неделю", seasonal:"На сезон" }[q.scope]}</small>}
          <h3>{q.title}</h3>
          <p>{q.description}</p>
          <div className="mission-reward">+{q.rewardXp} XP <i/> +{q.rewardCoins} CX</div>
        </div>
        {q.claimed ? <span className="mission-done" aria-label="Награда получена"><IconCheck size={20}/></span> :
          q.completed ? <button type="button" disabled={!!claimingId} onClick={() => onClaim(q.id)}>
            {claimingId === q.id ? "…" : "Забрать"}</button> :
          <span className="mission-count">{q.progress}<em>/{q.targetCount}</em></span>}
        <progress value={q.progress} max={Math.max(1, q.targetCount)} aria-label={q.title} />
      </article>;
    })}
  </div>;
}
