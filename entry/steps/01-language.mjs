// 01 언어 선택 — 브라우저 세션마다 처음 한 번만 묻는다. (pack.entry.languages, entry.language)
import { LOCALE_KEY, LOCALE_SESSION_KEY, el, loadStyle, mountScreen, sleep, storageGet, storageSet } from "../shared.mjs";
import { setImage } from "../../runtime/assets.mjs";

export const id = "language";

export function shouldSkip(ctx) {
  if (ctx.pack.entry.languages.length < 2) return true;
  return storageGet(sessionStorage, LOCALE_SESSION_KEY) === "confirmed";
}

export async function run(ctx) {
  loadStyle("entry/steps/01-language.css");
  const config = ctx.pack.entry.language;
  const screen = mountScreen(ctx, "entry-language");
  const background = el("img", { class: "entry-language__bg", alt: "" });
  setImage(background, config.background);

  const chosen = new Promise((resolve) => {
    const buttons = ctx.pack.entry.languages.map((language) => el("button", {
      type: "button", class: "entry-language__choice", lang: language.id.slice(0, 2),
      onclick: () => resolve(language.id),
    }, el("strong", { text: language.native }), el("small", { text: language.latin })));
    screen.append(background, el("div", { class: "entry-panel entry-language__panel" },
      el("span", { class: "entry-kicker", text: config.eyebrow }),
      el("h1", { text: "LANGUAGE" }),
      el("p", { text: config.prompt }),
      el("div", { class: "entry-language__choices" }, buttons),
    ));
    requestAnimationFrame(() => buttons[0]?.focus({ preventScroll: true }));
  });

  const locale = await chosen;
  storageSet(localStorage, LOCALE_KEY, locale);
  storageSet(sessionStorage, LOCALE_SESSION_KEY, "confirmed");
  ctx.setLocale(locale);
  ctx.track("language_selected", { index: ctx.pack.entry.languages.findIndex((item) => item.id === locale) });
  screen.classList.add("entry-fade-out");
  await sleep(420);
  screen.remove();
}
