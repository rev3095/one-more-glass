// 브라우저 저장: 사진첩, 옵션, 개발자 설정. (세이브 슬롯은 entry/save-store.mjs, 약관 동의는 entry/steps/03-privacy.mjs) 저장소가 막힌 브라우저에서도 게임은 돌아가야 하므로 모두 try/catch.

const PREFIX = "tq-vn:";

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // 저장 불가 환경에서는 조용히 무시한다.
  }
}

export const collection = {
  unlocked: () => new Set(read("collection", [])),
  unlockNext(items) {
    const unlocked = read("collection", []);
    const next = items.find((item) => !unlocked.includes(item.id));
    if (!next) return null;
    write("collection", [...unlocked, next.id]);
    return next;
  },
  unlockAll(items) { write("collection", items.map((item) => item.id)); },
  reset() { write("collection", []); },
};

export const options = {
  get: () => ({ master: 80, sfx: 80, pixel: "on", assist: "on", ...read("options", {}) }),
  set: (value) => write("options", value),
};

export const devSettings = {
  get: (defaults) => ({ ...defaults, ...read("dev", {}) }),
  set: (value) => write("dev", value),
};
