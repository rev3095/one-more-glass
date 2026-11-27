// 세이브 데이터 저장소 (친구 게임과 같은 방식).
// 브라우저(localStorage)에는 '서버 세션 ID + 진행 요약'만 저장하고, 실제 게임 상태는 서버 세션에 있다.
// 형식: { version: 1, activeSlotId, slots: [record | null, ...] }

export const SAVE_SLOT_COUNT = 3;
export const SAVE_VERSION = 1;

const keyFor = (gameId) => `${gameId}:save-slots:v${SAVE_VERSION}`;
const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : fallback);
const validSlot = (value, count) => {
  const id = Math.trunc(Number(value));
  return id >= 1 && id <= count ? id : 0;
};

function cleanRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sessionId = String(raw.sessionId ?? "").trim();
  if (!/^[a-f0-9-]{20,80}$/i.test(sessionId)) return null;
  return {
    sessionId,
    playerName: String(raw.playerName ?? "").trim().slice(0, 20) || "당신",
    locale: String(raw.locale ?? "ko-KR"),
    phase: String(raw.phase ?? "playing").slice(0, 40),
    round: Math.max(1, int(raw.round, 1)),
    totalRounds: Math.max(1, int(raw.totalRounds, 5)),
    questionsUsed: int(raw.questionsUsed),
    maxQuestions: Math.max(1, int(raw.maxQuestions, 20)),
    playerScore: int(raw.playerScore),
    heroineScore: int(raw.heroineScore),
    playerDrinks: int(raw.playerDrinks),
    heroineDrinks: int(raw.heroineDrinks),
    affection: Math.min(3, Math.max(1, int(raw.affection, 1))),
    endingId: String(raw.endingId ?? "").slice(0, 64),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
  };
}

export function createSaveStore(gameId, { count = SAVE_SLOT_COUNT, storage = globalThis.localStorage } = {}) {
  const empty = () => ({ version: SAVE_VERSION, activeSlotId: 0, slots: Array(count).fill(null) });

  function read() {
    try {
      const parsed = JSON.parse(storage.getItem(keyFor(gameId)) ?? "null");
      if (!parsed || typeof parsed !== "object") return empty();
      const slots = Array.isArray(parsed.slots) ? parsed.slots : [];
      return {
        version: SAVE_VERSION,
        activeSlotId: validSlot(parsed.activeSlotId, count),
        slots: Array.from({ length: count }, (_, index) => cleanRecord(slots[index])),
      };
    } catch {
      return empty();
    }
  }

  function write(store) {
    try {
      storage.setItem(keyFor(gameId), JSON.stringify(store));
      return true;
    } catch {
      return false;
    }
  }

  return {
    count,
    list: () => read(),
    setActive(slotId) {
      const store = read();
      store.activeSlotId = validSlot(slotId, count);
      write(store);
    },
    clear(slotId) {
      const id = validSlot(slotId, count);
      if (!id) return;
      const store = read();
      store.slots[id - 1] = null;
      if (store.activeSlotId === id) store.activeSlotId = 0;
      write(store);
    },
    // 턴이 끝날 때마다 호출: 서버 상태에서 요약만 뽑아 저장한다.
    writeProgress(slotId, { sessionId, state, locale }) {
      const id = validSlot(slotId, count);
      if (!id || !state) return null;
      const store = read();
      const current = store.slots[id - 1];
      const now = new Date().toISOString();
      const record = cleanRecord({
        sessionId,
        locale,
        playerName: state.playerName,
        phase: state.phase,
        round: state.round,
        totalRounds: state.totalRounds,
        questionsUsed: state.questionsUsed,
        maxQuestions: state.maxQuestions,
        playerScore: state.playerScore,
        heroineScore: state.heroineScore,
        playerDrinks: state.playerDrinks,
        heroineDrinks: state.heroineDrinks,
        affection: state.affection,
        endingId: state.endingId ?? "",
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
      });
      store.slots[id - 1] = record;
      store.activeSlotId = id;
      write(store);
      return record;
    },
  };
}
