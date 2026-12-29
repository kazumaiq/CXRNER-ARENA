import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  SUBMISSION_STATUS_LABELS,
  type EventMode,
  type EventStatus,
  type SubmissionDTO,
  type UserRole,
} from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import {
  IconBracket,
  IconBroadcast,
  IconCheck,
  IconCrown,
  IconExternal,
  IconFlag,
  IconGift,
  IconPlus,
  IconSearch,
  IconShield,
  IconTrash,
  IconUsers,
} from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE, SPRING_PILL } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { bishkekInputToUtcIso, formatBishkek } from "../lib/time";

type AdminTab = "overview" | "events" | "users" | "submissions" | "king" | "drop";

interface OverviewData {
  counts: {
    users: number;
    artists: number;
    events: number;
    liveEvents: number;
    pendingSubmissions: number;
    totalVotes: number;
    openRedemptions: number;
    reports: number;
  };
  recentAudit: Array<{
    id: string;
    event_id: string | null;
    actor_name: string;
    action: string;
    reason: string | null;
    created_at: string;
  }>;
  recentReports: Array<{
    id: string;
    kind: string;
    reason: string;
    created_at: string;
    actor_name: string;
    target_name: string;
    target_id: string;
  }>;
}

interface AdminEvent {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  mode: EventMode;
  status: EventStatus;
  startsAt: string | null;
  submissionsDeadlineAt: string | null;
  maxSlots: number;
  listenThresholdSec: number;
  publicLivePercentages: boolean;
  activeMatchId: string | null;
  theme: string | null;
  prize: string | null;
  rules: string | null;
  submissionsCount: number;
  acceptedCount: number;
  matchesCount: number;
  createdAt: string;
}

interface AdminUserRow {
  id: string;
  telegramId: string;
  displayName: string;
  username: string | null;
  role: UserRole;
  trustedJudgeKey: string | null;
  avatarUrl: string | null;
  xp: number;
  wins: number;
  coins: number;
  rank: { current: string; progress: number };
  collabOpen: boolean;
  submissionsCount: number;
  votesCount: number;
  createdAt: string;
}

interface AdminDropReward {
  id: string;
  title: string;
  description: string;
  category: string;
  cost_coins: number;
  stock: number;
  available: number;
  note: string | null;
}

interface AdminDropRedemption {
  id: string;
  user_id: string;
  reward_title: string;
  display_name: string;
  username: string | null;
  telegram_id: string;
  cost_coins: number;
  status: "requested" | "in_progress" | "done" | "cancelled";
  note: string | null;
  created_at: string;
}

const ADMIN_TABS: ReadonlyArray<{ id: AdminTab; label: string }> = [
  { id: "overview", label: "Обзор" },
  { id: "events", label: "События" },
  { id: "users", label: "Пользователи" },
  { id: "submissions", label: "Заявки" },
  { id: "king", label: "Трон" },
  { id: "drop", label: "DROP" },
];

const ROLE_LABELS: Record<UserRole, string> = {
  listener: "Слушатель",
  artist: "Артист",
  judge: "Жюри",
  host: "Ведущий",
  admin: "Админ",
};

const MODE_LABELS: Record<EventMode, string> = {
  tournament: "DEMO BATTLE",
  blind_listening: "BLIND LISTENING",
  king_of_arena: "KING OF THE ARENA",
  producer_challenge: "PRODUCER CHALLENGE",
};

const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: "Черновик",
  submissions_open: "Приём заявок",
  upcoming: "Скоро",
  live: "В эфире",
  ended: "Завершено",
};

const AUDIT_LABELS: Record<string, string> = {
  event_created: "Создано событие",
  event_updated: "Обновлено событие",
  event_deleted: "Удалено событие",
  user_role_updated: "Изменена роль",
  user_balance_adjusted: "Баланс / XP",
  king_throne_updated: "Обновлён трон",
  drop_reward_created: "Создана награда",
  drop_redemption_updated: "Заказ DROP",
};

const MODE_PRESETS: ReadonlyArray<{
  mode: EventMode;
  label: string;
  title: string;
  subtitle: string;
  slots: number;
  threshold: number;
  theme: string;
  prize: string;
}> = [
  {
    mode: "tournament",
    label: "DEMO BATTLE",
    title: "DEMO BATTLE / 2027",
    subtitle: "Слепой турнир на выбывание",
    slots: 8,
    threshold: 10,
    theme: "",
    prize: "Релиз и промо на CXRNER MUSIC",
  },
  {
    mode: "blind_listening",
    label: "BLIND LISTENING",
    title: "Blind Listening Night",
    subtitle: "Дежурная слепая дуэль",
    slots: 2,
    threshold: 10,
    theme: "",
    prize: "XP и CX Coins",
  },
  {
    mode: "king_of_arena",
    label: "KING",
    title: "King of the Arena",
    subtitle: "Защита трона чемпиона",
    slots: 16,
    threshold: 10,
    theme: "",
    prize: "Титул чемпиона арены",
  },
  {
    mode: "producer_challenge",
    label: "CHALLENGE",
    title: "Producer Challenge",
    subtitle: "Трек недели по теме",
    slots: 16,
    threshold: 10,
    theme: "Ночной Бишкек 140 BPM",
    prize: "Фичер и 500 CX Coins",
  },
];

const REDEMPTION_LABELS: Record<AdminDropRedemption["status"], string> = {
  requested: "Запрошено",
  in_progress: "В работе",
  done: "Выдано",
  cancelled: "Отменено",
};

export function AdminPage() {
  const { user, refreshEvents } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get("tab") as AdminTab) || "overview";
  const [tab, setTab] = useState<AdminTab>(
    ADMIN_TABS.some((t) => t.id === initialTab) ? initialTab : "overview"
  );
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Data
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionDTO[]>([]);
  const [selectedSubEventId, setSelectedSubEventId] = useState<string>("");
  const [subReasons, setSubReasons] = useState<Record<string, string>>({});
  const [dropRewards, setDropRewards] = useState<AdminDropReward[]>([]);
  const [dropRedemptions, setDropRedemptions] = useState<AdminDropRedemption[]>([]);

  // Users search/filter
  const [userQuery, setUserQuery] = useState(searchParams.get("q") || "");
  const [userRoleFilter, setUserRoleFilter] = useState<string>("");
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [grantForm, setGrantForm] = useState<{ xp: string; coins: string; wins: string; reason: string }>({
    xp: "50",
    coins: "0",
    wins: "0",
    reason: "Награда от организатора",
  });

  // Create event form
  const [createOpen, setCreateOpen] = useState(false);
  const [evMode, setEvMode] = useState<EventMode>("tournament");
  const [evTitle, setEvTitle] = useState("DEMO BATTLE / 2027");
  const [evSubtitle, setEvSubtitle] = useState("Слепой турнир на выбывание");
  const [evStatus, setEvStatus] = useState<EventStatus>("submissions_open");
  const [evStarts, setEvStarts] = useState("");
  const [evDeadline, setEvDeadline] = useState("");
  const [evSlots, setEvSlots] = useState("8");
  const [evThreshold, setEvThreshold] = useState("10");
  const [evTheme, setEvTheme] = useState("");
  const [evPrize, setEvPrize] = useState("");
  const [evRules, setEvRules] = useState("");
  const [evPublicPct, setEvPublicPct] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // King throne form
  const [kingEventId, setKingEventId] = useState("");
  const [kingName, setKingName] = useState("");
  const [kingTrack, setKingTrack] = useState("");
  const [kingDefenses, setKingDefenses] = useState("0");
  const [kingNote, setKingNote] = useState("");

  // Drop create form
  const [rwTitle, setRwTitle] = useState("");
  const [rwDesc, setRwDesc] = useState("");
  const [rwCategory, setRwCategory] = useState<"review" | "cover" | "profile" | "badge">("review");
  const [rwCost, setRwCost] = useState("150");
  const [rwStock, setRwStock] = useState("5");
  const [rwNote, setRwNote] = useState("");

  const showToast = (text: string, kind: "ok" | "err" = "ok") => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  };

  const selectTab = (next: AdminTab) => {
    triggerHaptic("selection");
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true });
  };

  const isAllowed = Boolean(user && (user.role === "admin" || user.role === "host"));

  const loadOverview = useCallback(async () => {
    if (!isAllowed) return;
    const data = await apiFetch<OverviewData>("/api/admin/overview").catch(() => null);
    if (data) setOverview(data);
  }, [isAllowed]);

  const loadEvents = useCallback(async () => {
    if (!isAllowed) return;
    const data = await apiFetch<{ events: AdminEvent[] }>("/api/admin/events").catch(() => null);
    if (data) {
      setEvents(data.events);
      setSelectedSubEventId((prev) => prev || data.events[0]?.id || "");
      const kingEvt = data.events.find((e) => e.mode === "king_of_arena") || data.events[0];
      setKingEventId((prev) => prev || kingEvt?.id || "");
    }
  }, [isAllowed]);

  const loadUsers = useCallback(async () => {
    if (!isAllowed) return;
    const params = new URLSearchParams();
    if (userQuery.trim()) params.set("q", userQuery.trim());
    if (userRoleFilter) params.set("role", userRoleFilter);
    const data = await apiFetch<{ users: AdminUserRow[] }>(`/api/admin/users?${params.toString()}`).catch(() => null);
    if (data) setUsers(data.users);
  }, [isAllowed, userQuery, userRoleFilter]);

  const loadSubmissions = useCallback(async (evId: string) => {
    if (!isAllowed || !evId) return;
    const data = await apiFetch<{ submissions: SubmissionDTO[] }>(`/api/host/${encodeURIComponent(evId)}/submissions`).catch(() => null);
    if (data) setSubmissions(data.submissions);
  }, [isAllowed]);

  const loadDrop = useCallback(async () => {
    if (!isAllowed) return;
    const data = await apiFetch<{ rewards: AdminDropReward[]; redemptions: AdminDropRedemption[] }>("/api/admin/drop").catch(() => null);
    if (data) {
      setDropRewards(data.rewards);
      setDropRedemptions(data.redemptions);
    }
  }, [isAllowed]);

  useEffect(() => {
    if (!isAllowed) return;
    void loadOverview();
    void loadEvents();
  }, [isAllowed, loadOverview, loadEvents]);

  useEffect(() => {
    if (!isAllowed) return;
    if (tab === "users") void loadUsers();
    if (tab === "submissions" && selectedSubEventId) void loadSubmissions(selectedSubEventId);
    if (tab === "drop") void loadDrop();
  }, [isAllowed, tab, selectedSubEventId, loadUsers, loadSubmissions, loadDrop]);

  useEffect(() => {
    if (tab !== "king" || !kingEventId) return;
    void apiFetch<{
      throne: { championName: string; championTrack: string; defenses: number } | null;
    }>(`/api/king/${encodeURIComponent(kingEventId)}`)
      .then((res) => {
        if (res.throne) {
          setKingName(res.throne.championName);
          setKingTrack(res.throne.championTrack);
          setKingDefenses(String(res.throne.defenses));
        } else {
          setKingName("");
          setKingTrack("");
          setKingDefenses("0");
        }
      })
      .catch(() => {});
  }, [tab, kingEventId]);

  const liveOrFirstEventId = useMemo(
    () => events.find((e) => e.status === "live")?.id || events.find((e) => e.mode === "tournament")?.id || events[0]?.id || "evt_demo_2027",
    [events]
  );

  if (!isAllowed) {
    return (
      <AppShell title="Админ-панель" showBack wide>
        <div
          className="liquid-glass liquid-glass--chrome"
          style={{ borderRadius: 26, padding: 24, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}
        >
          <span
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: "rgba(146,61,255,0.16)",
              border: "1px solid rgba(146,61,255,0.4)",
              display: "grid",
              placeItems: "center",
              color: "#D4B3FF",
            }}
          >
            <IconShield size={24} />
          </span>
          <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Доступ только для админов</h2>
          <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", maxWidth: 320, lineHeight: 1.48 }}>
            Чтобы открыть управление событиями, пользователями и заявками, привяжи свой Telegram ID к роли <b>admin</b> или <b>host</b>.
            Узнать свой ID можно командой <code>/id</code> в боте.
          </p>
          <Link to="/profile" className="btn-milky" style={{ marginTop: 4 }}>
            Перейти в профиль
          </Link>
        </div>
      </AppShell>
    );
  }

  const applyPreset = (mode: EventMode) => {
    const p = MODE_PRESETS.find((x) => x.mode === mode);
    if (!p) return;
    triggerHaptic("selection");
    setEvMode(p.mode);
    setEvTitle(p.title);
    setEvSubtitle(p.subtitle);
    setEvSlots(String(p.slots));
    setEvThreshold(String(p.threshold));
    setEvTheme(p.theme);
    setEvPrize(p.prize);
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    setBusy(true);
    try {
      await apiFetch("/api/admin/events", {
        method: "POST",
        body: JSON.stringify({
          title: evTitle.trim(),
          subtitle: evSubtitle.trim(),
          mode: evMode,
          status: evStatus,
          startsAt: bishkekInputToUtcIso(evStarts),
          submissionsDeadlineAt: bishkekInputToUtcIso(evDeadline),
          maxSlots: Math.max(2, Math.min(64, Number(evSlots) || 8)),
          listenThresholdSec: Math.max(3, Math.min(60, Number(evThreshold) || 10)),
          publicLivePercentages: evPublicPct,
          theme: evTheme.trim() || null,
          prize: evPrize.trim() || null,
          rules: evRules.trim() || null,
        }),
      });
      triggerHaptic("success");
      showToast("Событие создано");
      setCreateOpen(false);
      await Promise.all([loadEvents(), loadOverview(), refreshEvents()]);
    } catch (err) {
      triggerHaptic("error");
      showToast(err instanceof Error ? err.message : "Ошибка создания события", "err");
    } finally {
      setBusy(false);
    }
  };

  const updateEventStatus = async (evId: string, status: EventStatus) => {
    triggerHaptic("selection");
    try {
      await apiFetch(`/api/admin/events/${evId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      showToast(`Статус: ${EVENT_STATUS_LABELS[status]}`);
      await Promise.all([loadEvents(), loadOverview(), refreshEvents()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка обновления", "err");
    }
  };

  const drawEventPairs = async (evId: string) => {
    triggerHaptic("medium");
    try {
      const res = await apiFetch<{ pairsCreated: string[] }>(`/api/host/${evId}/draw`, { method: "POST" });
      showToast(`Жеребьёвка выполнена: создано пар ${res.pairsCreated.length}`);
      await Promise.all([loadEvents(), refreshEvents()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка жеребьёвки", "err");
    }
  };

  const deleteEvent = async (evId: string) => {
    try {
      await apiFetch(`/api/admin/events/${evId}`, { method: "DELETE" });
      setConfirmDeleteId(null);
      showToast("Событие удалено");
      await Promise.all([loadEvents(), loadOverview(), refreshEvents()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка удаления", "err");
    }
  };

  const updateUserRole = async (targetId: string, role?: UserRole, trustedJudgeKey?: string | null) => {
    try {
      const payload: Record<string, unknown> = {};
      if (role !== undefined) payload.role = role;
      if (trustedJudgeKey !== undefined) payload.trustedJudgeKey = trustedJudgeKey;
      await apiFetch(`/api/admin/users/${targetId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      triggerHaptic("success");
      showToast("Права пользователя обновлены");
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка смены роли", "err");
    }
  };

  const submitGrant = async (targetId: string) => {
    const xpDelta = Number(grantForm.xp) || 0;
    const coinsDelta = Number(grantForm.coins) || 0;
    const winsDelta = Number(grantForm.wins) || 0;
    if (xpDelta === 0 && coinsDelta === 0 && winsDelta === 0) return;
    try {
      await apiFetch(`/api/admin/users/${targetId}/grant`, {
        method: "POST",
        body: JSON.stringify({
          xpDelta,
          coinsDelta,
          winsDelta,
          reason: grantForm.reason.trim() || "Корректировка админом",
        }),
      });
      triggerHaptic("success");
      showToast("Баланс и статистика обновлены");
      await Promise.all([loadUsers(), loadOverview()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка начисления", "err");
    }
  };

  const moderateSub = async (subId: string, status: "reviewing" | "needs_revision" | "accepted" | "rejected") => {
    try {
      await apiFetch(`/api/host/submissions/${subId}/moderate`, {
        method: "POST",
        body: JSON.stringify({ status, reason: subReasons[subId]?.trim() || undefined }),
      });
      triggerHaptic("success");
      showToast(`Заявка: ${SUBMISSION_STATUS_LABELS[status]}`);
      await Promise.all([loadSubmissions(selectedSubEventId), loadOverview(), loadEvents()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка модерации", "err");
    }
  };

  const saveKingThrone = async (clear = false) => {
    if (!kingEventId) return;
    try {
      await apiFetch(`/api/admin/king/${kingEventId}/throne`, {
        method: "POST",
        body: JSON.stringify(
          clear
            ? { clear: true }
            : {
                championName: kingName.trim(),
                championTrack: kingTrack.trim() || "Трек чемпиона",
                defenses: Math.max(0, Number(kingDefenses) || 0),
                historyNote: kingNote.trim() || undefined,
              }
        ),
      });
      triggerHaptic("success");
      showToast(clear ? "Трон освобождён" : "Чемпион трона обновлён");
      setKingNote("");
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка обновления трона", "err");
    }
  };

  const createReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rwTitle.trim()) return;
    try {
      await apiFetch("/api/admin/drop/rewards", {
        method: "POST",
        body: JSON.stringify({
          title: rwTitle.trim(),
          description: rwDesc.trim(),
          category: rwCategory,
          costCoins: Math.max(1, Number(rwCost) || 100),
          stock: Math.max(0, Number(rwStock) || 0),
          available: true,
          note: rwNote.trim() || null,
        }),
      });
      triggerHaptic("success");
      setRwTitle("");
      setRwDesc("");
      setRwNote("");
      showToast("Награда добавлена в DROP");
      await loadDrop();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка создания награды", "err");
    }
  };

  const updateReward = async (id: string, patch: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/admin/drop/rewards/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      showToast("Награда обновлена");
      await loadDrop();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка обновления", "err");
    }
  };

  const updateRedemption = async (id: string, status: AdminDropRedemption["status"]) => {
    try {
      await apiFetch(`/api/admin/drop/redemptions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      triggerHaptic("success");
      showToast(`Статус заказа: ${REDEMPTION_LABELS[status]}`);
      await Promise.all([loadDrop(), loadOverview()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка обновления заказа", "err");
    }
  };

  const kpis = overview
    ? [
        { label: "Пользователи", val: overview.counts.users, color: "var(--text-primary)", onClick: () => selectTab("users") },
        { label: "Артисты", val: overview.counts.artists, color: "#D4B3FF", onClick: () => selectTab("users") },
        { label: "В эфире / всего", val: overview.counts.events, sub: `${overview.counts.liveEvents} live`, color: "var(--accent-b)", onClick: () => selectTab("events") },
        { label: "Заявки в очереди", val: overview.counts.pendingSubmissions, color: "#FFD078", onClick: () => selectTab("submissions") },
        { label: "Всего голосов", val: overview.counts.totalVotes, color: "var(--ok)", onClick: undefined },
        { label: "Заказы DROP", val: overview.counts.openRedemptions, sub: overview.counts.reports > 0 ? `жалоб: ${overview.counts.reports}` : undefined, color: "var(--gold)", onClick: () => selectTab("drop") },
      ]
    : [];

  return (
    <AppShell title="Админ-панель" showBack wide isLive={Boolean(overview && overview.counts.liveEvents > 0)}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Header Shortcut Bar */}
        <div
          className="liquid-glass liquid-glass--chrome"
          style={{
            borderRadius: 22,
            padding: "12px 14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div className="row" style={{ gap: 10, minWidth: 0 }}>
            <span
              style={{
                width: 36,
                height: 36,
                borderRadius: 12,
                background: "linear-gradient(135deg, rgba(146,61,255,0.38), rgba(106,223,255,0.22))",
                border: "1px solid rgba(255,255,255,0.2)",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <IconShield size={18} style={{ color: "#FFFFFF" }} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>CXRNER Control Center</div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                {user?.displayName} · {user ? ROLE_LABELS[user.role] : ""}
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Link to={`/host?event=${liveOrFirstEventId}`} className="btn-milky" style={{ minHeight: 36, padding: "0 14px", fontSize: 12.5 }}>
              <IconBroadcast size={14} />
              Пульт эфира
            </Link>
            <Link to={`/stage/${liveOrFirstEventId}`} target="_blank" rel="noreferrer" className="btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 12 }}>
              <IconExternal size={14} />
              OBS
            </Link>
          </div>
        </div>

        {/* Toast feedback */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className={`pill ${toast.kind === "err" ? "pill--live" : "pill--ok"}`}
              style={{ height: "auto", padding: "10px 14px", borderRadius: 14, width: "100%", justifyContent: "center" }}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Spring Tabs */}
        <div
          role="tablist"
          className="no-scrollbar"
          style={{
            display: "flex",
            overflowX: "auto",
            gap: 4,
            padding: 4,
            borderRadius: 999,
            background: "rgba(18,13,28,0.9)",
            border: "1px solid rgba(255,255,255,0.09)",
          }}
        >
          {ADMIN_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(t.id)}
                style={{
                  position: "relative",
                  minHeight: 36,
                  padding: "0 14px",
                  borderRadius: 999,
                  fontSize: 12.5,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  color: active ? "#FFFFFF" : "var(--text-secondary)",
                  flexShrink: 0,
                  zIndex: 1,
                }}
              >
                {active && (
                  <motion.span
                    layoutId="admin-tab-pill"
                    transition={SPRING_PILL}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: 999,
                      background: "linear-gradient(135deg, #A357FF, #7326DF)",
                      boxShadow: "0 4px 16px rgba(146,61,255,0.42)",
                      zIndex: -1,
                    }}
                  />
                )}
                {t.label}
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {/* ==================== TAB: OVERVIEW ==================== */}
          {tab === "overview" && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              {/* 6 KPI Cards */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
                {kpis.map((k) => (
                  <button
                    key={k.label}
                    type="button"
                    onClick={k.onClick}
                    className="liquid-glass"
                    style={{
                      borderRadius: 20,
                      padding: "14px 16px",
                      textAlign: "left",
                      cursor: k.onClick ? "pointer" : "default",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ fontSize: 11.5, color: "var(--text-secondary)", fontWeight: 600 }}>{k.label}</div>
                    <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontSize: 26, fontWeight: 800, color: k.color, lineHeight: 1.05 }}>
                        <AnimatedNumber value={k.val} />
                      </span>
                      {k.sub && <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700 }}>{k.sub}</span>}
                    </div>
                  </button>
                ))}
              </div>

              {/* Quick Actions */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                <button
                  type="button"
                  className="btn-violet"
                  style={{ minHeight: 42, fontSize: 12, padding: "0 10px" }}
                  onClick={() => {
                    selectTab("events");
                    setCreateOpen(true);
                  }}
                >
                  <IconPlus size={14} />
                  Событие
                </button>
                <Link to={`/host?event=${liveOrFirstEventId}`} className="btn-ghost" style={{ minHeight: 42, fontSize: 12, padding: "0 10px" }}>
                  <IconBroadcast size={14} />
                  Пульт
                </Link>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ minHeight: 42, fontSize: 12, padding: "0 10px" }}
                  onClick={() => selectTab("users")}
                >
                  <IconUsers size={14} />
                  Люди
                </button>
              </div>

              {/* Recent Reports */}
              {overview && overview.recentReports.length > 0 && (
                <section className="liquid-glass liquid-glass--a" style={{ borderRadius: 22, padding: 16 }}>
                  <div className="section-head" style={{ marginBottom: 10 }}>
                    <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800 }}>Жалобы и блокировки</h2>
                    <span className="pill pill--live" style={{ height: 22, fontSize: 10 }}>{overview.recentReports.length}</span>
                  </div>
                  {overview.recentReports.map((r, i) => (
                    <div key={r.id}>
                      {i > 0 && <div className="editorial-divider" />}
                      <div className="editorial-row" style={{ padding: "10px 4px", alignItems: "flex-start" }}>
                        <IconFlag size={15} style={{ color: "#FF94B1", marginTop: 3, flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>
                            {r.actor_name} →{" "}
                            <Link to={`/u/${r.target_id}`} style={{ color: "var(--accent-b)", textDecoration: "underline" }}>
                              {r.target_name}
                            </Link>
                          </div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{r.reason || r.kind}</div>
                        </div>
                        <span className="tabular" style={{ fontSize: 10.5, color: "var(--text-muted)", flexShrink: 0 }}>
                          {formatBishkek(r.created_at)}
                        </span>
                      </div>
                    </div>
                  ))}
                </section>
              )}

              {/* Audit Log */}
              <section className="liquid-glass" style={{ borderRadius: 22, padding: 16 }}>
                <h2 style={{ margin: "0 0 10px", fontSize: 15.5, fontWeight: 800 }}>Журнал действий</h2>
                {!overview || overview.recentAudit.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    Журнал пока пуст — здесь появятся все изменения событий, ролей, трона и наград.
                  </div>
                ) : (
                  overview.recentAudit.map((a, i) => (
                    <div key={a.id}>
                      {i > 0 && <div className="editorial-divider" />}
                      <div className="editorial-row" style={{ padding: "9px 4px", justifyContent: "space-between", alignItems: "flex-start" }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>
                            {AUDIT_LABELS[a.action] || a.action}
                          </div>
                          <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                            {a.actor_name}{a.reason ? ` · ${a.reason}` : ""}
                          </div>
                        </div>
                        <span className="tabular" style={{ fontSize: 10.5, color: "var(--text-muted)", flexShrink: 0 }}>
                          {formatBishkek(a.created_at)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </section>
            </motion.div>
          )}

          {/* ==================== TAB: EVENTS ==================== */}
          {tab === "events" && (
            <motion.div
              key="events"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <button
                type="button"
                className={createOpen ? "btn-ghost" : "btn-milky"}
                style={{ width: "100%" }}
                onClick={() => {
                  triggerHaptic("selection");
                  setCreateOpen((v) => !v);
                }}
              >
                <IconPlus size={16} />
                {createOpen ? "Скрыть форму создания" : "Создать событие"}
              </button>

              <AnimatePresence>
                {createOpen && (
                  <motion.form
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    onSubmit={handleCreateEvent}
                    className="liquid-glass liquid-glass--a"
                    style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}
                  >
                    <div style={{ fontSize: 15, fontWeight: 800 }}>Новое событие</div>

                    {/* 4 Mode Presets */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
                      {MODE_PRESETS.map((p) => (
                        <button
                          key={p.mode}
                          type="button"
                          onClick={() => applyPreset(p.mode)}
                          className={evMode === p.mode ? "btn-violet" : "btn-ghost"}
                          style={{ minHeight: 36, fontSize: 11.5, padding: "0 10px" }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <label className="field">
                      <span className="field-label">Название</span>
                      <input className="input" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} required />
                    </label>
                    <label className="field">
                      <span className="field-label">Подзаголовок</span>
                      <input className="input" value={evSubtitle} onChange={(e) => setEvSubtitle(e.target.value)} />
                    </label>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <label className="field">
                        <span className="field-label">Стартовый статус</span>
                        <select className="select" value={evStatus} onChange={(e) => setEvStatus(e.target.value as EventStatus)}>
                          {(Object.keys(EVENT_STATUS_LABELS) as EventStatus[]).map((s) => (
                            <option key={s} value={s}>{EVENT_STATUS_LABELS[s]}</option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span className="field-label">Мест / слотов</span>
                        <input className="input tabular" type="number" min={2} max={64} value={evSlots} onChange={(e) => setEvSlots(e.target.value)} />
                      </label>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <label className="field">
                        <span className="field-label">Старт (Бишкек)</span>
                        <input className="input" type="datetime-local" value={evStarts} onChange={(e) => setEvStarts(e.target.value)} />
                      </label>
                      <label className="field">
                        <span className="field-label">Дедлайн заявок</span>
                        <input className="input" type="datetime-local" value={evDeadline} onChange={(e) => setEvDeadline(e.target.value)} />
                      </label>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <label className="field">
                        <span className="field-label">Порог прослуш. (сек)</span>
                        <input className="input tabular" type="number" min={3} max={60} value={evThreshold} onChange={(e) => setEvThreshold(e.target.value)} />
                      </label>
                      <label className="field">
                        <span className="field-label">Приз</span>
                        <input className="input" value={evPrize} onChange={(e) => setEvPrize(e.target.value)} placeholder="По желанию" />
                      </label>
                    </div>

                    {evMode === "producer_challenge" && (
                      <label className="field">
                        <span className="field-label">Тема челленджа</span>
                        <input className="input" value={evTheme} onChange={(e) => setEvTheme(e.target.value)} placeholder="Например, Ночной Бишкек" />
                      </label>
                    )}

                    <label className="field">
                      <span className="field-label">Правила (опционально)</span>
                      <textarea className="textarea" value={evRules} onChange={(e) => setEvRules(e.target.value)} placeholder="Коротко о формате и сроках..." />
                    </label>

                    <label className="row-between" style={{ fontSize: 13, fontWeight: 600 }}>
                      <span>Показывать % голосов в эфире</span>
                      <input type="checkbox" className="toggle-switch" checked={evPublicPct} onChange={(e) => setEvPublicPct(e.target.checked)} />
                    </label>

                    <button type="submit" className="btn-milky" disabled={busy}>
                      {busy ? "Сохраняем..." : "Опубликовать событие"}
                    </button>
                  </motion.form>
                )}
              </AnimatePresence>

              {/* Events List */}
              {events.length === 0 ? (
                <div className="liquid-glass" style={{ borderRadius: 22, padding: 24, textAlign: "center", color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Событий пока нет. Создай первое событие кнопкой выше — оно сразу появится на главной странице и в боте.
                </div>
              ) : (
                events.map((ev) => (
                  <article key={ev.id} className="liquid-glass" style={{ borderRadius: 22, padding: 15, display: "flex", flexDirection: "column", gap: 11 }}>
                    <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          <span className="pill pill--chrome" style={{ height: 20, fontSize: 9.5 }}>{MODE_LABELS[ev.mode]}</span>
                          {ev.status === "live" && <span className="pill pill--live" style={{ height: 20, fontSize: 9.5 }}>В эфире</span>}
                        </div>
                        <h3 style={{ margin: "6px 0 2px", fontSize: 16.5, fontWeight: 800 }}>{ev.title}</h3>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          Заявок: <b>{ev.submissionsCount}</b> (принято {ev.acceptedCount}) · Пар: <b>{ev.matchesCount}</b> · Слотов: {ev.maxSlots}
                        </div>
                        {(ev.startsAt || ev.submissionsDeadlineAt) && (
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                            {ev.startsAt ? `Старт: ${formatBishkek(ev.startsAt)}` : ""}
                            {ev.startsAt && ev.submissionsDeadlineAt ? " · " : ""}
                            {ev.submissionsDeadlineAt ? `Дедлайн: ${formatBishkek(ev.submissionsDeadlineAt)}` : ""}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 1-tap Status Pills */}
                    <div className="no-scrollbar" style={{ display: "flex", overflowX: "auto", gap: 5 }}>
                      {(Object.keys(EVENT_STATUS_LABELS) as EventStatus[]).map((s) => {
                        const active = ev.status === s;
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => void updateEventStatus(ev.id, s)}
                            className={`pill ${active ? (s === "live" ? "pill--live" : "pill--a") : ""}`}
                            style={{
                              height: 26,
                              padding: "0 10px",
                              fontSize: 11,
                              flexShrink: 0,
                              opacity: active ? 1 : 0.72,
                            }}
                          >
                            {EVENT_STATUS_LABELS[s]}
                          </button>
                        );
                      })}
                    </div>

                    {/* Action buttons */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <Link to={`/host?event=${ev.id}`} className="btn-milky" style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}>
                        <IconBroadcast size={13} />
                        Пульт
                      </Link>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}
                        onClick={() => void drawEventPairs(ev.id)}
                      >
                        Жеребьёвка
                      </button>
                      <Link to={`/bracket/${ev.id}`} className="btn-ghost" style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}>
                        <IconBracket size={13} />
                        Сетка
                      </Link>
                      <Link to={`/stage/${ev.id}`} target="_blank" rel="noreferrer" className="btn-ghost" style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}>
                        <IconExternal size={13} />
                        OBS
                      </Link>
                      {confirmDeleteId === ev.id ? (
                        <button
                          type="button"
                          className="pill pill--live"
                          style={{ minHeight: 34, padding: "0 12px", fontSize: 11.5, marginLeft: "auto" }}
                          onClick={() => void deleteEvent(ev.id)}
                        >
                          Точно удалить?
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label="Удалить событие"
                          className="btn-ghost"
                          style={{ minHeight: 34, width: 34, padding: 0, marginLeft: "auto", color: "#FF94B1" }}
                          onClick={() => setConfirmDeleteId(ev.id)}
                        >
                          <IconTrash size={14} />
                        </button>
                      )}
                    </div>
                  </article>
                ))
              )}
            </motion.div>
          )}

          {/* ==================== TAB: USERS ==================== */}
          {tab === "users" && (
            <motion.div
              key="users"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              {/* Search & Role Filter */}
              <div className="liquid-glass" style={{ borderRadius: 20, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <IconSearch size={16} style={{ position: "absolute", left: 13, color: "var(--text-muted)", pointerEvents: "none" }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 38, minHeight: 42, fontSize: 14 }}
                    placeholder="Поиск по имени, @username или Telegram ID"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                  />
                </div>
                <div className="no-scrollbar" style={{ display: "flex", overflowX: "auto", gap: 6 }}>
                  {([
                    ["", "Все"],
                    ["admin", "Админы"],
                    ["host", "Ведущие"],
                    ["judge", "Жюри"],
                    ["artist", "Артисты"],
                    ["listener", "Слушатели"],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val || "all"}
                      type="button"
                      onClick={() => setUserRoleFilter(val)}
                      className={`pill ${userRoleFilter === val ? "pill--b" : ""}`}
                      style={{ height: 28, padding: "0 12px", fontSize: 11.5, flexShrink: 0 }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {users.length === 0 ? (
                <div className="liquid-glass" style={{ borderRadius: 22, padding: 24, textAlign: "center", color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Пользователи не найдены.
                </div>
              ) : (
                users.map((u) => {
                  const open = expandedUserId === u.id;
                  return (
                    <div key={u.id} className="liquid-glass" style={{ borderRadius: 22, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div className="row-between" style={{ gap: 10 }}>
                        <Link to={`/u/${u.id}`} className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                          <SafeAvatar src={u.avatarUrl} alt={u.displayName} size={44} fontSize={15} />
                          <div style={{ minWidth: 0 }}>
                            <div className="truncate" style={{ fontSize: 14.5, fontWeight: 800 }}>
                              {u.displayName}
                            </div>
                            <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                              {u.username ? `@${u.username} · ` : ""}ID {u.telegramId}
                            </div>
                          </div>
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic("selection");
                            setExpandedUserId(open ? null : u.id);
                          }}
                          className={`pill ${u.role === "admin" ? "pill--gold" : u.role === "host" ? "pill--warn" : u.role === "judge" ? "pill--a" : "pill--chrome"}`}
                          style={{ height: 28, padding: "0 11px", fontSize: 11 }}
                        >
                          {ROLE_LABELS[u.role]}
                        </button>
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 11.5, color: "var(--text-secondary)" }}>
                        <span className="tabular"><b>{u.xp}</b> XP ({u.rank.current})</span>
                        <span className="tabular">· <b>{u.coins}</b> CX</span>
                        <span className="tabular">· <b>{u.wins}</b> поб.</span>
                        <span className="tabular">· заявок: {u.submissionsCount}</span>
                        <span className="tabular">· голосов: {u.votesCount}</span>
                        {u.trustedJudgeKey && <span className="pill pill--a" style={{ height: 18, fontSize: 9.5 }}>Судья: {u.trustedJudgeKey}</span>}
                      </div>

                      <AnimatePresence>
                        {open && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            style={{ overflow: "hidden", display: "flex", flexDirection: "column", gap: 10, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,0.08)" }}
                          >
                            {/* Role & Judge Key */}
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                              <label className="field">
                                <span className="field-label">Роль</span>
                                <select
                                  className="select"
                                  style={{ minHeight: 40, fontSize: 13 }}
                                  value={u.role}
                                  onChange={(e) => void updateUserRole(u.id, e.target.value as UserRole)}
                                >
                                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                                  ))}
                                </select>
                              </label>
                              <label className="field">
                                <span className="field-label">Ключ судьи</span>
                                <select
                                  className="select"
                                  style={{ minHeight: 40, fontSize: 13 }}
                                  value={u.trustedJudgeKey || ""}
                                  onChange={(e) => void updateUserRole(u.id, undefined, e.target.value || null)}
                                >
                                  <option value="">Нет</option>
                                  <option value="kazumaiq">kazumaiq</option>
                                  <option value="Rxynor">Rxynor</option>
                                  <option value="Narvent">Narvent</option>
                                </select>
                              </label>
                            </div>

                            {/* Grant XP / Coins / Wins */}
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                              <label className="field">
                                <span className="field-label">Δ XP</span>
                                <input className="input tabular" style={{ minHeight: 38, fontSize: 13 }} type="number" value={grantForm.xp} onChange={(e) => setGrantForm((f) => ({ ...f, xp: e.target.value }))} />
                              </label>
                              <label className="field">
                                <span className="field-label">Δ CX Coins</span>
                                <input className="input tabular" style={{ minHeight: 38, fontSize: 13 }} type="number" value={grantForm.coins} onChange={(e) => setGrantForm((f) => ({ ...f, coins: e.target.value }))} />
                              </label>
                              <label className="field">
                                <span className="field-label">Δ Победы</span>
                                <input className="input tabular" style={{ minHeight: 38, fontSize: 13 }} type="number" value={grantForm.wins} onChange={(e) => setGrantForm((f) => ({ ...f, wins: e.target.value }))} />
                              </label>
                            </div>
                            <input
                              className="input"
                              style={{ minHeight: 38, fontSize: 13 }}
                              placeholder="Причина корректировки"
                              value={grantForm.reason}
                              onChange={(e) => setGrantForm((f) => ({ ...f, reason: e.target.value }))}
                            />
                            <div className="row" style={{ gap: 8 }}>
                              <button type="button" className="btn-milky" style={{ flex: 1, minHeight: 38, fontSize: 12.5 }} onClick={() => void submitGrant(u.id)}>
                                <IconCheck size={14} />
                                Применить начисление
                              </button>
                              <Link to={`/u/${u.id}`} className="btn-ghost" style={{ minHeight: 38, padding: "0 12px", fontSize: 12 }}>
                                Профиль
                              </Link>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })
              )}
            </motion.div>
          )}

          {/* ==================== TAB: SUBMISSIONS ==================== */}
          {tab === "submissions" && (
            <motion.div
              key="submissions"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <label className="field">
                <span className="field-label">Событие</span>
                <select
                  className="select"
                  value={selectedSubEventId}
                  onChange={(e) => setSelectedSubEventId(e.target.value)}
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.submissionsCount})
                    </option>
                  ))}
                </select>
              </label>

              {submissions.length === 0 ? (
                <div className="liquid-glass" style={{ borderRadius: 22, padding: 24, textAlign: "center", color: "var(--text-secondary)", fontSize: 13.5 }}>
                  В этом событии пока нет заявок.
                </div>
              ) : (
                submissions.map((s) => (
                  <article key={s.id} className="liquid-glass" style={{ borderRadius: 22, padding: 15, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
                      <div style={{ minWidth: 0 }}>
                        <Link to={`/u/${s.userId}`} style={{ fontSize: 15.5, fontWeight: 800, color: "var(--accent-b)" }}>
                          {s.artistName}
                        </Link>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          {s.genre} {s.contact ? `· ${s.contact}` : ""}
                        </div>
                      </div>
                      <span
                        className={`pill ${s.status === "accepted" ? "pill--ok" : s.status === "rejected" ? "pill--live" : s.status === "needs_revision" ? "pill--warn" : "pill--chrome"}`}
                        style={{ height: 22, fontSize: 10 }}
                      >
                        {SUBMISSION_STATUS_LABELS[s.status]}
                      </span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700 }}>Трек 1: {s.track1Title}</div>
                      {s.track1Status !== "empty" && (
                        <audio controls preload="none" src={`/media/source/${s.id}/1`} style={{ width: "100%", height: 34 }} />
                      )}
                      {s.track1CleanError && (
                        <div className="pill pill--live" style={{ height: "auto", padding: "6px 10px", fontSize: 11 }}>{s.track1CleanError}</div>
                      )}
                      {s.track2Title && (
                        <>
                          <div style={{ fontSize: 12.5, fontWeight: 700 }}>Трек 2: {s.track2Title}</div>
                          {s.track2Status !== "empty" && (
                            <audio controls preload="none" src={`/media/source/${s.id}/2`} style={{ width: "100%", height: 34 }} />
                          )}
                        </>
                      )}
                    </div>

                    <input
                      className="input"
                      style={{ minHeight: 38, fontSize: 13 }}
                      placeholder="Комментарий / причина (видна артисту)"
                      value={subReasons[s.id] ?? s.moderationReason ?? ""}
                      onChange={(e) => setSubReasons((m) => ({ ...m, [s.id]: e.target.value }))}
                    />

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                      <button type="button" className="btn-milky" style={{ minHeight: 36, fontSize: 12, padding: "0 6px" }} onClick={() => void moderateSub(s.id, "accepted")}>
                        Принять
                      </button>
                      <button type="button" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 6px", color: "#FFD078" }} onClick={() => void moderateSub(s.id, "needs_revision")}>
                        На правки
                      </button>
                      <button type="button" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 6px", color: "#FF94B1" }} onClick={() => void moderateSub(s.id, "rejected")}>
                        Отклонить
                      </button>
                    </div>
                  </article>
                ))
              )}
            </motion.div>
          )}

          {/* ==================== TAB: KING ==================== */}
          {tab === "king" && (
            <motion.div
              key="king"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              className="liquid-glass liquid-glass--gold"
              style={{ borderRadius: 24, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div className="row" style={{ gap: 10 }}>
                <IconCrown size={22} style={{ color: "var(--gold)" }} />
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Управление троном</h2>
              </div>

              <label className="field">
                <span className="field-label">Событие King of the Arena</span>
                <select className="select" value={kingEventId} onChange={(e) => setKingEventId(e.target.value)}>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({MODE_LABELS[ev.mode]})
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field-label">Имя чемпиона</span>
                <input className="input" value={kingName} onChange={(e) => setKingName(e.target.value)} placeholder="Например, Kairat" />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
                <label className="field">
                  <span className="field-label">Трек чемпиона</span>
                  <input className="input" value={kingTrack} onChange={(e) => setKingTrack(e.target.value)} placeholder="Название трека" />
                </label>
                <label className="field">
                  <span className="field-label">Защит</span>
                  <input className="input tabular" type="number" min={0} value={kingDefenses} onChange={(e) => setKingDefenses(e.target.value)} />
                </label>
              </div>
              <label className="field">
                <span className="field-label">Запись в историю (опционально)</span>
                <input className="input" value={kingNote} onChange={(e) => setKingNote(e.target.value)} placeholder="Например, Захват трона в эфире" />
              </label>

              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn-milky" style={{ flex: 1 }} onClick={() => void saveKingThrone(false)}>
                  Сохранить чемпиона
                </button>
                <button type="button" className="btn-ghost" style={{ color: "#FF94B1" }} onClick={() => void saveKingThrone(true)}>
                  Освободить
                </button>
              </div>
              <Link to="/king" className="btn-ghost" style={{ width: "100%", minHeight: 38, fontSize: 12.5 }}>
                Открыть страницу трона
              </Link>
            </motion.div>
          )}

          {/* ==================== TAB: DROP ==================== */}
          {tab === "drop" && (
            <motion.div
              key="drop"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <form onSubmit={createReward} className="liquid-glass liquid-glass--gold" style={{ borderRadius: 24, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="row" style={{ gap: 8 }}>
                  <IconGift size={18} style={{ color: "var(--gold)" }} />
                  <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 800 }}>Новая награда DROP</h2>
                </div>
                <input className="input" placeholder="Название награды" value={rwTitle} onChange={(e) => setRwTitle(e.target.value)} required />
                <input className="input" placeholder="Описание" value={rwDesc} onChange={(e) => setRwDesc(e.target.value)} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                  <select className="select" style={{ minHeight: 40, fontSize: 12 }} value={rwCategory} onChange={(e) => setRwCategory(e.target.value as typeof rwCategory)}>
                    <option value="review">Разбор</option>
                    <option value="cover">Обложка</option>
                    <option value="profile">Профиль</option>
                    <option value="badge">Значок</option>
                  </select>
                  <input className="input tabular" style={{ minHeight: 40, fontSize: 13 }} type="number" min={1} placeholder="Цена" value={rwCost} onChange={(e) => setRwCost(e.target.value)} />
                  <input className="input tabular" style={{ minHeight: 40, fontSize: 13 }} type="number" min={0} placeholder="Остаток" value={rwStock} onChange={(e) => setRwStock(e.target.value)} />
                </div>
                <input className="input" style={{ minHeight: 38, fontSize: 13 }} placeholder="Примечание (опционально)" value={rwNote} onChange={(e) => setRwNote(e.target.value)} />
                <button type="submit" className="btn-milky">Добавить в каталог</button>
              </form>

              {/* Catalog */}
              <section className="liquid-glass" style={{ borderRadius: 22, padding: 15 }}>
                <h3 style={{ margin: "0 0 10px", fontSize: 14.5, fontWeight: 800 }}>Каталог ({dropRewards.length})</h3>
                {dropRewards.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Каталог пока пуст.</div>
                ) : (
                  dropRewards.map((rw, idx) => (
                    <div key={rw.id}>
                      {idx > 0 && <div className="editorial-divider" />}
                      <div className="row-between" style={{ padding: "10px 4px", gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{rw.title}</div>
                          <div className="tabular" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                            {rw.cost_coins} CX · остаток: {rw.stock}
                          </div>
                        </div>
                        <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="pill"
                            style={{ height: 26, padding: "0 9px", fontSize: 11 }}
                            onClick={() => void updateReward(rw.id, { stock: rw.stock + 1 })}
                          >
                            +1
                          </button>
                          <button
                            type="button"
                            className={`pill ${rw.available === 1 ? "pill--ok" : "pill--live"}`}
                            style={{ height: 26, padding: "0 10px", fontSize: 11 }}
                            onClick={() => void updateReward(rw.id, { available: rw.available !== 1 })}
                          >
                            {rw.available === 1 ? "Вкл" : "Выкл"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </section>

              {/* Redemptions */}
              <section className="liquid-glass" style={{ borderRadius: 22, padding: 15 }}>
                <h3 style={{ margin: "0 0 10px", fontSize: 14.5, fontWeight: 800 }}>Запросы на получение ({dropRedemptions.length})</h3>
                {dropRedemptions.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Запросов пока нет.</div>
                ) : (
                  dropRedemptions.map((rd, idx) => (
                    <div key={rd.id}>
                      {idx > 0 && <div className="editorial-divider" />}
                      <div style={{ padding: "10px 4px", display: "flex", flexDirection: "column", gap: 8 }}>
                        <div className="row-between">
                          <div style={{ minWidth: 0 }}>
                            <div className="truncate" style={{ fontSize: 13.5, fontWeight: 800 }}>{rd.reward_title}</div>
                            <Link to={`/u/${rd.user_id}`} style={{ fontSize: 12, color: "var(--accent-b)" }}>
                              {rd.display_name}{rd.username ? ` (@${rd.username})` : ""}
                            </Link>
                          </div>
                          <span className="pill pill--gold" style={{ height: 22, fontSize: 10 }}>{rd.cost_coins} CX</span>
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                          {(["requested", "in_progress", "done", "cancelled"] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => void updateRedemption(rd.id, st)}
                              className={`pill ${rd.status === st ? (st === "done" ? "pill--ok" : st === "cancelled" ? "pill--live" : "pill--a") : ""}`}
                              style={{ height: 25, padding: "0 9px", fontSize: 10.5 }}
                            >
                              {REDEMPTION_LABELS[st]}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AppShell>
  );
}
