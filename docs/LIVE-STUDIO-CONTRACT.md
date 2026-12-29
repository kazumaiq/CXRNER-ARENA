# Контракт интеграции CXRNER LIVE STUDIO (v1.0)

> Статус: реализован **тестовый адаптер** (`/api/live-studio/test-adapter/snapshot`).
> Реальный внешний API CXRNER LIVE STUDIO **не подключён** и требует проверки на живом сервисе с токеном.

## Формат события (`LiveStudioContractV1`)

```json
{
  "schemaVersion": "1.0",
  "eventId": "evt_demo_2027",
  "stateVersion": 14,
  "serverTimeMs": 1798512000000,
  "scene": "voting",
  "activeMatchId": "m_qf_2",
  "pairLabel": "Пара 02 из 04",
  "status": "voting",
  "votingClosesAt": "2026-12-29T04:30:00.000Z",
  "qrUrl": "https://arena.example/match/m_qf_2",
  "stageAudio": {
    "playing": false,
    "side": "A",
    "positionSec": 0
  },
  "winnerSide": null,
  "revealedNames": {
    "a": null,
    "b": null
  },
  "isRehearsal": false
}
```

## Гарантии анонимности
- Поля `revealedNames.a` и `revealedNames.b` гарантированно равны `null`, пока `status !== "revealed"`.
- Поле `stateVersion` монотонно растёт на каждое изменение состояния комнаты Durable Object.
- Поле `isRehearsal: true` запрещает внешнему пульту менять эфирные оверлеи, рассылки и результаты.

## Маршруты тестового адаптера
- `GET /api/live-studio/test-adapter/contract` — схема и статус подключения (`connectedToExternalStudio: false`).
- `POST /api/live-studio/test-adapter/snapshot` — проверка приёма снимка состояния (только для `host`/`admin`).
