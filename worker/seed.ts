import { signPreviewToken } from "./crypto";
import { generateArtistCoverSvg, synthesizeWav, type SynthTrackPreset } from "./synth";
import { addMinutesIso, nowUtcIso } from "./time";

const DEMO_ARTISTS = [
  {
    id: "usr_art_1",
    tg: "910000101",
    name: "KØRSUN",
    username: "korsun_bi",
    genre: "Dark Trap",
    bio: "Продюсер из Бишкека. Плотный саб и аналоговые синты.",
    roles: ["Битмейкер", "Саунд-дизайнер"],
    accentA: "#923DFF",
    accentB: "#6ADFFF",
    track1: "NIGHT ALATAU",
    track2: "SUB PRESSURE",
    bpm: 138,
    baseHz: 110,
    scale: [0, 3, 5, 7, 10, 12],
    style: "sub" as const,
  },
  {
    id: "usr_art_2",
    tg: "910000102",
    name: "AYDAR.WAV",
    username: "aydarwav",
    genre: "Phonk / Electronic",
    bio: "Ночные дрифт-грувы и хрустящие ударные.",
    roles: ["Продюсер", "Сведение"],
    accentA: "#6ADFFF",
    accentB: "#3D6BFF",
    track1: "CHROME DRIFT",
    track2: "BLUE STATIC",
    bpm: 146,
    baseHz: 130.8,
    scale: [0, 1, 5, 7, 8, 12],
    style: "acid" as const,
  },
  {
    id: "usr_art_3",
    tg: "910000103",
    name: "SORA BI",
    username: "sorabi_music",
    genre: "Future Garage",
    bio: "Атмосферные вокальные текстуры и ломаный бит.",
    roles: ["Вокалист", "Продюсер"],
    accentA: "#B84DFF",
    accentB: "#4AD8FF",
    track1: "GLASS RAIN",
    track2: "ECHO 312",
    bpm: 128,
    baseHz: 146.8,
    scale: [0, 2, 3, 7, 9, 12],
    style: "breaks" as const,
  },
  {
    id: "usr_art_4",
    tg: "910000104",
    name: "TENGIZ 99",
    username: "tengiz99",
    genre: "Synthwave",
    bio: "Ретро-футуризм и ледяные арпеджио.",
    roles: ["Композитор", "Синты"],
    accentA: "#5ECFFF",
    accentB: "#923DFF",
    track1: "NEON STEPPE",
    track2: "ICE HORIZON",
    bpm: 118,
    baseHz: 123.5,
    scale: [0, 4, 7, 11, 14, 12],
    style: "arp" as const,
  },
  {
    id: "usr_art_5",
    tg: "910000105",
    name: "MIRA KOLD",
    username: "mirakold",
    genre: "Alt R&B",
    bio: "Тёмный минимализм и глубокое пространство.",
    roles: ["Вокалист", "Сонграйтер"],
    accentA: "#A855F7",
    accentB: "#7DE3FF",
    track1: "VELVET FOG",
    track2: "AFTER HOURS",
    bpm: 96,
    baseHz: 138.6,
    scale: [0, 3, 5, 7, 10, 14],
    style: "pad" as const,
  },
  {
    id: "usr_art_6",
    tg: "910000106",
    name: "NURALY BEATS",
    username: "nuralybeats",
    genre: "UK Drill",
    bio: "Острые перкуссии и слайды 808.",
    roles: ["Битмейкер", "Аранжировка"],
    accentA: "#7B2FFF",
    accentB: "#3CE8FF",
    track1: "OSH MIDNIGHT",
    track2: "IRON GATE",
    bpm: 142,
    baseHz: 98,
    scale: [0, 2, 3, 6, 7, 10],
    style: "pluck" as const,
  },
  {
    id: "usr_art_7",
    tg: "910000107",
    name: "ZAYN ALTYN",
    username: "zaynalyn",
    genre: "Ambient Bass",
    bio: "Колокольные гармонии и кинематографичный бас.",
    roles: ["Продюсер", "Мастеринг"],
    accentA: "#8A4FFF",
    accentB: "#6ADFFF",
    track1: "SILVER BELLS",
    track2: "ALTITUDE",
    bpm: 124,
    baseHz: 164.8,
    scale: [0, 2, 5, 7, 9, 12],
    style: "bell" as const,
  },
  {
    id: "usr_art_8",
    tg: "910000108",
    name: "VELVET OSH",
    username: "velvetosh",
    genre: "Experimental",
    bio: "Экспериментальная электроника с южными ритмами.",
    roles: ["Саунд-артист", "Диджей"],
    accentA: "#6ADFFF",
    accentB: "#B04CFF",
    track1: "NOCTURNE 08",
    track2: "SUBWAY HUM",
    bpm: 112,
    baseHz: 116.5,
    scale: [0, 3, 6, 8, 10, 12],
    style: "drone" as const,
  },
];

export const DEV_ROLES = [
  { id: "usr_dev_listener", tg: "900000001", name: "Азамат (Слушатель)", username: "azamat_listen", role: "listener", judgeKey: null },
  { id: "usr_art_1", tg: "910000101", name: "KØRSUN", username: "korsun_bi", role: "artist", judgeKey: null },
  { id: "usr_judge_kazumaiq", tg: "900000011", name: "kazumaiq", username: "kazumaiq", role: "judge", judgeKey: "kazumaiq" },
  { id: "usr_judge_rxynor", tg: "900000012", name: "Rxynor", username: "rxynor", role: "judge", judgeKey: "Rxynor" },
  { id: "usr_judge_narvent", tg: "900000013", name: "Narvent", username: "narvent", role: "judge", judgeKey: "Narvent" },
  { id: "usr_dev_host", tg: "900000099", name: "Ведущий эфира", username: "cxrner_host", role: "host", judgeKey: null },
] as const;

export async function runDevSeed(env: Env): Promise<{ ok: true; seeded: string }> {
  const now = nowUtcIso();
  const secret = env.SESSION_SECRET || "local";

  // Achievements catalog
  const achievements = [
    ["ach_first_vote", "Первый голос", "Проголосовал в слепой дуэли CXRNER ARENA", "vote", 40],
    ["ach_first_win", "Победитель пары", "Одержал первую победу на арене", "trophy", 120],
    ["ach_blind_ear", "Тонкий слух", "Послушал обе стороны до конца порога в 3 дуэлях", "vinyl", 80],
    ["ach_founder", "Бишкек 312", "Участник запуска DEMO BATTLE 2027", "spark", 60],
  ] as const;

  for (const [id, title, desc, icon, xp] of achievements) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO achievements (id, title, description, icon_key, xp_reward)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(id, title, desc, icon, xp)
      .run();
  }

  // Dev roles (Listener, Host, Judges kazumaiq / Rxynor / Narvent)
  for (const u of DEV_ROLES) {
    if (u.id === "usr_art_1") continue; // Inserted below with artist details
    const xp = u.role === "host" ? 1850 : u.role === "judge" ? 1240 : 190;
    const coins = u.role === "host" ? 900 : u.role === "judge" ? 420 : 180;
    await env.DB.prepare(
      `INSERT INTO users (id, telegram_id, display_name, username, role, trusted_judge_key, xp, wins, coins, is_seed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, role = excluded.role, trusted_judge_key = excluded.trusted_judge_key, updated_at = excluded.updated_at`
    )
      .bind(u.id, u.tg, u.name, u.username, u.role, u.judgeKey, xp, u.role === "judge" ? 4 : 0, coins, now, now)
      .run();
  }

  // Give dev listener one unseen achievement to demonstrate one-time metallic sheen
  await env.DB.prepare(
    `INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, seen_in_profile, earned_at)
     VALUES ('usr_dev_listener', 'ach_founder', 0, ?)`
  )
    .bind(now)
    .run();

  // Seed events
  const eventTournamentId = "evt_demo_2027";
  const eventBlindId = "evt_blind_daily";
  const eventKingId = "evt_king_arena";
  const eventChallengeId = "evt_challenge_w1";

  await env.DB.prepare(
    `INSERT INTO events (id, slug, title, subtitle, mode, status, starts_at, submissions_deadline_at, max_slots, stages_json, listen_threshold_sec, public_live_percentages, active_match_id, rules, prize, theme, is_seed, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'tournament', 'live', ?, ?, 8, ?, 10, 0, 'm_qf_2', ?, ?, ?, 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, active_match_id = excluded.active_match_id, updated_at = excluded.updated_at`
  )
    .bind(
      eventTournamentId,
      "demo-battle-2027",
      "DEMO BATTLE / 2027",
      "Слепой раунд",
      addMinutesIso(-30),
      addMinutesIso(60 * 48),
      JSON.stringify(["blind_listening", "technical_review", "second_demo", "final"]),
      "Слушай обе стороны минимум по 10 секунд. Каждый судья = 1 голос, большинство зрителей = 2 голоса (максимум 5).",
      "Релиз на CXRNER MUSIC + мастеринг",
      "Бишкекский ночной звук",
      now,
      now
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO events (id, slug, title, subtitle, mode, status, starts_at, submissions_deadline_at, max_slots, listen_threshold_sec, active_match_id, rules, prize, theme, is_seed, created_at, updated_at)
     VALUES (?, 'blind-listening', 'BLIND LISTENING', 'Дежурная дуэль', 'blind_listening', 'live', ?, ?, 2, 8, 'm_blind_1', ?, NULL, 'Ночные демки', 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  )
    .bind(
      eventBlindId,
      addMinutesIso(-15),
      addMinutesIso(60 * 6),
      "Дежурная анонимная пара без ведущего. Итоги раскрываются автоматически по дедлайну.",
      now,
      now
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO events (id, slug, title, subtitle, mode, status, starts_at, submissions_deadline_at, max_slots, listen_threshold_sec, active_match_id, rules, prize, theme, is_seed, created_at, updated_at)
     VALUES (?, 'king-of-arena', 'KING OF THE ARENA', 'Битва за трон', 'king_of_arena', 'live', ?, ?, 8, 8, 'm_king_1', ?, 'Золотой статус чемпиона', 'Удержание трона', 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  )
    .bind(
      eventKingId,
      addMinutesIso(-60),
      addMinutesIso(60 * 12),
      "В ничьей трон остаётся у действующего чемпиона.",
      now,
      now
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO events (id, slug, title, subtitle, mode, status, starts_at, submissions_deadline_at, max_slots, listen_threshold_sec, rules, prize, theme, is_seed, created_at, updated_at)
     VALUES (?, 'producer-challenge', 'PRODUCER CHALLENGE', 'Челлендж недели', 'producer_challenge', 'submissions_open', ?, ?, 32, 8, ?, 'Разбор от kazumaiq + CX Coins', 'Собери трек из 3 звуков ночного города', 1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  )
    .bind(
      eventChallengeId,
      addMinutesIso(-60 * 24),
      addMinutesIso(60 * 72),
      "Один трек до 60 сек. Приём до конца недели по Asia/Bishkek.",
      now,
      now
    )
    .run();

  // Seed 8 artists, clean WAV audio previews, and SVG covers into private R2
  const subIds: string[] = [];
  for (let i = 0; i < DEMO_ARTISTS.length; i++) {
    const a = DEMO_ARTISTS[i]!;
    const subId = `sub_demo_${i + 1}`;
    subIds.push(subId);

    const coverKey = `covers/seed_${i + 1}.svg`;
    const coverSvg = generateArtistCoverSvg(a.name, a.accentA, a.accentB, i);
    await env.MEDIA.put(coverKey, coverSvg, { httpMetadata: { contentType: "image/svg+xml; charset=utf-8" } });

    const preset1: SynthTrackPreset = {
      key: `previews/seed_${i + 1}_t1.wav`,
      title: a.track1,
      bpm: a.bpm,
      baseHz: a.baseHz,
      scaleSemitones: a.scale,
      durationSec: 12,
      waveStyle: a.style,
    };
    const preset2: SynthTrackPreset = {
      key: `previews/seed_${i + 1}_t2.wav`,
      title: a.track2,
      bpm: a.bpm + 6,
      baseHz: a.baseHz * 1.12,
      scaleSemitones: [...a.scale].reverse(),
      durationSec: 12,
      waveStyle: i % 2 === 0 ? "arp" : "breaks",
    };

    const wav1 = synthesizeWav(preset1, 12000);
    const wav2 = synthesizeWav(preset2, 12000);

    await env.MEDIA.put(preset1.key, wav1.wavBytes, { httpMetadata: { contentType: "audio/wav" } });
    await env.MEDIA.put(preset2.key, wav2.wavBytes, { httpMetadata: { contentType: "audio/wav" } });
    await env.MEDIA.put(`sources/seed_${i + 1}_t1.wav`, wav1.wavBytes, { httpMetadata: { contentType: "audio/wav" } });

    await env.DB.prepare(
      `INSERT INTO users (id, telegram_id, display_name, username, role, avatar_url, bio, genres_json, roles_json, collab_open, contact_handle, xp, wins, coins, is_seed, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'artist', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, updated_at = excluded.updated_at`
    )
      .bind(
        a.id,
        a.tg,
        a.name,
        a.username,
        `/media/cover/seed_${i + 1}.svg`,
        a.bio,
        JSON.stringify([a.genre]),
        JSON.stringify(a.roles),
        i % 2 === 0 ? 1 : 0,
        `@${a.username}`,
        450 + (8 - i) * 140,
        Math.max(1, 5 - Math.floor(i / 2)),
        240 + i * 30,
        now,
        now
      )
      .run();

    await env.DB.prepare(
      `INSERT INTO submissions (
        id, event_id, user_id, artist_name, contact, genre, cover_key,
        track1_title, track1_source_key, track1_source_mime, track1_source_size, track1_preview_key, track1_peaks_json, track1_duration_sec, track1_start_sec, track1_end_sec, track1_status,
        track2_title, track2_preview_key, track2_peaks_json, track2_duration_sec, track2_start_sec, track2_end_sec, track2_status,
        rights_confirmed, broadcast_confirmed, status, is_seed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'audio/wav', ?, ?, ?, ?, 0, 12, 'clean', ?, ?, ?, ?, 0, 12, 'clean', 1, 1, 'accepted', 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = 'accepted', track1_status = 'clean', track2_status = 'clean', updated_at = excluded.updated_at`
    )
      .bind(
        subId,
        eventTournamentId,
        a.id,
        a.name,
        `@${a.username}`,
        a.genre,
        coverKey,
        a.track1,
        `sources/seed_${i + 1}_t1.wav`,
        wav1.wavBytes.byteLength,
        preset1.key,
        JSON.stringify(wav1.peaks),
        wav1.durationSec,
        a.track2,
        preset2.key,
        JSON.stringify(wav2.peaks),
        wav2.durationSec,
        now,
        now
      )
      .run();
  }

  // Bracket matches (QF 1–4 → SF 1–2 → Final)
  const scoreQf1 = {
    audienceA: 64,
    audienceB: 118,
    audiencePctA: 35,
    audiencePctB: 65,
    audiencePointsA: 0,
    audiencePointsB: 2,
    judgePointsA: 1,
    judgePointsB: 2,
    totalA: 1,
    totalB: 4,
    judgesVoted: [
      { judgeName: "kazumaiq", side: "B" },
      { judgeName: "Rxynor", side: "B" },
      { judgeName: "Narvent", side: "A" },
    ],
    judgesTotal: 3,
    maxPoints: 5,
  };

  const bracketMatches = [
    { id: "m_final", round: 3, label: "Финал", pair: 1, stage: "final", status: "scheduled", scene: "waiting", a: null, b: null, next: null, slot: null, winner: null, winnerSub: null, score: null },
    { id: "m_sf_1", round: 2, label: "1/2 финала", pair: 1, stage: "second_demo", status: "scheduled", scene: "waiting", a: "sub_demo_2", b: null, next: "m_final", slot: "A", winner: null, winnerSub: null, score: null },
    { id: "m_sf_2", round: 2, label: "1/2 финала", pair: 2, stage: "second_demo", status: "scheduled", scene: "waiting", a: null, b: null, next: "m_final", slot: "B", winner: null, winnerSub: null, score: null },
    { id: "m_qf_1", round: 1, label: "1/4 финала", pair: 1, stage: "blind_listening", status: "revealed", scene: "reveal", a: "sub_demo_1", b: "sub_demo_2", next: "m_sf_1", slot: "A", winner: "B", winnerSub: "sub_demo_2", score: JSON.stringify(scoreQf1) },
    { id: "m_qf_2", round: 1, label: "1/4 финала", pair: 2, stage: "blind_listening", status: "voting", scene: "voting", a: "sub_demo_3", b: "sub_demo_4", next: "m_sf_1", slot: "B", winner: null, winnerSub: null, score: null },
    { id: "m_qf_3", round: 1, label: "1/4 финала", pair: 3, stage: "blind_listening", status: "scheduled", scene: "waiting", a: "sub_demo_5", b: "sub_demo_6", next: "m_sf_2", slot: "A", winner: null, winnerSub: null, score: null },
    { id: "m_qf_4", round: 1, label: "1/4 финала", pair: 4, stage: "blind_listening", status: "scheduled", scene: "waiting", a: "sub_demo_7", b: "sub_demo_8", next: "m_sf_2", slot: "B", winner: null, winnerSub: null, score: null },
  ] as const;

  for (const m of bracketMatches) {
    const tokA = await signPreviewToken(m.id, "A", secret);
    const tokB = await signPreviewToken(m.id, "B", secret);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO matches (
        id, event_id, stage, round_number, round_label, pair_number, status, scene,
        voting_round, voting_closes_at, listen_threshold_sec, public_live_percentages,
        sub_a_id, track_a_num, sub_b_id, track_b_num, preview_a_token, preview_b_token,
        winner_side, winner_sub_id, win_reason, score_json, next_match_id, next_match_slot,
        is_seed, published_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 10, 0, ?, 1, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    )
      .bind(
        m.id,
        eventTournamentId,
        m.stage,
        m.round,
        m.label,
        m.pair,
        m.status,
        m.scene,
        m.status === "voting" ? addMinutesIso(12) : null,
        m.a,
        m.b,
        tokA,
        tokB,
        m.winner,
        m.winnerSub,
        m.winner ? "Победа по итогам голосования" : null,
        m.score,
        m.next,
        m.slot,
        m.status === "revealed" ? now : null,
        now,
        now
      )
      .run();
  }

  // Blind Listening daily duel
  await env.DB.prepare(
    `INSERT OR IGNORE INTO matches (
      id, event_id, stage, round_number, round_label, pair_number, status, scene,
      voting_round, voting_closes_at, listen_threshold_sec, public_live_percentages,
      sub_a_id, track_a_num, sub_b_id, track_b_num, preview_a_token, preview_b_token,
      is_seed, created_at, updated_at
    ) VALUES ('m_blind_1', ?, 'blind_listening', 1, 'Дуэль дня', 1, 'voting', 'voting', 1, ?, 8, 0, 'sub_demo_5', 2, 'sub_demo_7', 2, ?, ?, 1, ?, ?)`
  )
    .bind(
      eventBlindId,
      addMinutesIso(360),
      await signPreviewToken("m_blind_1", "A", secret),
      await signPreviewToken("m_blind_1", "B", secret),
      now,
      now
    )
    .run();

  // King of the Arena match & throne
  await env.DB.prepare(
    `INSERT OR IGNORE INTO matches (
      id, event_id, stage, round_number, round_label, pair_number, status, scene,
      voting_round, voting_closes_at, listen_threshold_sec, public_live_percentages,
      sub_a_id, track_a_num, sub_b_id, track_b_num, preview_a_token, preview_b_token,
      is_seed, created_at, updated_at
    ) VALUES ('m_king_1', ?, 'blind_listening', 1, 'Защита трона', 1, 'voting', 'voting', 1, ?, 8, 0, 'sub_demo_2', 1, 'sub_demo_6', 1, ?, ?, 1, ?, ?)`
  )
    .bind(
      eventKingId,
      addMinutesIso(720),
      await signPreviewToken("m_king_1", "A", secret),
      await signPreviewToken("m_king_1", "B", secret),
      now,
      now
    )
    .run();

  await env.DB.prepare(
    `INSERT OR IGNORE INTO king_throne (id, event_id, champion_sub_id, champion_name, champion_track, champion_cover_key, defenses, current_match_id, next_defense_at, updated_at)
     VALUES ('throne_1', ?, 'sub_demo_2', 'AYDAR.WAV', 'CHROME DRIFT', 'covers/seed_2.svg', 3, 'm_king_1', ?, ?)`
  )
    .bind(eventKingId, addMinutesIso(720), now)
    .run();

  await env.DB.prepare(
    `INSERT OR IGNORE INTO king_history (id, event_id, champion_name, challenger_name, result, defenses_after, created_at)
     VALUES ('kh_1', ?, 'AYDAR.WAV', 'TENGIZ 99', 'Трон защищён', 3, ?),
            ('kh_2', ?, 'KØRSUN', 'AYDAR.WAV', 'Новый чемпион: AYDAR.WAV', 0, ?)`
  )
    .bind(eventKingId, addMinutesIso(-180), eventKingId, addMinutesIso(-60 * 26))
    .run();

  // DROP rewards catalog
  const rewards = [
    ["drop_review", "Разбор демки от жюри", "Короткий аудио- или текстовый разбор трека от команды лейбла.", "review", 120, 8],
    ["drop_cover", "Кастомная обложка", "Дизайн обложки в визуальном стиле CXRNER MUSIC.", "cover", 200, 5],
    ["drop_frame", "Хромированная рамка профиля", "Визуальное оформление кольца уровня в профиле арены.", "profile", 90, 25],
    ["drop_badge", "Значок «Ранний сезон»", "Коллекционный металлический значок в профиле.", "badge", 60, 50],
  ] as const;

  for (const [id, title, desc, cat, cost, stock] of rewards) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO drop_rewards (id, title, description, category, cost_coins, stock, available, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 'Выдача подтверждается ведущим вручную. Без покупки и вывода средств.', ?)`
    )
      .bind(id, title, desc, cat, cost, stock, now)
      .run();
  }

  return { ok: true, seeded: "DEMO BATTLE / 2027 (8 артистов, 3 судьи, режимы, DROP)" };
}
