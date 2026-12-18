import * as T from "three";

export const materialPalette = {
  Concrete: "#b7b5ad", Plaster: "#e4e0d5", Cement: "#a8a7a0", Stone: "#aa9b85", Brick: "#9b6650",
  Timber: "#8d6546", Marble: "#e3ded3", Ceramic: "#c4bbb0", Glass: "#9db9c4", Steel: "#393d3d",
  Aluminum: "#8d969a", Composite: "#515956", Fabric: "#9d9688",
};

function texture(canvas, source) {
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.userData = { ...source.userData };
  return map;
}

export function surfaceChannels(colorMap, type) {
  const canvas = colorMap.image;
  const n = canvas.width;
  const data = canvas.getContext("2d").getImageData(0, 0, n, n).data;
  const normalCanvas = document.createElement("canvas");
  const roughCanvas = document.createElement("canvas");
  normalCanvas.width = normalCanvas.height = roughCanvas.width = roughCanvas.height = n;
  const normalContext = normalCanvas.getContext("2d"), roughContext = roughCanvas.getContext("2d");
  const normal = normalContext.createImageData(n, n), roughness = roughContext.createImageData(n, n);
  const lum = (x, y) => {
    const i = (4 * (((y + n) % n) * n + (x + n) % n));
    return (.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]) / 255;
  };
  const base = { Timber: 182, Brick: 224, Stone: 217, Marble: 112, Ceramic: 136, Concrete: 218, Cement: 224 }[type] ?? 195;
  const depth = { Timber: 1.2, Stone: 2.4, Brick: 2.7, Concrete: 1.4, Marble: .45, Ceramic: .7 }[type] ?? 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (lum(i - 1, j) - lum(i + 1, j)) * depth, y = (lum(i, j + 1) - lum(i, j - 1)) * depth;
    const index = 4 * (j * n + i), len = Math.hypot(x, y, 1);
    normal.data.set([128 + x / len * 127, 128 + y / len * 127, 128 + 127 / len, 255], index);
    const r = base + (1 - lum(i, j)) * 32;
    roughness.data.set([r, r, r, 255], index);
  }
  normalContext.putImageData(normal, 0, 0);
  roughContext.putImageData(roughness, 0, 0);
  return { normalMap: texture(normalCanvas, colorMap), roughnessMap: texture(roughCanvas, colorMap) };
}
