/* ==========================================================
   次元簿 · 实体陈列（只在「收藏册 → 电子游戏」里生效）
   按作品平台自动切换外观：
   · NS / NS2  → 卡带（NS Vault 的外壳、陈列架与 3D 模型，
                 MIT，© 2026 GuLu-Mi）
   · PS4 / PS5 → 蓝色盒装
   · 其它平台  → 标准卡
   这里只负责把三种外观接到次元簿的作品数据上，不改动其它页面。
   ========================================================== */

import { getWork, coverUrl, detailsOf, latestExperience, workStatus, statusText, saveWork, saveReviewImage, imageUrl, deleteAttachments } from '../../core/repo.js';
import { typeDef } from '../../core/schema.js';
import { pref, go } from '../../core/state.js';
import { esc, ratingShort, progressText, coverColor, initials, safeUrl } from '../../core/format.js';

const CT_BASE = 'assets/cartridge/';

/* ---------------- 偏好 ---------------- */

function wearMap() {
  return Object.assign({}, pref('album.ctWear') || {});
}

/* ---------------- 声音 ---------------- */

const sounds = new Map();

function playCue(name) {
  if (pref('album.sound') === false) return;
  try {
    let audio = sounds.get(name);
    if (!audio) {
      audio = new Audio(new URL(CT_BASE + 'sounds/' + name + '.wav', document.baseURI).href);
      audio.preload = 'auto';
      audio.volume = 0.5;
      sounds.set(name, audio);
    }
    audio.currentTime = 0;
    const playing = audio.play();
    if (playing && playing.catch) playing.catch(() => {});
  } catch (e) { /* 静音失败不影响使用 */ }
}

/* ---------------- 作品 → 实体 ---------------- */

/* 平台判断只看平台字段，不看标题或厂商，避免把「任天堂发行」误当卡带 */
export function kindOf(w) {
  const d = detailsOf(w.id);
  const text = [d.platforms, d.firstPlatform, d.platform].filter(Boolean).join(' ').toLowerCase();
  if (!text) return 'card';
  if (/(ps5|playstation\s*5|ps\s*5\b)/.test(text)) return 'ps5';
  if (/(ps4|playstation\s*4|ps\s*4\b)/.test(text)) return 'ps4';
  if (/(switch\s*2|switch2|ns2|ns\s*2\b)/.test(text)) return 'ns2';
  if (/(switch|\bns\b|nsx)/.test(text)) return 'ns1';
  return 'card';
}

function platformLabel(w) {
  const d = detailsOf(w.id);
  return String(d.platforms || d.firstPlatform || d.platform || '').trim();
}

/* 卡带下方那行编号：用作品 id 生成稳定的五位码，末段放年份。
   只为还原卡带的印刷位置，不代表真实卡号。 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function cardCode(w) {
  let hash = 0;
  const seed = String(w.id || w.title || '');
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 100000;
  let tail = '';
  let n = hash;
  for (let i = 0; i < 5; i++) {
    tail = ALPHABET[n % ALPHABET.length] + tail;
    n = Math.floor(n / ALPHABET.length);
  }
  const year = String(w.year || (w.createdAt || '').slice(0, 4) || '');
  return 'DX-' + tail + (year ? '-' + year : '');
}

function specOf(w) {
  const kind = kindOf(w);
  const d = detailsOf(w.id);
  const meta = [statusText(w) || workStatus(w),
    w.rating ? '★ ' + ratingShort(w.rating) : '',
    platformLabel(w)].filter(Boolean).join(' · ');
  return {
    kind,
    gen: kind === 'ns2' ? 2 : 1,
    cover: coverUrl(w),
    /* 填了「卡面编号」就印它，没填就按作品 id 生成一个稳定的 */
    code: kind === 'ns1' || kind === 'ns2' ? (d.cardCode || cardCode(w)) : '',
    title: w.title || '',
    platform: platformLabel(w),
    meta,
    tone: coverColor(w.title || ''),
    initial: initials(w.title || '')
  };
}

function priceOf(w) {
  const raw = detailsOf(w.id).buyPrice;
  if (raw === '' || raw === undefined || raw === null) return '';
  const num = Number(raw);
  if (!isFinite(num) || num <= 0) return '';
  return '¥' + (Math.round(num * 100) / 100).toLocaleString('zh-CN');
}

function infoLine(w) {
  const ex = latestExperience(w.id);
  const prog = ex ? progressText(typeDef(w.type), ex.progress) : '';
  return [typeDef(w.type).label, platformLabel(w), w.year, prog].filter(Boolean).join(' · ');
}

const KIND_LABEL = { ns1: 'NS 卡带', ns2: 'NS2 卡带', ps5: 'PS5 盒装', ps4: 'PS4 盒装', card: '标准卡' };

export function kindCounts(list) {
  const out = { ns1: 0, ns2: 0, ps5: 0, ps4: 0, card: 0 };
  list.forEach((w) => { out[kindOf(w)] += 1; });
  const parts = [];
  if (out.ns1 + out.ns2) parts.push('卡带 ' + (out.ns1 + out.ns2));
  if (out.ps4 + out.ps5) parts.push('盒装 ' + (out.ps4 + out.ps5));
  if (out.card) parts.push('标准卡 ' + out.card);
  return parts.join(' · ');
}

/* ---------------- 陈列架 ---------------- */

export function cartridgeShelfHTML(type, list) {
  return '<div class="ct" id="ct" data-type="' + esc(type) + '">' +
    '<div class="ct-stage" id="ctStage" tabindex="0" role="group"' +
    ' aria-label="实体陈列：左右拖动或滚轮切换，点中间的那件查看详情">' +
    '<div class="ct-cards" id="ctCards"></div>' +
    '</div>' +
    '<p class="ct-hint">拖动、滚轮或方向键切换，点中间的那件打开详情</p>' +
    '<div class="ct-caption"><div class="ct-caption-main">' +
    '<small id="ctCounter"></small><h2 id="ctTitle"></h2><p id="ctSub"></p>' +
    '</div><div class="ct-price" id="ctPrice" hidden><small>入手价</small><strong></strong></div></div>' +
    '<div class="ct-actions">' +
    '<div class="ct-btns"><button type="button" class="btn btn-primary btn-sm" id="ctOpen">查看详情</button>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="ctWork">作品档案</button></div>' +
    '<div class="ct-nav"><button type="button" class="ct-arrow" id="ctPrev" aria-label="上一件">‹</button>' +
    '<button type="button" class="ct-arrow" id="ctNext" aria-label="下一件">›</button></div>' +
    '</div>' +
    /* 新作品入册的演出沿用收藏册那一套 */
    '<div class="book-ins" id="book-ins"></div></div>';
}

let activeShelf = null;

export function bindCartridgeShelf(root, list) {
  const host = root.querySelector('#ct');
  if (!host) return;
  if (host.dataset.bound === '1') return;
  host.dataset.bound = '1';

  const type = host.dataset.type;
  const stage = host.querySelector('#ctStage');
  const cardsHost = host.querySelector('#ctCards');
  const items = (list || []).filter(Boolean);
  if (!items.length) return;

  const cards = items.map((w, i) => {
    const spec = specOf(w);
    const card = document.createElement('div');
    card.className = 'ct-cart';
    card.dataset.index = String(i);
    card.dataset.kind = spec.kind;
    card.hidden = true;
    const face = faceElement(spec);
    if (spec.kind === 'ns1' || spec.kind === 'ns2') face.el.dataset.shell = shellURL(spec.gen);
    card.append(face.el);
    face.connectedCallback();
    return card;
  });
  cardsHost.replaceChildren(...cards);

  const counter = host.querySelector('#ctCounter');
  const titleEl = host.querySelector('#ctTitle');
  const subEl = host.querySelector('#ctSub');
  const priceEl = host.querySelector('#ctPrice');
  const prevBtn = host.querySelector('#ctPrev');
  const nextBtn = host.querySelector('#ctNext');

  function caption(index) {
    const w = items[index];
    if (!w) return;
    const spec = specOf(w);
    counter.textContent = (index + 1) + ' / ' + items.length + '　·　' + KIND_LABEL[spec.kind];
    titleEl.textContent = w.title || '';
    subEl.textContent = infoLine(w);
    const price = priceOf(w);
    priceEl.hidden = !price;
    priceEl.querySelector('strong').textContent = price;
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === items.length - 1;
    pref('album.ctPos.' + type, index);
  }

  const initial = Math.min(Math.max(0, Number(pref('album.ctPos.' + type)) || 0), items.length - 1);
  if (activeShelf) activeShelf.destroy();
  activeShelf = new CartShelf(stage, cards, {
    initial,
    onSelect: (index) => caption(index),
    onStep: () => playCue('shelf-step'),
    onOpen: (index) => openCartridgeDetail(items[index])
  });

  const openIndex = () => (activeShelf ? Math.round(activeShelf.position) : 0);
  host.querySelector('#ctOpen').addEventListener('click', () => openCartridgeDetail(items[openIndex()]));
  host.querySelector('#ctWork').addEventListener('click', () => {
    const w = items[openIndex()];
    if (w) go('#/work/' + w.id);
  });
  prevBtn.addEventListener('click', () => activeShelf && activeShelf.select(activeShelf.target - 1));
  nextBtn.addEventListener('click', () => activeShelf && activeShelf.select(activeShelf.target + 1));
}

/* ---------------- 详情（版式对齐 NS Vault 的卡带详情） ---------------- */

const state = { dialog: null, ns: null, box: null, work: null };

const MONEY = { CNY: '¥', JPY: '¥', USD: '$', EUR: '€', GBP: '£', HKD: 'HK$', TWD: 'NT$' };
const EMPTY = '—';

function moneyOf(d, key) {
  const raw = d[key];
  const n = Number(raw);
  if (raw === '' || raw === null || raw === undefined || !isFinite(n) || n <= 0) return { text: EMPTY, cur: '' };
  const cur = d.buyCurrency || 'CNY';
  const num = (Math.round(n * 100) / 100).toLocaleString('zh-CN');
  return { text: (MONEY[cur] || '') + num, cur };
}

function dayOf(v) {
  return v ? String(v).slice(0, 10) : '';
}

function ensureDialog() {
  if (state.dialog) return state.dialog;
  const dialog = document.createElement('div');
  dialog.className = 'ct-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', '卡带详情');
  dialog.hidden = true;
  dialog.innerHTML =
    '<div class="ct-detail">' +
      '<div class="ct-model-pane"><strong class="ct-model-label">卡带详情</strong>' +
        '<div class="ct-model" id="ctModel" tabindex="0" aria-label="3D 实体：按住拖动旋转，双击复位">' +
        '<span class="ct-status" id="ctStatus" role="status"></span></div>' +
        '<span class="ct-model-code" id="ctCode"></span>' +
        '<div class="ct-wear" id="ctWearBox"><span class="ct-wear-row"><label for="ctWear" id="ctWearLabel">磨损度</label>' +
        '<output id="ctWearOut" for="ctWear">0%</output></span>' +
        '<input id="ctWear" type="range" min="0" max="100" step="1" value="0" aria-valuetext="0%" disabled></div>' +
      '</div>' +
      '<div class="ct-info">' +
        '<div class="ct-info-head"><div class="ct-chips" id="ctChips"></div>' +
        '<button type="button" class="ct-close" id="ctClose" aria-label="关闭详情">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button></div>' +
        '<h2 id="ctName"></h2>' +
        '<p id="ctOrig"></p>' +
        '<div class="ct-edition" id="ctEdition"></div>' +
        '<div class="ct-money" id="ctMoney"><span class="ct-money-label" id="ctMoneyLabel">入手价</span>' +
        '<div class="ct-money-value"><strong id="ctMoneyValue"></strong><small id="ctMoneyCur"></small></div></div>' +
        '<dl id="ctFields"></dl>' +
        '<section class="ct-section" id="ctRelease"></section>' +
        '<section class="ct-section" id="ctAlbum"></section>' +
        '<section class="ct-section" id="ctNote" hidden><h3>备注</h3><p></p></section>' +
      '</div>' +
    '</div>';
  document.body.append(dialog);
  state.dialog = dialog;

  dialog.querySelector('#ctClose').addEventListener('click', () => closeCartridge());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !state.dialog || !state.dialog.classList.contains('is-on')) return;
    e.preventDefault();
    e.stopPropagation();
    closeCartridge();
  }, true);
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target === dialog) closeCartridge();
  });

  /* 游戏相册：添加 / 移除截图，用的是次元簿自己的附件表 */
  dialog.querySelector('#ctAlbum').addEventListener('change', async (e) => {
    const input = e.target.closest('input[type=file]');
    if (!input) return;
    const files = [...(input.files || [])];
    input.value = '';
    if (!files.length || !state.work) return;
    const w = getWork(state.work.id);
    if (!w) return;
    const shots = (w.shots || []).slice();
    for (const file of files) {
      try {
        const img = await saveReviewImage(file);
        if (img) shots.push({ id: img.id, caption: '' });
      } catch (error) {
        console.warn('截图保存失败', error);
      }
    }
    await saveWork(Object.assign({}, w, { shots }), detailsOf(w.id));
    state.work = getWork(w.id) || w;
    paintAlbum(state.work);
  });
  dialog.querySelector('#ctAlbum').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-shot-del]');
    if (!del || !state.work) return;
    e.preventDefault();
    const w = getWork(state.work.id);
    if (!w) return;
    const shots = (w.shots || []).filter((shot) => shot.id !== del.dataset.shotDel);
    await saveWork(Object.assign({}, w, { shots }), detailsOf(w.id));
    await deleteAttachments([del.dataset.shotDel]);
    state.work = getWork(w.id) || w;
    paintAlbum(state.work);
  });
  return dialog;
}

function rowHTML(label, value) {
  return '<div><dt>' + esc(label) + '</dt><dd>' + esc(String(value || EMPTY)) + '</dd></div>';
}

function fieldsHTML(w) {
  const d = detailsOf(w.id);
  const ex = latestExperience(w.id);
  const target = moneyOf(d, 'targetPrice');
  const rows = [
    ['目标价', target.text],
    ['上架时间', dayOf(d.shelfDate) || dayOf(w.createdAt)],
    ['购买日期', dayOf(d.buyDate)],
    ['购买渠道', d.purchaseChannel || d.source || ''],
    ['平台', d.platforms || platformLabel(w)],
    ['游戏类型', d.gameType || ''],
    ['游玩进度', ex ? progressText(typeDef(w.type), ex.progress) : ''],
    ['评分', w.rating ? '★ ' + ratingShort(w.rating) : '']
  ];
  return rows.map(([label, value]) => rowHTML(label, value)).join('');
}

function releaseHTML(w) {
  const d = detailsOf(w.id);
  const date = dayOf(d.releaseDate) || dayOf(d.airStart) || '';
  let html = '<h3>各地区发售日期</h3><dl>' + rowHTML('首发', date) + '</dl>';
  const src = safeUrl(d.link);
  if (src) {
    html += '<a class="ct-source" href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">查看发售来源 ↗</a>';
  }
  return html;
}

function paintAlbum(w) {
  const host = state.dialog && state.dialog.querySelector('#ctAlbum');
  if (!host || !w) return;
  const shots = w.shots || [];
  host.innerHTML = '<h3>游戏相册<small>' + (shots.length ? shots.length + ' 张' : '') + '</small></h3>' +
    (shots.length
      ? '<div class="ct-shots">' + shots.map((shot) =>
        '<figure class="ct-shot"><img src="' + esc(imageUrl(shot.id)) + '" alt="" loading="lazy">' +
        '<button type="button" class="ct-shot-del" data-shot-del="' + esc(shot.id) + '" aria-label="移除这张截图">×</button></figure>').join('') + '</div>'
      : '<p class="ct-album-empty">还没有截图。可以放几张有纪念意义的画面。</p>') +
    '<label class="ct-shot-add">＋ 添加截图<input type="file" accept="image/*" multiple hidden></label>';
}

export async function openCartridgeDetail(work) {
  if (!work) return;
  const w = getWork(work.id) || work;
  state.work = w;
  const dialog = ensureDialog();
  const spec = specOf(w);
  const isNS = spec.kind === 'ns1' || spec.kind === 'ns2';
  const mode = isNS ? 'ns' : 'box';
  const d = detailsOf(w.id);

  dialog.dataset.kind = spec.kind;
  dialog.dataset.mode = mode;
  dialog.querySelector('#ctChips').innerHTML =
    '<small>' + esc(KIND_LABEL[spec.kind]) + '</small>' +
    '<span>' + esc(statusText(w) || workStatus(w)) + '</span>';
  dialog.querySelector('#ctName').textContent = w.title || '';
  const orig = dialog.querySelector('#ctOrig');
  orig.textContent = w.originalTitle && w.originalTitle !== w.title ? w.originalTitle : '';
  orig.hidden = !orig.textContent;

  dialog.querySelector('#ctEdition').innerHTML =
    '<p>' + esc(KIND_LABEL[spec.kind]) + (platformLabel(w) ? ' · ' + esc(platformLabel(w)) : '') + '</p>' +
    (d.physicalEdition ? '<p>实体版本 · ' + esc(d.physicalEdition) + '</p>' : '') +
    '<p class="ct-by">' + esc([w.creator, w.year].filter(Boolean).join(' · ') || EMPTY) + '</p>';

  const money = moneyOf(d, 'buyPrice');
  dialog.querySelector('#ctMoneyLabel').textContent = '入手价';
  const moneyValue = dialog.querySelector('#ctMoneyValue');
  moneyValue.textContent = money.text;
  moneyValue.classList.toggle('is-empty', money.text === EMPTY);
  dialog.querySelector('#ctMoneyCur').textContent = money.cur;

  dialog.querySelector('#ctFields').innerHTML = fieldsHTML(w);
  dialog.querySelector('#ctRelease').innerHTML = releaseHTML(w);
  paintAlbum(w);

  const note = String(w.note || '').trim();
  const noteBox = dialog.querySelector('#ctNote');
  noteBox.hidden = !note;
  if (note) noteBox.querySelector('p').textContent = note;

  dialog.querySelector('#ctCode').textContent = spec.code || '';
  dialog.querySelector('#ctWearBox').hidden = !isNS;
  dialog.querySelector('#ctWearLabel').textContent = isNS ? '磨损度' : '磨损度';

  dialog.hidden = false;
  dialog.classList.add('is-on');
  document.body.classList.add('ct-locked');
  playCue('open-card');

  const stage = dialog.querySelector('#ctModel');
  const status = dialog.querySelector('#ctStatus');
  const slider = dialog.querySelector('#ctWear');
  const output = dialog.querySelector('#ctWearOut');
  stage.dataset.mode = mode;
  dialog.querySelectorAll('.ct-flat').forEach((n) => n.remove());
  status.textContent = '正在载入…';
  slider.disabled = true;

  const card = Object.assign({}, spec, { id: w.id, wear: 0 });

  if (mode === 'box') {
    try {
      if (state.ns) state.ns.close();
      const { BoxViewer } = await import('./box.js');
      if (state.work !== w || !dialog.classList.contains('is-on')) return;
      if (!state.box) state.box = new BoxViewer(stage, { kind: spec.kind, paint: paintFace });
      await state.box.show(spec);
      if (state.work !== w) return;
      status.textContent = '';
    } catch (error) {
      console.warn('盒装预览没能载入', error);
      status.textContent = '盒面预览不可用';
    }
    return;
  }

  try {
    if (state.box) state.box.close();
    const { CartridgeViewer } = await import('./viewer.js');
    if (state.work !== w || !dialog.classList.contains('is-on')) return;
    if (!state.ns) {
      state.ns = new CartridgeViewer(stage, {
        slider,
        output,
        onWearChange: async (id, level) => {
          const map = wearMap();
          map[id] = level;
          pref('album.ctWear', map);
          return true;
        }
      });
    }
    const wear = wearMap();
    card.wear = Number(wear[w.id]) || 0;
    const texture = paintFace(spec, state.ns.facePixels).catch(() => null);
    await state.ns.show(card, texture);
    if (state.work !== w) return;
    status.textContent = state.ns.drawFailed ? '贴上封面失败，显示素卡' : '';
    state.ns.wear.setReady(true);
    slider.disabled = !state.ns.wear.hasWearModel;
  } catch (error) {
    console.warn('卡带模型没能载入', error);
    if (state.work !== w) return;
    status.textContent = '当前设备只显示卡带正面';
    slider.disabled = true;
    const flat = await paintFace(spec, 900).catch(() => null);
    if (flat && state.work === w) {
      const box = document.createElement('div');
      box.className = 'ct-flat';
      box.append(flat);
      stage.append(box);
    }
  }
}

export function closeCartridge() {
  if (state.dialog && !state.dialog.hidden) {
    state.dialog.hidden = true;
    state.dialog.classList.remove('is-on');
    document.body.classList.remove('ct-locked');
    playCue('close-card');
  }
  if (state.ns) {
    try { state.ns.close(); } catch (e) { /* 忽略 */ }
  }
  if (state.box) {
    try { state.box.close(); } catch (e) { /* 忽略 */ }
  }
  state.work = null;
}

export function destroyShelf() {
  if (activeShelf) activeShelf.destroy();
  activeShelf = null;
}

window.addEventListener('hashchange', () => {
  if (state.dialog) closeCartridge();
  destroyShelf();
});

/* ==========================================================
   卡面绘制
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
  card: { h: 860 }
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
    /* 没有封面就贴一张素色标签纸，比留一块黑面更像实体卡带 */
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, ART.x * s, ART.y * s, ART.w * s, ART.h * s, ART.r * s);
    ctx.clip();
    const paper = ctx.createLinearGradient(0, ART.y * s, 0, (ART.y + ART.h) * s);
    paper.addColorStop(0, '#F2EEE3');
    paper.addColorStop(1, '#DFD9CB');
    ctx.fillStyle = paper;
    ctx.fillRect(ART.x * s, ART.y * s, ART.w * s, ART.h * s);
    writeTitle(ctx, spec.title, { s, size: 54, x: 74, bottom: 520, max: 524, color: '#2B2721' });
    ctx.restore();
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

/* ---------------- 其他平台：卡片 ---------------- */

/* 与收藏册里的标准卡同一套信息层级：封面在上，标题、状态行在下 */
async function paintCardKind(spec, width) {
  const art = spec.cover ? await load(spec.cover).catch(() => null) : null;
  const { canvas, ctx } = createCanvas(width, SIZE.card.h);
  if (!ctx) return null;
  const s = canvas.width / 672;
  const H = SIZE.card.h;
  const r = 24;
  const box = { x: 18, y: 18, w: 636, h: 640 };

  ctx.save();
  ctx.beginPath();
  roundRect(ctx, 0, 0, 672 * s, H * s, r * s);
  ctx.clip();
  ctx.fillStyle = '#191527';
  ctx.fillRect(0, 0, 672 * s, H * s);

  /* 封面 */
  ctx.save();
  ctx.beginPath();
  roundRect(ctx, box.x * s, box.y * s, box.w * s, box.h * s, 14 * s);
  ctx.clip();
  if (art) {
    drawFit(ctx, art, box, s, 'rgba(0,0,0,.3)');
  } else {
    const base = ctx.createLinearGradient(0, box.y * s, 672 * s, (box.y + box.h) * s);
    base.addColorStop(0, spec.tone || '#2a2240');
    base.addColorStop(1, '#171226');
    ctx.fillStyle = base;
    ctx.fillRect(box.x * s, box.y * s, box.w * s, box.h * s);
    const mark = String(spec.initial || spec.title || '·').slice(0, 1);
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + Math.round(200 * s) + 'px system-ui, "PingFang SC", sans-serif';
    ctx.fillText(mark, (box.x + box.w / 2) * s, (box.y + box.h / 2) * s);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  /* 标题与状态行 */
  const textTop = box.y + box.h + 6;
  writeTitle(ctx, spec.title || '', {
    s, size: 40, x: box.x, bottom: textTop + 60, max: box.w, color: '#F3EFFF'
  });
  if (spec.meta) {
    ctx.fillStyle = 'rgba(242,238,255,.54)';
    ctx.font = '500 ' + Math.round(23 * s) + 'px system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(spec.meta, box.x * s, (textTop + 96) * s, box.w * s);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,.13)';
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

/* ==========================================================
   陈列架
   陈列架的滑动、阻尼、扇形透视、悬停倾斜、光栅反光
   移植自 NS Vault（MIT，© 2026 GuLu-Mi）的 shelf.js / card-gloss.js，
   距离单位仍是「一张卡」，与桌面版陈列架一致。
   ========================================================== */

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/* ---------------- 光栅反光 ---------------- */

export function bindGloss(surface, hitTest, { touch = false } = {}) {
  let lit;
  let press;
  let holdTimer;
  let skipClick = false;
  const holdMs = 240;

  function clear() {
    if (lit) lit.classList.remove('ct-gloss-lit');
    lit = null;
  }
  function illuminate(face, event, finger) {
    if (lit !== face) clear();
    if (!face || !face.dataset.shell) return;
    if (!face.classList.contains('ct-gloss-face')) {
      face.style.setProperty('--ct-gloss-mask', 'url("' + face.dataset.shell + '")');
      face.classList.add('ct-gloss-face');
    }
    const bounds = face.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return clear();
    const c = (n) => Math.max(0, Math.min(1, n));
    const u = c((event.clientX - bounds.left) / bounds.width);
    const lift = finger ? Math.min(24, bounds.height * 0.13) : 0;
    const v = c((event.clientY - bounds.top - lift) / bounds.height);
    face.style.setProperty('--ct-gloss-position', ((u - 0.34) / 0.32 * 100).toFixed(2) + '% ' + ((v - 0.22) / 0.56 * 100).toFixed(2) + '%');
    face.classList.add('ct-gloss-lit');
    lit = face;
  }
  function holdMove(event) {
    if (press && press.inspecting && event.touches.length === 1 && event.cancelable) event.preventDefault();
  }
  function endHold() {
    clearTimeout(holdTimer);
    surface.removeEventListener('touchmove', holdMove);
  }
  function finish(event) {
    if (press && event.pointerId === press.id) {
      skipClick = press.inspecting || performance.now() - press.start >= holdMs;
      endHold();
      press = null;
    }
    clear();
  }

  surface.addEventListener('pointerdown', (event) => {
    endHold();
    skipClick = false;
    if (!event.isPrimary) { press = null; clear(); return; }
    if (!touch || event.pointerType === 'mouse') { clear(); return; }
    const face = hitTest(event);
    if (!face) return;
    press = { id: event.pointerId, face, start: performance.now(), x: event.clientX, y: event.clientY, inspecting: false };
    holdTimer = setTimeout(() => {
      if (!press) return;
      press.inspecting = true;
      surface.addEventListener('touchmove', holdMove, { passive: false });
      illuminate(face, event, true);
    }, holdMs);
  }, { passive: true });

  surface.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') {
      if (!event.buttons) illuminate(hitTest(event), event, false);
      return;
    }
    if (!press || press.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8 && !press.inspecting &&
      performance.now() - press.start < holdMs) {
      endHold();
      press = null;
      clear();
      return;
    }
    if (press.inspecting) illuminate(press.face, event, true);
  }, { passive: true });

  if (touch) {
    surface.addEventListener('contextmenu', (event) => { if (press) event.preventDefault(); });
    surface.addEventListener('click', (event) => {
      if (skipClick && event.detail) {
        skipClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(name, finish);
  surface.addEventListener('pointerleave', () => { if (!press) clear(); });
  surface.addEventListener('scroll', clear, { passive: true });
  return clear;
}

/* ---------------- 陈列架 ---------------- */

export class CartShelf {
  constructor(stage, cards, { onSelect = () => {}, onOpen = () => {}, onStep = () => {}, initial = 0 } = {}) {
    this.stage = stage;
    this.cards = cards;
    this.onSelect = onSelect;
    this.onOpen = onOpen;
    this.onStep = onStep;
    this.position = this.target = clamp(initial, 0, Math.max(0, cards.length - 1));
    this.speed = 0;
    this.damping = 19;
    this.hover = { index: -1, x: 0, y: 0 };
    this.tilts = cards.map(() => ({ x: 0, y: 0 }));
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.frame = 0;
    this.lastShown = -1;
    this.firstVisible = 0;
    this.lastVisible = -1;
    this.width = 200;

    const touch = matchMedia('(pointer: coarse)').matches;
    this.clearGloss = bindGloss(stage, (e) => {
      const cart = e.target.closest('.ct-cart');
      return cart ? cart.querySelector('.ct-face') : null;
    }, { touch });

    const resize = () => {
      if (!stage.clientWidth || !stage.clientHeight) return;
      this.width = Math.max(1, Math.min(stage.clientHeight * 0.52, stage.clientWidth * 0.34, 330));
      /* 桌面版陈列架的可视半径会一路排到窗口外；这里收一点，边上的卡交给渐隐处理 */
      this.visibleDistance = Math.min(2.5, 1 + (stage.clientWidth / 2 / this.width + 0.6) / 0.35);
      stage.style.setProperty('--ct-card-width', this.width + 'px');
      stage.style.setProperty('--ct-card-height', (this.width * 3.12 / 2.14) + 'px');
      this.wake();
    };
    resize();
    /* 保留 observer，destroy 时断开；否则书架重渲染会累积观察者 */
    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(stage);

    stage.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    stage.addEventListener('pointerdown', (e) => this.down(e));
    stage.addEventListener('pointermove', (e) => this.move(e));
    stage.addEventListener('pointerup', (e) => this.up(e));
    stage.addEventListener('pointercancel', () => this.cancel());
    stage.addEventListener('lostpointercapture', () => { if (this.pointer) this.cancel(); });
    stage.addEventListener('pointerleave', () => { this.hover.index = -1; this.wake(); });
    stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.select(this.target + (e.key === 'ArrowRight' ? 1 : -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.onOpen(Math.round(this.position));
      }
    });
    this.wake();
    this.onSelect(Math.round(this.position));
  }

  get count() { return this.cards.length; }

  bound(value) { return clamp(value, 0, this.cards.length - 1); }

  select(index, animate = true) {
    this.clearGloss();
    clearTimeout(this.wheelEnd);
    this.trackingWheel = false;
    const next = this.bound(Math.round(index));
    const moved = next !== this.target;
    this.target = next;
    if (!animate) {
      this.position = this.target;
      this.speed = 0;
    }
    if ((this.target - this.position) * this.speed <= 0) this.speed = 0;
    this.damping = 19;
    this.hover.index = -1;
    if (moved) this.onStep(this.target);
    this.wake();
  }

  wake() {
    if (this.frame) return;
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  draw(time) {
    this.frame = 0;
    if (!this.cards.length) return;
    const dt = clamp((time - this.lastFrame) / 1000, 0, 0.06);
    this.lastFrame = time;

    if (!this.pointer) {
      const offset = this.position - this.target;
      const v = this.speed + this.damping * offset;
      const decay = Math.exp(-this.damping * dt);
      const remain = (offset + v * dt) * decay;
      if (this.reduced.matches || remain * offset <= 0 || (Math.abs(remain) < 0.0006 && Math.abs(this.speed) < 0.025)) {
        this.position = this.target;
        this.speed = 0;
      } else {
        this.position = this.target + remain;
        this.speed = (this.speed - this.damping * v * dt) * decay;
      }
    }

    const shown = Math.round(this.position);
    if (shown !== this.lastShown) {
      this.lastShown = shown;
      this.onSelect(shown);
      /* 拖动时中心换卡也应有一步的音效，和桌面版一致 */
      if (this.pointer) this.onStep(shown);
    }
    let animating = this.position !== this.target && !this.pointer;
    const first = Math.max(0, Math.ceil(this.position - this.visibleDistance));
    const last = Math.min(this.cards.length - 1, Math.floor(this.position + this.visibleDistance));
    for (let i = this.firstVisible; i <= this.lastVisible; i++) {
      if (i >= first && i <= last) continue;
      this.cards[i].hidden = true;
      this.tilts[i].x = this.tilts[i].y = 0;
    }
    this.firstVisible = first;
    this.lastVisible = last;

    for (let index = first; index <= last; index++) {
      const element = this.cards[index];
      const d = index - this.position;
      const dist = Math.abs(d);
      const side = Math.sign(d);
      if (element.hidden) element.hidden = false;
      const near = Math.min(dist, 1);
      const turn = near * near * (3 - 2 * near);
      const hot = index === this.hover.index && !this.reduced.matches;
      const tilt = this.tilts[index];
      const follow = 1 - Math.exp(-dt / 0.075);
      const x = hot ? -this.hover.y * 7.4 : 0;
      const y = hot ? this.hover.x * 9.2 : 0;
      tilt.x += (x - tilt.x) * follow;
      tilt.y += (y - tilt.y) * follow;
      if (Math.abs(x - tilt.x) + Math.abs(y - tilt.y) > 0.025) animating = true;

      const dx = side * this.width * (0.94 * near + 0.35 * Math.max(0, dist - 1));
      const angle = -side * 55 * turn + tilt.y;
      const scale = 1 - turn * 0.086;
      element.style.zIndex = 1000 - Math.round(dist);
      /* 把背面外壳投到正面平面，和桌面版陈列架一样 */
      const kind = element.dataset.kind || 'ns1';
      const thickness = this.width * (kind === 'ps4' || kind === 'ps5' ? 0.085 : kind === 'card' ? 0.016 : 0.058);
      element.style.setProperty('--ct-depth-x', -thickness * Math.tan(angle * Math.PI / 180) + 'px');
      element.style.setProperty('--ct-depth-y', thickness * Math.tan(tilt.x * Math.PI / 180) + this.width * 0.004 + 'px');
      element.style.transform = 'translate(-50%,-50%) translateX(' + dx + 'px) perspective(' + (this.width * 4.2) + 'px) rotateY(' + angle + 'deg) rotateX(' + tilt.x + 'deg) scale(' + scale + ')';
    }
    if (animating) this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  wheel(e) {
    if (e.ctrlKey || this.pointer) return;
    e.preventDefault();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = horizontal ? e.deltaX : e.deltaY;
    if (!delta) return;
    this.clearGloss();
    const unit = Math.abs(delta) % 100 === 0 ? 100 : 120;
    const notch = e.deltaMode !== 0 || (!horizontal && Math.abs(delta) >= unit && Math.abs(delta) % unit === 0);
    if (notch) {
      const steps = e.deltaMode ? 1 : Math.max(1, Math.round(Math.abs(delta) / unit));
      this.select(this.target + Math.sign(delta) * steps);
      return;
    }
    const origin = this.trackingWheel ? this.target : this.position;
    this.target = this.bound(origin + delta / (this.width * 0.68));
    this.trackingWheel = true;
    this.hover.index = -1;
    this.damping = 38;
    if ((this.target - this.position) * this.speed < 0) this.speed = 0;
    clearTimeout(this.wheelEnd);
    this.wheelEnd = setTimeout(() => this.select(Math.round(this.target)), 130);
    this.wake();
  }

  down(e) {
    if (e.button !== 0 || this.pointer) return;
    this.select(Math.round(this.position));
    this.speed = 0;
    /* 鼠标点一下不该出现键盘焦点圈；键盘/触摸进来时再落焦点 */
    if (e.pointerType !== 'mouse') this.stage.focus({ preventScroll: true });
    const index = e.target.closest('.ct-cart')?.dataset.index;
    this.pointer = {
      id: e.pointerId, x: e.clientX, start: this.position, last: this.position,
      time: e.timeStamp, speed: 0, index: index === undefined ? -1 : Number(index), dragging: false
    };
    this.stage.setPointerCapture(e.pointerId);
  }

  move(e) {
    const p = this.pointer;
    if (p && p.id !== e.pointerId) return;
    if (p) {
      const dx = e.clientX - p.x;
      if (!p.dragging && Math.abs(dx) <= 4) return;
      p.dragging = true;
      const dt = Math.max(1 / 240, (e.timeStamp - p.time) / 1000);
      this.hover.index = -1;
      this.position = this.bound(p.start - dx / (this.width * 0.78));
      const speed = clamp((this.position - p.last) / dt, -24, 24);
      if (p.speed * speed < 0) p.speed = 0;
      p.speed += (speed - p.speed) * (1 - Math.exp(-dt / 0.036));
      p.last = this.position;
      p.time = e.timeStamp;
    } else {
      const el = e.target.closest('.ct-cart');
      this.hover.index = el ? Number(el.dataset.index) : -1;
      if (el) {
        const r = el.getBoundingClientRect();
        this.hover.x = clamp((e.clientX - r.left) / r.width - 0.5, -0.5, 0.5);
        this.hover.y = clamp((e.clientY - r.top) / r.height - 0.5, -0.5, 0.5);
      }
    }
    this.wake();
  }

  up(e) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    if (e.clientX !== p.x && (!p.dragging || Math.abs(this.bound(p.start - (e.clientX - p.x) / (this.width * 0.78)) - p.last) > 0.001)) this.move(e);
    this.pointer = null;
    if (p.dragging) {
      const speed = this.reduced.matches ? 0 : p.speed * Math.exp(-Math.max(0, (e.timeStamp - p.time) / 1000 - 0.018) / 0.036);
      const fast = Math.abs(speed) > 2.4;
      this.select(Math.round(this.position + speed * (fast ? 0.30 : 0.08)));
      this.damping = fast ? 8 : 19;
      this.speed = (speed * (this.target - this.position) > 0) ? speed : 0;
    } else if (p.index >= 0) {
      const centered = Math.round(this.position) === p.index;
      this.select(p.index);
      if (centered) this.onOpen(p.index);
    }
    this.wake();
  }

  cancel() {
    this.pointer = null;
    this.select(Math.round(this.position));
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.resizeObserver) { this.resizeObserver.disconnect(); this.resizeObserver = null; }
    if (this.clearGloss) { try { this.clearGloss(); } catch (e) { /* ignore */ } }
    this.cards = [];
  }
}
