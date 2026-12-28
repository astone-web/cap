// 落點檢測答案卡判讀。用法：OMR.read(圖片或 canvas, 版面座標 card.json) → 結果物件
// 流程：轉灰階 → 找五個黑色定位方塊 → 算透視對應 → 到每個圈的位置量塗黑的比例。
(function () {
  'use strict';

  function toGray(img, maxSide) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const s = Math.min(1, maxSide / Math.max(iw, ih));
    const w = Math.round(iw * s), h = Math.round(ih * s);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return { g, w, h, canvas: c };
  }

  // 區域平均法二值化，陰影和亮度不均也能分出黑白
  function binarize(g, w, h) {
    const half = Math.max(12, (Math.max(w, h) / 16) | 0);
    const W1 = w + 1;
    const integ = new Float64Array(W1 * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; integ[(y + 1) * W1 + x + 1] = integ[y * W1 + x + 1] + row; }
    }
    const b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1);
        const mean = (integ[y1 * W1 + x1] - integ[y0 * W1 + x1] - integ[y1 * W1 + x0] + integ[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
        const v = g[y * w + x];
        b[y * w + x] = (v < mean * 0.72 || v < 45) ? 1 : 0;
      }
    }
    return b;
  }

  function components(b, w, h, minArea, maxArea) {
    const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
    for (let i = 0; i < w * h; i++) {
      if (!b[i] || seen[i]) continue;
      let sp = 0, area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[sp++] = i; seen[i] = 1;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p / w) | 0;
        area++; sx += x; sy += y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && b[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (x < w - 1 && b[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (y > 0 && b[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
        if (y < h - 1 && b[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      }
      if (area < minArea || area > maxArea) continue;
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (bw / bh < 0.5 || bw / bh > 2 || area / (bw * bh) < 0.55) continue;
      out.push({ area, x: sx / area, y: sy / area });
    }
    return out;
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // 從候選方塊裡挑出 左上、方向、右上、左下、右下
  function pickMarkers(cands) {
    cands.sort((a, b) => b.area - a.area);
    for (let i = 0; i + 4 < cands.length + 0; i++) {
      const A = cands[i].area;
      const grp = cands.filter(c => c.area <= A * 1.02 && c.area >= A * 0.4);
      if (grp.length < 5) continue;
      // 找距離最近的一對：左上角和它旁邊的方向方塊
      let best = null;
      for (let a = 0; a < grp.length; a++) for (let b = a + 1; b < grp.length; b++) {
        const d = dist(grp[a], grp[b]);
        if (!best || d < best.d) best = { a, b, d };
      }
      const side = Math.sqrt(A);
      if (best.d > side * 2.6 || best.d < side * 0.9) continue;
      const rest = grp.filter((_, k) => k !== best.a && k !== best.b);
      if (rest.length < 3) continue;
      // 其餘的取離這一對最遠、能圍出最大範圍的三個
      const pa = grp[best.a], pb = grp[best.b];
      const sumA = rest.reduce((s, r) => s + dist(pa, r), 0), sumB = rest.reduce((s, r) => s + dist(pb, r), 0);
      const tl = sumA > sumB ? pa : pb, ori = sumA > sumB ? pb : pa;
      const dx = (ori.x - tl.x) / best.d, dy = (ori.y - tl.y) / best.d;
      let tr = null, bl = null, br = null;
      const info = rest.map(r => {
        const vx = r.x - tl.x, vy = r.y - tl.y, len = Math.hypot(vx, vy);
        return { r, len, along: (vx * dx + vy * dy) / len, cross: (dx * vy - dy * vx) / len };
      }).filter(o => o.len > side * 6);
      if (info.length < 3) continue;
      tr = info.slice().sort((a, b) => b.along - a.along)[0];
      bl = info.filter(o => o !== tr).sort((a, b) => Math.abs(a.along) - Math.abs(b.along))[0];
      br = info.filter(o => o !== tr && o !== bl).sort((a, b) => b.len - a.len)[0];
      if (!tr || !bl || !br) continue;
      if (tr.along < 0.9 || Math.abs(bl.along) > 0.35) continue;
      return { tl, ori, tr: tr.r, bl: bl.r, br: br.r };
    }
    return null;
  }

  function homography(src, dst) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const u = src[i][0], v = src[i][1], x = dst[i][0], y = dst[i][1];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      const t = A[c]; A[c] = A[p]; A[p] = t;
      const d = A[c][c];
      for (let k = c; k < 9; k++) A[c][k] /= d;
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c];
        if (f) for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    const hh = A.map(r => r[8]);
    return (u, v) => {
      const w = hh[6] * u + hh[7] * v + 1;
      return [(hh[0] * u + hh[1] * v + hh[2]) / w, (hh[3] * u + hh[4] * v + hh[5]) / w];
    };
  }

  function read(img, card) {
    const { g, w, h, canvas } = toGray(img, 1500);
    const b = binarize(g, w, h);
    const m = Math.max(w, h);
    const cands = components(b, w, h, (m / 110) * (m / 110), (m / 7) * (m / 7));
    const mk = pickMarkers(cands);
    if (!mk) return { ok: false, reason: '找不到卡片四個角落的黑色方塊。請讓整張答案卡入鏡、不要反光，再拍一次。' };
    const H = homography([[0, 0], [1, 0], [1, 1], [0, 1]],
      [[mk.tl.x, mk.tl.y], [mk.tr.x, mk.tr.y], [mk.br.x, mk.br.y], [mk.bl.x, mk.bl.y]]);
    const px = (u, v) => {
      const p = H(u, v), x = Math.round(p[0]), y = Math.round(p[1]);
      return (x < 0 || y < 0 || x >= w || y >= h) ? 255 : g[y * w + x];
    };
    // 取樣：圈外一圈當作紙的白，圈內比紙暗一截的點算塗黑
    function fill(u, v, ru, rv, shape, cut) {
      const ring = [];
      for (let k = 0; k < 24; k++) {
        const a = k / 24 * Math.PI * 2;
        ring.push(px(u + Math.cos(a) * ru * 1.42, v + Math.sin(a) * rv * 1.42));
      }
      ring.sort((x, y) => x - y);
      const white = ring[16];
      let dark = 0, tot = 0;
      for (let iy = -5; iy <= 5; iy++) for (let ix = -6; ix <= 6; ix++) {
        const fx = ix / 6 * 0.74, fy = iy / 5 * 0.74;
        if (shape === 'ellipse' && fx * fx + fy * fy > 0.55) continue;
        tot++;
        if (px(u + fx * ru, v + fy * rv) < white * cut) dark++;
      }
      return dark / tot;
    }
    const answers = [], flags = [], fills = [];
    for (let q = 0; q < card.n; q++) {
      const f = card.bubbles[q].map(c => fill(c[0], c[1], card.r[0], card.r[1], 'ellipse', 0.8));
      fills.push(f.map(x => Math.round(x * 100) / 100));
      const order = [0, 1, 2, 3].sort((a, c) => f[c] - f[a]);
      const top = f[order[0]], second = f[order[1]];
      if (top < 0.28) { answers.push(''); flags.push(top > 0.18 ? '塗得太淡' : '空白'); }
      else if (second >= 0.4 && second > top * 0.6) { answers.push(''); flags.push('塗了兩格以上'); }
      else { answers.push('ABCD'[order[0]]); flags.push(top < 0.45 ? '塗得偏淡，請確認' : ''); }
    }
    const bits = card.code.map(c => fill(c[0], c[1], card.codeR[0], card.codeR[1], 'rect', 0.55) > 0.5 ? 1 : 0);
    let code = 0;
    for (let k = 0; k < 10; k++) code = code * 2 + bits[k];
    const p1 = (bits[0] + bits[2] + bits[4] + bits[6] + bits[8]) % 2, p2 = (bits[1] + bits[3] + bits[5] + bits[7] + bits[9] + 1) % 2;
    const codeOk = p1 === bits[10] && p2 === bits[11];
    // 把姓名欄拉正切出來，給老師對照輸入
    const nb = card.name, NW = 520, NH = Math.round(NW * (nb[3] - nb[1]) / (nb[2] - nb[0]) / card.aspect);
    const nc = document.createElement('canvas');
    nc.width = NW; nc.height = NH;
    const nctx = nc.getContext('2d'), nd = nctx.createImageData(NW, NH);
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) {
      const v = px(nb[0] + (nb[2] - nb[0]) * x / NW, nb[1] + (nb[3] - nb[1]) * y / NH), i = (y * NW + x) * 4;
      nd.data[i] = nd.data[i + 1] = nd.data[i + 2] = v; nd.data[i + 3] = 255;
    }
    nctx.putImageData(nd, 0, 0);
    return { ok: true, answers, flags, fills, code, codeOk, nameCanvas: nc, source: canvas,
      quad: [mk.tl, mk.tr, mk.br, mk.bl].map(p => [Math.round(p.x), Math.round(p.y)]) };
  }

  window.OMR = { read };
})();
