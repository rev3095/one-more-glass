// 캔버스 도트 필터. 원본 그림은 깨끗하게 두고 런타임에서 저해상도화 + 디더링을 입힌다.
// mode: off | mosaic | ordered | palette

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function quantize(value, levels) {
  const step = 255 / (levels - 1);
  return Math.round(value / step) * step;
}

function processPixels(data, width, mode) {
  for (let index = 0; index < data.length; index += 4) {
    const pixel = index / 4;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    // 알파는 0/255로 잘라 픽셀 외곽을 또렷하게 만든다.
    data[index + 3] = data[index + 3] > 110 ? 255 : 0;
    if (mode === "ordered") {
      const threshold = (BAYER4[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 42;
      for (let channel = 0; channel < 3; channel += 1) {
        data[index + channel] = quantize(Math.min(255, Math.max(0, data[index + channel] + threshold)), 6);
      }
    } else if (mode === "palette") {
      for (let channel = 0; channel < 3; channel += 1) data[index + channel] = quantize(data[index + channel], 5);
    }
  }
}

function sourceRect(image, targetWidth, targetHeight, fit) {
  const sourceRatio = image.naturalWidth / image.naturalHeight;
  const targetRatio = targetWidth / targetHeight;
  if (fit === "contain") return { sx: 0, sy: 0, sw: image.naturalWidth, sh: image.naturalHeight };
  if (sourceRatio > targetRatio) {
    const sw = image.naturalHeight * targetRatio;
    return { sx: (image.naturalWidth - sw) / 2, sy: 0, sw, sh: image.naturalHeight };
  }
  const sh = image.naturalWidth / targetRatio;
  return { sx: 0, sy: (image.naturalHeight - sh) / 2, sw: image.naturalWidth, sh };
}

const work = document.createElement("canvas");

export function renderPixelFilter({ image, canvas, mode = "ordered", size = 3, fit = "cover" }) {
  const context = canvas.getContext("2d");
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  if (!image) return;
  const { sx, sy, sw, sh } = sourceRect(image, width, height, fit);
  // contain: 비율을 지키며 캔버스 하단 중앙에 맞춘다(캐릭터 스프라이트용).
  let dx = 0;
  let dy = 0;
  let dw = width;
  let dh = height;
  if (fit === "contain") {
    const scale = Math.min(width / sw, height / sh);
    dw = sw * scale;
    dh = sh * scale;
    dx = (width - dw) / 2;
    dy = height - dh;
  }
  if (mode === "off" || size <= 1) {
    context.imageSmoothingEnabled = true;
    context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
    return;
  }
  const smallWidth = Math.max(1, Math.round(dw / size));
  const smallHeight = Math.max(1, Math.round(dh / size));
  work.width = smallWidth;
  work.height = smallHeight;
  const workContext = work.getContext("2d", { willReadFrequently: true });
  workContext.clearRect(0, 0, smallWidth, smallHeight);
  workContext.imageSmoothingEnabled = true;
  workContext.drawImage(image, sx, sy, sw, sh, 0, 0, smallWidth, smallHeight);
  if (mode !== "mosaic") {
    const pixels = workContext.getImageData(0, 0, smallWidth, smallHeight);
    processPixels(pixels.data, smallWidth, mode);
    workContext.putImageData(pixels, 0, 0);
  }
  context.imageSmoothingEnabled = false;
  context.drawImage(work, 0, 0, smallWidth, smallHeight, dx, dy, dw, dh);
}
