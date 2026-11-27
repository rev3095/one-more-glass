// 서버 API 호출. 응답은 { sessionId, beats[], state, events[], ending } 형태여야 한다.

export class RuntimeError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function postJson(url, payload, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new RuntimeError(response.status, body?.error?.code ?? "http_error", body?.error?.message ?? `서버 요청 실패 (${response.status})`);
    }
    return body;
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    if (controller.signal.aborted) throw new RuntimeError(504, "timeout", "서버 응답 시간이 초과되었습니다.");
    throw new RuntimeError(503, "unavailable", "게임 서버에 연결할 수 없습니다.");
  } finally {
    clearTimeout(timer);
  }
}

// 응답 검증: 대사는 문자열, 표정은 문자열, 상태는 객체여야 한다.
export function normalizeResult(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.sessionId !== "string") {
    throw new RuntimeError(502, "invalid_response", "서버 응답 형식이 올바르지 않습니다.");
  }
  const beats = Array.isArray(raw.beats) ? raw.beats : [];
  return {
    sessionId: raw.sessionId,
    beats: beats.slice(0, 24).filter((beat) => typeof beat?.text === "string" && beat.text.trim()).map((beat) => ({
      speaker: beat.speaker === "protagonist" ? "protagonist" : String(beat.characterId ?? "seojin"),
      characterId: String(beat.characterId ?? "seojin"),
      text: beat.text.trim().slice(0, 1000),
      emotion: typeof beat.emotion === "string" ? beat.emotion : "neutral",
      dialogueStyle: beat.dialogueStyle === "subtitle" ? "subtitle" : "bubble",
    })),
    state: raw.state && typeof raw.state === "object" ? raw.state : null,
    events: Array.isArray(raw.events) ? raw.events.filter((event) => typeof event?.type === "string") : [],
    ending: raw.ending && typeof raw.ending === "object" ? raw.ending : null,
    assist: raw.assist && typeof raw.assist === "object" ? raw.assist : null,
    notice: typeof raw.notice === "string" ? raw.notice : null,
  };
}

export function createTransport(config) {
  const timeout = config.timeoutMs ?? 40_000;
  return {
    warmup: () => postJson(config.turnEndpoint, { type: "warmup" }, 15_000).catch(() => null),
    createSession: async (profile) => normalizeResult(await postJson(config.sessionEndpoint, { profile }, timeout)),
    resumeSession: async (sessionId) => normalizeResult(await postJson(config.sessionEndpoint, { resumeSessionId: sessionId }, timeout)),
    sendTurn: async (sessionId, input) => normalizeResult(await postJson(config.turnEndpoint, { sessionId, input }, timeout)),
  };
}
