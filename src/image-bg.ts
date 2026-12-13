/**
 * Removes solid white / near-white studio backgrounds connected to the outer
 * perimeter of a raster product photo and exports a transparent PNG File.
 * Preserves interior white details (screens, logos) by using edge flood-fill.
 */

const MAX_DIMENSION = 1400;
const HARD_BG_LUMA = 242;
const SOFT_BG_LUMA = 226;
const MAX_CHROMA_SPREAD = 28;

function isLightNeutral(r: number, g: number, b: number): { ok: boolean; min: number; spread: number; luma: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const spread = max - min;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const ok = luma >= SOFT_BG_LUMA && spread <= MAX_CHROMA_SPREAD;
  return { ok, min, spread, luma };
}

export async function stripLightBackground(file: File): Promise<File> {
  if (typeof document === 'undefined') return file;
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    return file;
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) return file;

    const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Inspect perimeter pixels to see if already transparent or light-backdrop
    let perimeterTotal = 0;
    let perimeterTransparent = 0;
    let perimeterLight = 0;
    const seeds: number[] = [];

    const checkEdge = (x: number, y: number) => {
      const idx = y * w + x;
      const p = idx * 4;
      perimeterTotal += 1;
      const a = data[p + 3];
      if (a < 245) {
        perimeterTransparent += 1;
        return;
      }
      const info = isLightNeutral(data[p], data[p + 1], data[p + 2]);
      if (info.ok) {
        perimeterLight += 1;
        seeds.push(idx);
      }
    };

    for (let x = 0; x < w; x += 1) {
      checkEdge(x, 0);
      if (h > 1) checkEdge(x, h - 1);
    }
    for (let y = 1; y < h - 1; y += 1) {
      checkEdge(0, y);
      if (w > 1) checkEdge(w - 1, y);
    }

    // Already transparent PNG — preserve untouched
    if (perimeterTransparent >= perimeterTotal * 0.1) {
      return file;
    }

    // Only strip when a meaningful outer border is light/white studio background
    if (perimeterLight < perimeterTotal * 0.35 || seeds.length === 0) {
      return file;
    }

    const total = w * h;
    const visited = new Uint8Array(total);
    const removed = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    for (const s of seeds) {
      if (!visited[s]) {
        visited[s] = 1;
        queue[tail++] = s;
      }
    }

    while (head < tail) {
      const idx = queue[head++];
      const p = idx * 4;
      const a = data[p + 3];
      if (a === 0) continue;

      const info = isLightNeutral(data[p], data[p + 1], data[p + 2]);
      if (!info.ok) continue;

      removed[idx] = 1;
      if (info.luma >= HARD_BG_LUMA && info.spread <= 18) {
        data[p + 3] = 0;
      } else {
        // Soft anti-aliased edge feathering near the object boundary
        const t = Math.max(0, Math.min(1, (HARD_BG_LUMA - info.luma) / (HARD_BG_LUMA - SOFT_BG_LUMA)));
        data[p + 3] = Math.round(a * t * 0.65);
      }

      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0) {
        const n = idx - 1;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (x + 1 < w) {
        const n = idx + 1;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y > 0) {
        const n = idx - w;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y + 1 < h) {
        const n = idx + w;
        if (!visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
    }

    // 1px outer fringe softening on pixels immediately adjacent to removed background
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const idx = y * w + x;
        if (removed[idx]) continue;
        if (removed[idx - 1] || removed[idx + 1] || removed[idx - w] || removed[idx + w]) {
          const p = idx * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const spread = Math.max(r, g, b) - Math.min(r, g, b);
          if (luma >= 210 && spread <= 32) {
            data[p + 3] = Math.min(data[p + 3], Math.round(255 * (1 - (luma - 200) / 55)));
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to export PNG'))),
        'image/png'
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'product';
    return new File([pngBlob], `${baseName}.png`, { type: 'image/png' });
  } catch {
    return file;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
