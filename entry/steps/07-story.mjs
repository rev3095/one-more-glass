// 07 프롤로그 — 새 게임일 때만. 비주얼 노벨 화면으로 pack.entry.intro의 비트를 차례로 보여 준다.
// 배경·스탠딩은 인게임과 같은 도트 필터(캔버스)로 그린다. 선택지에서 엔딩으로 갈 수 있다.
// 첫 '이어가는' 선택을 고르면 서버 세션을 미리 만든다(대기 시간 숨김). [플레이어명]은 이름으로 바뀐다.
//
// 비트 형식(pack.entry.intro[]):
//   { background, effect?: "slow-pan", transition?: "fade" | "cut",
//     sprite?: { emotion } (없으면 스탠딩을 내린다), speaker?, text, choices? }
// 챕터 타이틀: pack.entry.prologue.chapter { kicker, title }
import { drawPixel, el, loadStyle, localized, mountScreen, sleep } from "../shared.mjs";
import { typeClick, voiceBlip } from "../../runtime/audio.mjs";

export const id = "story";

export function shouldSkip(ctx) {
  return ctx.data.mode === "resume" || ctx.pack.entry.intro.length === 0;
}

const FADE_MS = 420;

function spritePath(pack, emotion) {
  const character = pack.characters[pack.heroine.id];
  const known = character.emotions.includes(emotion) ? emotion : character.defaultEmotion;
  return `${character.spriteDir}/${known}.webp`;
}

async function showChapter(ctx, screen) {
  const chapter = ctx.pack.entry.prologue?.chapter;
  if (!chapter) return;
  const card = el("div", { class: "entry-story__chapter" },
    el("span", { text: localized(chapter.kicker, ctx.locale) }),
    el("strong", { text: localized(chapter.title, ctx.locale) }),
  );
  screen.append(card);
  await sleep(2200);
  card.classList.add("entry-fade-out");
  await sleep(FADE_MS);
  card.remove();
}

export async function run(ctx) {
  loadStyle("entry/steps/07-story.css");
  const { pack, copy } = ctx;
  const screen = mountScreen(ctx, "entry-story");

  const background = el("canvas", { class: "entry-pixel entry-story__bg", width: "1280", height: "720" });
  const sprite = el("canvas", { class: "entry-story__sprite", width: "832", height: "1216", "data-visible": "false" });
  const fade = el("div", { class: "entry-story__fade", "data-on": "true" });
  const name = el("span", { class: "entry-story__name" });
  const line = el("p", { class: "entry-story__line", "aria-live": "polite" });
  const next = el("span", { class: "entry-story__next", "aria-hidden": "true", text: "▼" });
  const autoButton = el("button", { type: "button", "aria-pressed": "false", text: "AUTO" });
  const logButton = el("button", { type: "button", text: "LOG" });
  const skipButton = el("button", { type: "button", text: "SKIP" });
  const windowBox = el("div", { class: "entry-story__window", "data-hidden": "true" },
    name,
    el("div", { class: "entry-story__box" }, line, next),
    el("nav", { class: "entry-story__menu" }, autoButton, logButton, skipButton),
  );
  const choices = el("div", { class: "entry-story__choices", hidden: true });
  const logList = el("ol", { class: "entry-story__log-list" });
  const logPanel = el("div", { class: "entry-story__log", hidden: true },
    el("div", { class: "entry-story__log-panel" },
      el("p", { class: "entry-kicker", text: "BACKLOG" }),
      logList,
      el("button", { type: "button", class: "entry-button", text: copy("storyLogClose"), onclick: () => { logPanel.hidden = true; } }),
    ),
  );
  screen.append(background, sprite, windowBox, choices, fade, logPanel);
  await showChapter(ctx, screen);

  // ── 진행 제어: 클릭/Enter/Space = 다음, AUTO = 자동 진행, SKIP = 프롤로그 건너뛰기 ──
  let skipped = false;
  let auto = false;
  let skipTyping = null;
  let advanceWaiter = null;
  const advance = () => {
    if (!logPanel.hidden || !choices.hidden) return;
    if (skipTyping) return skipTyping();
    advanceWaiter?.();
  };
  screen.addEventListener("click", (event) => {
    if (event.target.closest("button, .entry-story__log")) return;
    advance();
  });
  const onKey = (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      advance();
    }
  };
  addEventListener("keydown", onKey);
  autoButton.addEventListener("click", () => {
    auto = !auto;
    autoButton.setAttribute("aria-pressed", String(auto));
    if (auto && !skipTyping) advanceWaiter?.();
  });
  logButton.addEventListener("click", () => {
    logPanel.hidden = false;
    logList.scrollTop = logList.scrollHeight;
  });
  skipButton.addEventListener("click", () => {
    skipped = true;
    skipTyping?.();
    advanceWaiter?.();
  });

  async function typewrite(text, voice) {
    line.textContent = "";
    let done = false;
    skipTyping = () => { done = true; };
    const glyphs = Array.from(text);
    for (let index = 0; index < glyphs.length && !done; index += 1) {
      line.textContent += glyphs[index];
      if (voice) voiceBlip(voice, glyphs[index], index);
      else typeClick(index);
      await sleep(/[.…?!]/.test(glyphs[index]) ? 140 : pack.presentation.typewriterMs);
    }
    line.textContent = text;
    skipTyping = null;
  }

  function waitForNext(text) {
    return new Promise((resolve) => {
      advanceWaiter = resolve;
      if (auto) setTimeout(() => { if (auto && advanceWaiter === resolve) resolve(); }, Math.max(1800, Array.from(text).length * 70));
    });
  }

  // 배경이 바뀌면 검은 화면으로 페이드했다가 다시 밝힌다(transition: "cut"이면 바로 바꾼다).
  let currentBackground = null;
  let currentEmotion = null;
  async function setScene(beat) {
    const changed = beat.background !== currentBackground;
    const cut = beat.transition === "cut";
    if (changed) {
      if (!cut && currentBackground) {
        windowBox.dataset.hidden = "true";
        fade.dataset.on = "true";
        await sleep(FADE_MS);
      }
      currentBackground = beat.background;
      sprite.dataset.visible = "false";
      currentEmotion = null;
      await drawPixel(background, beat.background, pack);
      background.dataset.effect = "none";
      void background.offsetWidth;
    }
    background.dataset.effect = beat.effect ?? "still";
    fade.dataset.on = "false";
    if (beat.sprite) {
      if (beat.sprite.emotion !== currentEmotion) {
        currentEmotion = beat.sprite.emotion;
        await drawPixel(sprite, spritePath(pack, currentEmotion), pack, { layer: "character", fit: "contain" });
      }
      sprite.dataset.visible = "true";
    } else {
      sprite.dataset.visible = "false";
      currentEmotion = null;
    }
    if (changed && !cut) await sleep(FADE_MS);
    windowBox.dataset.hidden = "false";
  }

  function pushLog(speaker, text) {
    logList.append(el("li", { dataset: { narration: String(!speaker) } }, speaker ? el("b", { text: speaker }) : null, el("span", { text })));
  }

  let outcome = null;
  try {
    for (const beat of pack.entry.intro) {
      if (skipped) break;
      await setScene(beat);
      const speaker = localized(beat.speaker, ctx.locale);
      name.textContent = speaker;
      name.hidden = !speaker;
      windowBox.dataset.narration = String(!speaker);
      next.hidden = true;
      const text = localized(beat.text, ctx.locale).replaceAll("[플레이어명]", ctx.data.profile?.playerName ?? "");
      pushLog(speaker, text);
      await typewrite(text, speaker ? pack.heroine.voice : null);
      if (skipped) break;
      if (beat.choices?.length) {
        const choice = await new Promise((resolve) => {
          choices.replaceChildren(...beat.choices.map((item, index) => el("button", {
            type: "button", class: "entry-story__choice", onclick: () => resolve(item),
          }, el("span", { text: String(index + 1) }), localized(item.label, ctx.locale))));
          choices.hidden = false;
          requestAnimationFrame(() => choices.querySelector("button")?.focus({ preventScroll: true }));
        });
        choices.hidden = true;
        pushLog(ctx.data.profile?.playerName ?? "", localized(choice.label, ctx.locale));
        ctx.track("intro_choice", { index: beat.choices.indexOf(choice) });
        if (choice.ending) {
          outcome = { ending: { id: choice.ending.id, label: localized(choice.ending.label, ctx.locale), description: localized(choice.ending.description, ctx.locale), image: choice.ending.image } };
          break;
        }
        ctx.prepareSession();
        continue;
      }
      next.hidden = false;
      await waitForNext(text);
      advanceWaiter = null;
    }
  } finally {
    removeEventListener("keydown", onKey);
  }
  if (!outcome) ctx.prepareSession();
  ctx.track(skipped ? "intro_skipped" : "intro_completed", {});
  windowBox.dataset.hidden = "true";
  fade.dataset.on = "true";
  await sleep(FADE_MS + 200);
  screen.remove();
  return outcome;
}
