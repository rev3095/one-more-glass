// 링크(claude.ai 아티팩트) 버전의 transport — public/runtime/transport.mjs 자리에 들어간다.
// HTTP 대신 같은 게임 서버 코드(server/director.mjs: 규칙 엔진·판정·대사)를 페이지 안에서 바로 부른다.
// 원래 transport는 runtime/transport-http.mjs로 함께 실려, 응답 검증(normalizeResult)을 그대로 쓴다.
import { RuntimeError, normalizeResult } from "./transport-http.mjs";
import { createSession, resumeSession, runTurn } from "../server/director.mjs";
import { takeNotice, warmup as warmupClaude } from "../server/llm.mjs";

// 서버 코드가 기본값으로 읽는 process.env 자리(브라우저에는 없다). 개발자 액션(dev-win)은 꺼 둔다.
globalThis.process ??= { env: { NODE_ENV: "production" } };
const ENV = Object.freeze({});

async function call(run) {
  try {
    const raw = await run();
    const notice = takeNotice();
    return normalizeResult(notice ? { ...raw, notice } : raw);
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError(error?.status ?? 500, error?.code ?? "internal_error", error?.message ?? "게임 처리 중 오류가 났습니다.");
  }
}

export function createTransport() {
  return {
    warmup: async () => {
      warmupClaude();
      return null;
    },
    createSession: (profile) => call(() => createSession({ profile }, { env: ENV })),
    resumeSession: (sessionId) => call(() => resumeSession({ sessionId }, { env: ENV })),
    sendTurn: (sessionId, input) => call(() => runTurn({ sessionId, input }, { env: ENV })),
  };
}

export { RuntimeError, normalizeResult };
