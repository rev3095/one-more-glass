// 08 게임 시작 — 새 게임은 서버 세션을 만들고(인트로 중 미리 만든 것을 재사용), 이어하기는 복원 결과를 쓴다.
// 세션 ID를 고른 슬롯에 바로 저장한 뒤 게임 화면으로 넘긴다. 실패하면 다시 시도 버튼을 보여 준다.
import { el, loadStyle, mountScreen } from "../shared.mjs";

export const id = "game-start";

async function obtainSession(ctx) {
  if (ctx.data.mode === "resume") return ctx.data.resumeResult;
  return (ctx.data.sessionPromise ?? ctx.prepareSession());
}

export async function run(ctx) {
  loadStyle("entry/steps/08-game-start.css");
  const screen = mountScreen(ctx, "entry-start");
  const message = el("p", { class: "entry-start__message", text: ctx.copy("startConnecting") });
  screen.append(message);

  for (;;) {
    try {
      const result = await obtainSession(ctx);
      if (!result?.sessionId) throw new Error("세션 ID가 없습니다.");
      ctx.saves.writeProgress(ctx.data.slotId, { sessionId: result.sessionId, state: result.state, locale: ctx.locale });
      ctx.track(ctx.data.mode === "resume" ? "session_resumed" : "session_created", {});
      screen.remove();
      return { result };
    } catch (error) {
      ctx.data.sessionPromise = null;
      message.textContent = `${ctx.copy("startFailed")} (${error.message})`;
      await new Promise((resolve) => {
        const retry = el("button", { type: "button", class: "entry-button entry-button--primary", text: ctx.copy("startRetry"), onclick: () => { retry.remove(); resolve(); } });
        screen.append(retry);
      });
      message.textContent = ctx.copy("startConnecting");
    }
  }
}
