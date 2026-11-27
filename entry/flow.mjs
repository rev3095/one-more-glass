// 진입 흐름 지휘자. pack.json의 entry.flow 배열 순서대로 단계를 실행한다.
// 단계 추가: steps/에 파일을 만들고 아래 STEPS에 한 줄 등록 → entry.flow에 id를 넣는다.
import { createCopy, readLocale, sleep } from "./shared.mjs";
import { createSaveStore } from "./save-store.mjs";
import * as language from "./steps/01-language.mjs";
import * as loading from "./steps/02-loading.mjs";
import * as privacy from "./steps/03-privacy.mjs";
import * as title from "./steps/04-title.mjs";
import * as saveSlot from "./steps/05-save-slot.mjs";
import * as profile from "./steps/06-profile.mjs";
import * as story from "./steps/07-story.mjs";
import * as gameStart from "./steps/08-game-start.mjs";

export const STEPS = Object.freeze({
  [language.id]: language,
  [loading.id]: loading,
  [privacy.id]: privacy,
  [title.id]: title,
  [saveSlot.id]: saveSlot,
  [profile.id]: profile,
  [story.id]: story,
  [gameStart.id]: gameStart,
});

/**
 * 반환값:
 *   { kind: "game", result, slotId, locale, mode }   게임 화면으로(mode "new"면 게임 화면에서 조작법 튜토리얼부터)
 *   { kind: "ending", ending, locale }         인트로 선택지에서 바로 엔딩
 */
export async function runEntryFlow({ pack, layer, transport, track = () => {} }) {
  const ctx = {
    pack,
    layer,
    transport,
    track,
    sleep,
    locale: readLocale(pack),
    copy: null,
    saves: createSaveStore(pack.id, { count: pack.entry.saveSlots?.count }),
    // 단계끼리 주고받는 값: slotId, mode("new"|"resume"), resumeResult, profile, sessionPromise, ending ...
    data: {},
    setLocale(locale) {
      ctx.locale = locale;
      ctx.copy = createCopy(pack, locale);
      document.documentElement.lang = locale.slice(0, 2);
    },
    // 인트로가 진행되는 동안 서버 세션을 미리 만든다(친구 게임과 같음).
    prepareSession() {
      if (ctx.data.mode === "resume" || ctx.data.sessionPromise || !ctx.data.profile) return ctx.data.sessionPromise;
      ctx.data.sessionPromise = transport.createSession({ ...ctx.data.profile, locale: ctx.locale }).catch((error) => {
        ctx.data.sessionPromise = null;
        throw error;
      });
      ctx.data.sessionPromise.catch(() => {});
      return ctx.data.sessionPromise;
    },
  };
  ctx.setLocale(ctx.locale);

  for (let index = 0; index < pack.entry.flow.length; index += 1) {
    const stepId = pack.entry.flow[index];
    const step = STEPS[stepId];
    if (!step) throw new Error(`entry.flow에 알 수 없는 단계가 있습니다: ${stepId}`);
    if (step.shouldSkip?.(ctx)) continue;
    layer.dataset.step = stepId;
    track("entry_step", { index });
    const outcome = await step.run(ctx);
    // 단계가 { goto: "단계id" }를 돌려주면 그 단계부터 다시 시작한다(예: 이름 입력에서 뒤로 가기).
    if (outcome?.goto) {
      const target = pack.entry.flow.indexOf(outcome.goto);
      if (target >= 0) index = target - 1;
      continue;
    }
    if (outcome?.ending) return { kind: "ending", ending: outcome.ending, locale: ctx.locale };
    if (outcome?.result) return { kind: "game", result: outcome.result, slotId: ctx.data.slotId, locale: ctx.locale, mode: ctx.data.mode };
  }
  throw new Error("entry.flow 마지막에 game-start 단계가 필요합니다.");
}
