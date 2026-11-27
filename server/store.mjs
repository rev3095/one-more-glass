// 링크(claude.ai 아티팩트) 버전의 세션 저장소 — server/store.mjs 자리에 들어간다.
// 서버가 없으므로 게임 세션을 보는 사람의 브라우저(localStorage)에 둔다. 저장이 막힌 브라우저에서는 이 탭의 메모리.
const PREFIX = "tq-vn:session:";
const INDEX_KEY = "tq-vn:sessions";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 12; // 세이브 슬롯(3)보다 넉넉히. 넘치면 오래된 세션부터 지운다.

const memory = new Map();
const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
};
const remove = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    memory.delete(key);
  }
};

function readIndex() {
  try {
    const list = JSON.parse(read(INDEX_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const store = {
  kind: "browser",
  async load(id) {
    try {
      const entry = JSON.parse(read(PREFIX + id) ?? "null");
      if (!entry || entry.expiresAt < Date.now()) return null;
      return entry.value;
    } catch {
      return null;
    }
  },
  async save(id, value) {
    write(PREFIX + id, JSON.stringify({ value, expiresAt: Date.now() + SESSION_TTL_MS }));
    const index = [...readIndex().filter((item) => item !== id), id];
    for (const old of index.splice(0, Math.max(0, index.length - MAX_SESSIONS))) remove(PREFIX + old);
    write(INDEX_KEY, JSON.stringify(index));
  },
};

export function getStore() {
  return store;
}
