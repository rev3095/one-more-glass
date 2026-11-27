// 진입 흐름 공용 도구: 문구(다국어), DOM 생성, 단계별 CSS 로드, 대기, 도트 필터 배경.
// 각 단계 모듈(steps/0N-*.mjs)은 이 파일만 가져다 쓰고, 서로를 직접 부르지 않는다.
import { loadImage } from "../runtime/assets.mjs";
import { renderPixelFilter } from "../runtime/pixel-filter.mjs";
import { devSettings, options } from "../runtime/storage.mjs";

// 기본 언어는 한국어. 타이틀의 LANGUAGE 버튼으로 바꾼 경우에만 저장된다(v2: 예전 테스트에서 남은 언어 설정은 무시).
export const LOCALE_KEY = "tq-vn:locale:v2";
export const LOCALE_SESSION_KEY = "tq-vn:language-confirmed";
export const DEFAULT_LOCALE = "ko-KR";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function storageGet(storage, key, fallback = null) {
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function storageSet(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readLocale(pack) {
  const saved = storageGet(localStorage, LOCALE_KEY);
  return pack.entry.languages.some((item) => item.id === saved) ? saved : DEFAULT_LOCALE;
}

// 값이 { "ko-KR": "...", "en-US": "..." } 형태면 현재 언어를 고르고, 문자열이면 그대로 쓴다.
export function localized(value, locale) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value[locale] ?? value[DEFAULT_LOCALE] ?? "";
  return value ?? "";
}

// { "ko-KR": {...}, "en-US": {...} } 형태의 문구표에서 현재 언어를 고른다. 없는 항목은 한국어로 채우고 "{name}" 자리표시자를 채워 준다.
export function createTable(table, locale) {
  const base = table?.[DEFAULT_LOCALE] ?? {};
  const current = table?.[locale] ?? {};
  return (key, vars = {}) => {
    const template = current[key] ?? base[key] ?? key;
    return String(template).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));
  };
}

// 진입 흐름 문구(pack.entry.copy)
export function createCopy(pack, locale) {
  return createTable(pack.entry.copy, locale);
}

const loadedStyles = new Set();
export function loadStyle(href) {
  if (loadedStyles.has(href)) return;
  loadedStyles.add(href);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  document.head.append(link);
}

// el("button", { class: "x", type: "button", onclick }, "텍스트", child)
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (key === "text") node.textContent = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// 진입 레이어 안에 한 단계의 화면을 붙이고, 끝나면 remove()로 떼어 낸다.
export function mountScreen(ctx, className) {
  const screen = el("section", { class: `entry-screen ${className}` });
  ctx.layer.append(screen);
  return screen;
}

export function waitForClick(element) {
  return new Promise((resolve) => element.addEventListener("click", resolve, { once: true }));
}

// 인게임과 같은 도트 필터 설정(pack.presentation.pixel + F2 개발자 패널 값 + 옵션의 '도트 필터 끄기').
// layer: "background" | "character"
export function pixelConfig(pack, layer) {
  const base = pack.presentation.pixel[layer];
  const prefix = layer === "background" ? "bg" : "ch";
  const dev = devSettings.get({});
  const off = options.get().pixel === "off";
  return { mode: off ? "off" : dev[`${prefix}Mode`] ?? base.mode, size: dev[`${prefix}Size`] ?? base.size };
}

// 캔버스에 그림을 도트 필터로 그린다. 그림이 없으면 캔버스를 비운다.
export async function drawPixel(canvas, path, pack, { layer = "background", fit = "cover" } = {}) {
  const image = path ? await loadImage(path).catch(() => null) : null;
  renderPixelFilter({ image, canvas, ...pixelConfig(pack, layer), fit });
  return image;
}

// 1280×720 도트 배경 캔버스(타이틀·세이브·프롤로그 공용)
export function pixelBackdrop(pack, path, className) {
  const canvas = el("canvas", { class: `entry-pixel ${className ?? ""}`, width: "1280", height: "720", "aria-hidden": "true" });
  void drawPixel(canvas, path, pack);
  return canvas;
}
