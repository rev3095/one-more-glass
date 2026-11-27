// 에셋 로더: pack.json에는 최종 파일(.webp) 경로를 적고, 아직 없으면 같은 이름의 .svg 임시 리소스로 대체한다.
// 그래서 나중에 받은 그림을 같은 경로에 넣기만 하면 코드 수정 없이 교체된다.

const PACK_ROOT = "game-pack/";
const cache = new Map();

export const assetUrl = (path) => (/^(https?:|data:|blob:|\/)/.test(path) ? path : PACK_ROOT + path);
const placeholderOf = (path) => path.replace(/\.(webp|png|jpe?g)$/i, ".svg");

function tryLoad(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`이미지 로드 실패: ${url}`));
    image.src = url;
  });
}

export function loadImage(path) {
  if (!path) return Promise.reject(new Error("경로가 없습니다."));
  if (!cache.has(path)) {
    const url = assetUrl(path);
    const fallback = assetUrl(placeholderOf(path));
    cache.set(path, tryLoad(url).catch(() => (fallback !== url ? tryLoad(fallback) : Promise.reject())));
  }
  return cache.get(path);
}

// <img> 요소에 경로를 지정한다. 실패하면 임시 리소스로 한 번만 대체한다.
export function setImage(element, path) {
  if (!element) return;
  if (!path) {
    element.removeAttribute("src");
    return;
  }
  const url = assetUrl(path);
  const fallback = assetUrl(placeholderOf(path));
  element.onerror = () => {
    element.onerror = null;
    if (fallback !== url) element.src = fallback;
  };
  element.src = url;
}

export function preload(paths) {
  return Promise.allSettled(paths.filter(Boolean).map((path) => loadImage(path)));
}
