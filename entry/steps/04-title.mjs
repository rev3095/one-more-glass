// 04 타이틀 — (선택) 제작자 크레딧 → 도트 필터 키 비주얼·제목·패치노트·언어 전환·AI 버튼 → "클릭하여 시작". (entry.title)
import { LOCALE_KEY, el, loadStyle, localized, mountScreen, pixelBackdrop, sleep, storageSet } from "../shared.mjs";
import { unlockAudio } from "../../runtime/audio.mjs";
import { openPrivacy } from "./03-privacy.mjs";

export const id = "title";

async function showCredit(ctx, config) {
  const text = localized(config.creditText, ctx.locale);
  if (!text || !config.creditHoldMs) return;
  const credit = mountScreen(ctx, "entry-title-credit");
  credit.append(el("p", { text }));
  await sleep(config.creditHoldMs);
  credit.classList.add("entry-fade-out");
  await sleep(420);
  credit.remove();
}

export async function run(ctx) {
  loadStyle("entry/steps/04-title.css");
  const { pack, copy } = ctx;
  const config = pack.entry.title;
  await showCredit(ctx, config);

  const screen = mountScreen(ctx, "entry-title");
  const background = pixelBackdrop(pack, config.background, "entry-title__bg");

  const languageNav = pack.entry.languages.length > 1 ? el("nav", { class: "entry-title__language", "aria-label": "LANGUAGE" },
    el("span", { text: "LANGUAGE" }),
    pack.entry.languages.map((language) => el("button", {
      type: "button", lang: language.id.slice(0, 2), "aria-pressed": String(language.id === ctx.locale),
      onclick: (event) => {
        event.stopPropagation();
        if (language.id === ctx.locale) return;
        storageSet(localStorage, LOCALE_KEY, language.id);
        location.reload();
      },
    }, language.native)),
  ) : null;

  const privacyButton = el("button", { type: "button", class: "entry-title__privacy", text: copy("titlePrivacy") });
  privacyButton.addEventListener("click", async (event) => {
    event.stopPropagation();
    await openPrivacy(ctx, { mode: "settings" });
  });

  const patch = config.patchNote ? el("aside", { class: "entry-title__patch" },
    el("header", {}, el("span", { text: "UPDATE" }), el("strong", { text: config.patchNote.version })),
    el("ul", {}, localized(config.patchNote.items, ctx.locale).map((line) => el("li", { text: line }))),
  ) : null;

  const prompt = el("span", { class: "entry-title__prompt", text: copy("titleStart") });
  const start = el("button", { type: "button", class: "entry-title__start", "aria-label": copy("titleStart") }, prompt);
  screen.append(
    background,
    el("div", { class: "entry-title__shade", "aria-hidden": "true" }),
    el("header", { class: "entry-title__logo" },
      el("span", { class: "entry-title__eyebrow", text: config.eyebrow }),
      el("h1", { text: localized(pack.meta.title, ctx.locale) }),
    ),
    start,
    languageNav,
    privacyButton,
    patch,
  );
  requestAnimationFrame(() => start.focus({ preventScroll: true }));
  await new Promise((resolve) => start.addEventListener("click", resolve, { once: true }));
  unlockAudio();
  ctx.track("title_started", {});
  screen.classList.add("entry-fade-out");
  await sleep(420);
  screen.remove();
}
