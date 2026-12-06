/* ==========================================================
   次元簿 · 实体陈列 · 卡面绘制
   三种卡面按平台自动切换：
   · NS / NS2 卡带 —— 移植自 NS Vault（MIT，© 2026 GuLu-Mi）
     的 card-face.js：同一张外壳模板、同一套贴纸几何、同一行编号
   · PS4 / PS5 盒装 —— 蓝色塑壳 + 白色/深蓝顶部横带 + 满版封面
   · 其他平台 —— 次元簿自己的标准卡
   不改动任何其它页面的渲染。
   ========================================================== */

const BASE = 'assets/cartridge/';
const SHELL = { 1: BASE + 'shell1.webp', 2: BASE + 'shell2.webp' };

/* 各形态的画布尺寸（672 为统一宽度基准） */
const SIZE = {
  cart: { h: 992 },
  case: { h: 866 },   /* 13.5 × 17.4 cm 的蓝光盒 */
  card: { h: 934 }
};

/* 卡带贴纸窗口（NS Vault 的模板坐标） */
const ART = { x: 48, y: 71, w: 576, h: 718, r: 27, wrap: 804 };

const images = new Map();

function readImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('卡面图片加载失败'));
    image.src = url;
  });
}

function load(url) {
  let ready = images.get(url);
  if (ready) {
    images.delete(url);
  } else {
    ready = readImage(url).catch((error) => {
      if (images.get(url) === ready) images.delete(url);
      throw error;
    });
  }
  images.set(url, ready);
  if (images.size > 24) images.delete(images.keys().next().value);
  return ready;
}

export function shellURL(gen) {
  return new URL(SHELL[gen === 2 ? 2 : 1], document.baseURI).href;
}

export function aspectOf(kind) {
  if (kind === 'ps4' || kind === 'ps5') return SIZE.case.h / 672;
  if (kind === 'card') return SIZE.card.h / 672;
  return SIZE.cart.h / 672;
}

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* 比例不合时先铺一层自己的虚化底，再整幅放进去（NS Vault 的画法） */
function drawFit(ctx, image, box, s, dim) {
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  if (!iw || !ih) return;
  const W = box.w * s;
  const H = box.h * s;
  const fill = Math.max(W / iw, H / ih);
  const fit = Math.min(W / iw, H / ih);
  if (fill > fit * 1.005) {
    const soft = document.createElement('canvas');
    soft.width = 12;
    soft.height = 15;
    const bg = soft.getContext('2d');
    if (bg) {
      bg.drawImage(image, (W - iw * fill) / 2 * 12 / W, (H - ih * fill) / 2 * 15 / H,
        iw * fill * 12 / W, ih * fill * 15 / H);
      ctx.drawImage(soft, box.x * s, box.y * s, W, H);
      ctx.fillStyle = dim || 'rgba(0,0,0,.34)';
      ctx.fillRect(box.x * s, box.y * s, W, H);
    }
  }
  ctx.drawImage(image, (box.x + box.w / 2) * s - iw * fit / 2, (box.y + box.h / 2) * s - ih * fit / 2, iw * fit, ih * fit);
}

function writeTitle(ctx, text, opts) {
  const { s, size, x, bottom, max, color, weight } = opts;
  ctx.fillStyle = color || '#fff7e6';
  ctx.textBaseline = 'bottom';
  const setFont = (px) => {
    ctx.font = (weight || 600) + ' ' + Math.round(px * s) + 'px system-ui, -apple-system, "PingFang SC", sans-serif';
  };
  setFont(size);
  const limit = max * s;
  let px = size;
  if (ctx.measureText(text).width > limit) {
    px = Math.max(size * 0.6, size * limit / ctx.measureText(text).width);
    setFont(px);
  }
  const lines = [''];
  for (const token of String(text).match(/[^\s\u3000-\u9fff\uac00-\ud7af]+\s*|./gu) || []) {
    const last = lines.length - 1;
    if (lines.length === 1 && lines[last] && ctx.measureText(lines[last] + token).width > limit) lines.push(token.trimStart());
    else lines[last] += token;
  }
  let y = bottom * s;
  for (const line of lines.reverse()) {
    ctx.fillText(line.trim(), x * s, y, limit);
    y -= px * 1.12 * s;
  }
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(96, Math.round(width));
  canvas.height = Math.round(canvas.width * height / 672);
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

/* ---------------- NS 卡带 ---------------- */

async function paintCartridge(spec, width) {
  const gen = spec.gen === 2 ? 2 : 1;
  const shell = await load(shellURL(gen)).catch(() => null);
  const art = spec.cover ? await load(spec.cover).catch(() => null) : null;
  const { canvas, ctx } = createCanvas(width, SIZE.cart.h);
  if (!ctx) return null;
  const s = canvas.width / 672;

  if (shell) ctx.drawImage(shell, 0, 0, canvas.width, canvas.height);
  if (!shell || (!art && spec.title)) {
    ctx.fillStyle = gen === 2 ? '#bc1634' : '#302f32';
    ctx.beginPath(); roundRect(ctx, 4 * s, 4 * s, 664 * s, 984 * s, 76 * s); ctx.fill();
    ctx.fillStyle = '#1a191a';
    ctx.beginPath(); roundRect(ctx, ART.x * s, ART.y * s, ART.w * s, ART.wrap * s, ART.r * s); ctx.fill();
  }

  if (art) {
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, ART.x * s, ART.y * s, ART.w * s, ART.wrap * s, ART.r * s);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(ART.x * s, ART.y * s, ART.w * s, ART.h * s);
    ctx.clip();
    drawFit(ctx, art, ART, s);
    ctx.restore();
  } else if (spec.title) {
    writeTitle(ctx, spec.title, { s, size: 52, x: 74, bottom: 530, max: 524 });
  }

  if (spec.code) {
    ctx.font = '500 ' + Math.round(35 * s) + 'px ui-monospace, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0f0f0';
    ctx.fillText(spec.code, 336 * s, 832 * s, 552 * s);
    ctx.textAlign = 'left';
  }
  canvas.missingArtwork = !art && !!spec.cover;
  return canvas;
}

/* ---------------- PS4 / PS5 盒装 ---------------- */

const PS5_BLUE = ['#2a63e8', '#0d33ad'];
const PS4_BLUE = ['#2358d8', '#0a2c96'];

function paintPSMark(ctx, s, x, y, size, color, num) {
  /* PlayStation 风格的 PS 记号 + 代数：小尺寸下也认得出来 */
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.save();
  ctx.translate(x * s, y * s);
  ctx.transform(1, 0, -0.12, 1, 0, 0);
  ctx.font = '700 ' + Math.round(size * s) + 'px "Arial Narrow", Arial, system-ui, sans-serif';
  ctx.fillText('PS', 0, 0);
  const width = ctx.measureText('PS').width / s;
  ctx.restore();
  ctx.font = '700 ' + Math.round(size * 0.9 * s) + 'px system-ui, Arial, sans-serif';
  ctx.fillText(String(num), (x + width + size * 0.06) * s, y * s);
  ctx.textAlign = 'left';
}

async function paintCase(spec, width) {
  const ps5 = spec.kind !== 'ps4';
  const art = spec.cover ? await load(spec.cover).catch(() => null) : null;
  const { canvas, ctx } = createCanvas(width, SIZE.case.h);
  if (!ctx) return null;
  const s = canvas.width / 672;
  const H = SIZE.case.h;
  const r = 16;
  const border = 13;
  const band = 74;
  const blue = ps5 ? PS5_BLUE : PS4_BLUE;

  ctx.save();
  ctx.beginPath();
  roundRect(ctx, 0, 0, 672 * s, H * s, r * s);
  ctx.clip();

  /* 塑壳本体 */
  const plastic = ctx.createLinearGradient(0, 0, 672 * s, H * s);
  plastic.addColorStop(0, blue[0]);
  plastic.addColorStop(1, blue[1]);
  ctx.fillStyle = plastic;
  ctx.fillRect(0, 0, 672 * s, H * s);

  /* 顶部横带 */
  ctx.fillStyle = ps5 ? '#f7f8fa' : '#003791';
  ctx.fillRect(border * s, border * s, (672 - border * 2) * s, band * s);
  paintPSMark(ctx, s, border + 24, border + band / 2 + 1, 38, ps5 ? '#14151a' : '#ffffff', ps5 ? 5 : 4);
  ctx.fillStyle = ps5 ? 'rgba(20,21,26,.42)' : 'rgba(255,255,255,.6)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = '600 ' + Math.round(15 * s) + 'px system-ui, sans-serif';
  ctx.fillText('PlayStation', (672 - border - 20) * s, (border + band / 2) * s);
  ctx.textAlign = 'left';

  /* 封面 */
  const artBox = { x: border, y: border + band, w: 672 - border * 2, h: H - border * 2 - band };
  if (art) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(artBox.x * s, artBox.y * s, artBox.w * s, artBox.h * s);
    ctx.clip();
    drawFit(ctx, art, artBox, s, 'rgba(0,0,0,.25)');
    ctx.restore();
  } else {
    ctx.fillStyle = ps5 ? '#0b1d5e' : '#0a1c4f';
    ctx.fillRect(artBox.x * s, artBox.y * s, artBox.w * s, artBox.h * s);
    writeTitle(ctx, spec.title || '', {
      s, size: 54, x: artBox.x + 26, bottom: artBox.y + artBox.h * 0.82, max: artBox.w - 52, color: '#eef2ff'
    });
  }

  /* 塑壳反光与内阴影 */
  const sheen = ctx.createLinearGradient(0, 0, 672 * s * 0.42, 0);
  sheen.addColorStop(0, 'rgba(255,255,255,.28)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,.06)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 672 * s * 0.42, H * s);
  ctx.fillStyle = 'rgba(0,0,0,.16)';
  ctx.fillRect(border * s, (border + band) * s, (672 - border * 2) * s, 2 * s);

  const edges = ctx.createLinearGradient(0, 0, 0, H * s);
  edges.addColorStop(0, 'rgba(0,0,0,.18)');
  edges.addColorStop(0.06, 'rgba(0,0,0,0)');
  edges.addColorStop(0.94, 'rgba(0,0,0,0)');
  edges.addColorStop(1, 'rgba(0,0,0,.24)');
  ctx.fillStyle = edges;
  ctx.fillRect(0, 0, 672 * s, H * s);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,.22)';
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath();
  roundRect(ctx, 0.6 * s, 0.6 * s, 672 * s - 1.2 * s, H * s - 1.2 * s, r * s);
  ctx.stroke();

  canvas.missingArtwork = !art && !!spec.cover;
  return canvas;
}

/* ---------------- 其他平台：标准卡 ---------------- */

async function paintCardKind(spec, width) {
  const art = spec.cover ? await load(spec.cover).catch(() => null) : null;
  const { canvas, ctx } = createCanvas(width, SIZE.card.h);
  if (!ctx) return null;
  const s = canvas.width / 672;
  const H = SIZE.card.h;
  const r = 26;

  ctx.save();
  ctx.beginPath();
  roundRect(ctx, 0, 0, 672 * s, H * s, r * s);
  ctx.clip();

  if (art) {
    drawFit(ctx, art, { x: 0, y: 0, w: 672, h: H }, s, 'rgba(0,0,0,.2)');
  } else {
    const base = ctx.createLinearGradient(0, 0, 672 * s, H * s);
    base.addColorStop(0, spec.tone || '#2a2240');
    base.addColorStop(1, '#171226');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 672 * s, H * s);
    /* 没有封面就用一个大字占位，标题只留在下方暗面 */
    const mark = String(spec.initial || spec.title || '·').slice(0, 1);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + Math.round(260 * s) + 'px system-ui, "PingFang SC", sans-serif';
    ctx.fillText(mark, 336 * s, H * 0.44 * s);
    ctx.textAlign = 'left';
  }

  /* 底部压一条渐变，标题落在暗面上 */
  const scrim = ctx.createLinearGradient(0, H * 0.58 * s, 0, H * s);
  scrim.addColorStop(0, 'rgba(8,6,16,0)');
  scrim.addColorStop(0.55, 'rgba(8,6,16,.55)');
  scrim.addColorStop(1, 'rgba(8,6,16,.92)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, H * 0.58 * s, 672 * s, H * 0.42 * s);

  writeTitle(ctx, spec.title || '', {
    s, size: 44, x: 34, bottom: H - 62, max: 604, color: '#FFFFFF'
  });
  if (spec.platform) {
    ctx.fillStyle = 'rgba(255,255,255,.66)';
    ctx.font = '500 ' + Math.round(25 * s) + 'px system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(spec.platform, 34 * s, (H - 24) * s, 604 * s);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = Math.max(1, 1.1 * s);
  ctx.beginPath();
  roundRect(ctx, 0.6 * s, 0.6 * s, 672 * s - 1.2 * s, H * s - 1.2 * s, r * s);
  ctx.stroke();

  canvas.missingArtwork = !art && !!spec.cover;
  return canvas;
}

/* ---------------- 对外 ---------------- */

export function paintFace(spec, width) {
  const kind = spec.kind || 'ns1';
  if (kind === 'ps4' || kind === 'ps5') return paintCase(spec, width);
  if (kind === 'card') return paintCardKind(spec, width);
  return paintCartridge(spec, width);
}

/* ---------------- 卡面元素 ---------------- */

const visible = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const face = target.face;
    if (!face) continue;
    face.visible = isIntersecting;
    if (isIntersecting) face.draw();
    else face.release();
  }
}, { rootMargin: '160px' });

const sizes = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const face = target.face;
    if (face && face.visible) face.draw();
  }
});

export class CardFace {
  constructor(spec) {
    this.el = document.createElement('div');
    this.el.className = 'ct-face';
    this.el.face = this;
    this.spec = spec;
    this.token = 0;
    this.retries = 0;
  }
  connectedCallback() {
    visible.observe(this.el);
    sizes.observe(this.el);
  }
  setSpec(spec, redraw) {
    this.spec = spec;
    if (redraw === false) return;
    this.pixelWidth = 0;
    if (this.el.isConnected && this.visible) this.draw();
  }
  release() {
    clearTimeout(this.retry);
    this.retries = this.pixelWidth = 0;
    this.token++;
    this.el.replaceChildren();
  }
  retryDraw(token) {
    if (this.retries >= 2) return;
    this.retry = setTimeout(() => {
      if (token === this.token && this.el.isConnected && this.visible) {
        this.pixelWidth = 0;
        this.draw();
      }
    }, 300 * ++this.retries);
  }
  async draw() {
    if (!this.spec || !this.el.clientWidth) return;
    const pixels = Math.ceil(this.el.clientWidth * devicePixelRatio);
    const width = Math.min(1344, Math.max(360, Math.ceil(pixels * 1.2)));
    if (width === this.pixelWidth) return;
    this.pixelWidth = width;
    const token = ++this.token;
    try {
      const canvas = await paintFace(this.spec, width);
      if (token !== this.token) return;
      if (!canvas) { this.pixelWidth = 0; return; }
      this.el.replaceChildren(canvas);
      if (canvas.missingArtwork) this.retryDraw(token);
      else this.retries = 0;
    } catch (error) {
      if (token !== this.token) return;
      this.pixelWidth = 0;
      if (!this.el.firstChild && this.spec.cover) {
        const fallback = document.createElement('span');
        fallback.className = 'ct-face-fallback';
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = this.spec.cover;
        img.onerror = () => img.remove();
        fallback.append(img);
        this.el.replaceChildren(fallback);
      }
      this.retryDraw(token);
    }
  }
}

export function faceElement(spec) {
  const face = new CardFace(spec);
  face.el.setAttribute('aria-hidden', 'true');
  return face;
}
