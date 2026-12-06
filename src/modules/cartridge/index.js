/* ==========================================================
   次元簿 · 实体陈列（只在「收藏册 → 电子游戏」里生效）
   按作品平台自动切换外观：
   · NS / NS2  → 卡带（NS Vault 的外壳、陈列架与 3D 模型，
                 MIT，© 2026 GuLu-Mi）
   · PS4 / PS5 → 蓝色盒装
   · 其它平台  → 标准卡
   这里只负责把三种外观接到次元簿的作品数据上，不改动其它页面。
   ========================================================== */

import { getWork, coverUrl, detailsOf, latestExperience, workStatus, statusText } from '../../core/repo.js';
import { FIELDS, typeDef } from '../../core/schema.js';
import { pref, go } from '../../core/state.js';
import { esc, ratingShort, progressText, coverColor, initials } from '../../core/format.js';
import { faceElement, paintFace, shellURL } from './face.js';
import { CartShelf } from './shelf.js';

const CT_BASE = 'assets/cartridge/';

/* ---------------- 偏好 ---------------- */

export function cartModeOf(type) {
  const map = pref('album.cart') || {};
  return map[type] === 'cart';
}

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
  return {
    kind,
    gen: kind === 'ns2' ? 2 : 1,
    cover: coverUrl(w),
    code: kind === 'ns1' || kind === 'ns2' ? cardCode(w) : '',
    title: w.title || '',
    platform: platformLabel(w),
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
    '</div></div>';
}

let activeShelf = null;

export function bindCartridgeShelf(root, list) {
  const host = root.querySelector('#ct');
  if (!host) return;
  if (host.dataset.bound === '1') return;
  host.dataset.bound = '1';
  closeCartridge();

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

/* ---------------- 详情 ---------------- */

const state = { dialog: null, ns: null, box: null, work: null, mode: '' };

function ensureDialog() {
  if (state.dialog) return state.dialog;
  const dialog = document.createElement('div');
  dialog.className = 'ct-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', '实体详情');
  dialog.hidden = true;
  dialog.innerHTML = '<div class="ct-detail">' +
    '<div class="ct-model-pane"><strong class="ct-model-label" id="ctPaneLabel">实体详情</strong>' +
    '<div class="ct-model" id="ctModel" tabindex="0" aria-label="3D 实体：按住拖动旋转，双击复位">' +
    '<span class="ct-status" id="ctStatus" role="status"></span></div>' +
    '<span class="ct-model-code" id="ctCode"></span>' +
    '<div class="ct-wear" id="ctWearBox"><span class="ct-wear-row"><label for="ctWear">磨损度预览</label>' +
    '<output id="ctWearOut" for="ctWear">0%</output></span>' +
    '<input id="ctWear" type="range" min="0" max="100" step="1" value="0" aria-valuetext="0%" disabled></div>' +
    '</div>' +
    '<div class="ct-info"><div class="ct-info-head"><div class="ct-chips" id="ctChips"></div>' +
    '<button type="button" class="ct-close" id="ctClose" aria-label="关闭详情">' +
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
    '</button></div>' +
    '<h2 id="ctName"></h2><p id="ctOrig"></p><p id="ctBy" class="ct-by"></p>' +
    '<div class="ct-money" id="ctMoney" hidden><span>入手价</span><strong></strong></div>' +
    '<dl id="ctFields"></dl><div class="ct-detail-actions">' +
    '<button type="button" class="btn btn-ghost btn-sm" id="ctGoWork">打开作品档案</button></div>' +
    '</div></div>';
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
  dialog.querySelector('#ctGoWork').addEventListener('click', () => {
    const w = state.work;
    closeCartridge();
    if (w) go('#/work/' + w.id);
  });
  return dialog;
}

function rowsFor(w) {
  const d = detailsOf(w.id);
  const ex = latestExperience(w.id);
  const rows = [];
  const push = (label, value) => { if (value) rows.push([label, value]); };
  push((FIELDS.platforms || {}).l || '平台', d.platforms);
  push('游戏类型', d.gameType);
  push(typeDef(w.type).creator || '开发商', d.studio || w.creator);
  push('游玩进度', ex ? progressText(typeDef(w.type), ex.progress) : '');
  push('评分', w.rating ? '★ ' + ratingShort(w.rating) : '');
  push('入手日期', d.buyDate);
  push('购买渠道', d.purchaseChannel || d.source);
  push('备注', w.note);
  return rows;
}

export async function openCartridgeDetail(work) {
  if (!work) return;
  const w = getWork(work.id) || work;
  state.work = w;
  const dialog = ensureDialog();
  const spec = specOf(w);
  const isNS = spec.kind === 'ns1' || spec.kind === 'ns2';
  const mode = isNS ? 'ns' : 'box';

  dialog.dataset.kind = spec.kind;
  dialog.dataset.mode = mode;
  dialog.querySelector('#ctPaneLabel').textContent = KIND_LABEL[spec.kind] + ' 详情';
  dialog.querySelector('#ctChips').innerHTML =
    '<small>' + esc(typeDef(w.type).label) + '</small>' +
    '<span>' + esc(statusText(w) || workStatus(w)) + '</span>' +
    '<span class="ct-gen">' + esc(platformLabel(w) || KIND_LABEL[spec.kind]) + '</span>';
  dialog.querySelector('#ctName').textContent = w.title || '';
  const orig = dialog.querySelector('#ctOrig');
  orig.textContent = w.originalTitle && w.originalTitle !== w.title ? w.originalTitle : '';
  orig.hidden = !orig.textContent;
  dialog.querySelector('#ctBy').textContent = [w.creator, w.year].filter(Boolean).join(' · ') || '—';
  dialog.querySelector('#ctCode').textContent = spec.code || '';
  dialog.querySelector('#ctWearBox').hidden = !isNS;

  const price = priceOf(w);
  const money = dialog.querySelector('#ctMoney');
  money.hidden = !price;
  money.querySelector('strong').textContent = price;

  dialog.querySelector('#ctFields').innerHTML = rowsFor(w).map(([label, value]) =>
    '<div><dt>' + esc(label) + '</dt><dd>' + esc(String(value)) + '</dd></div>').join('');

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
      if (!state.box) state.box = new BoxViewer(stage, { kind: spec.kind });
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

export function destroyCartridge() {
  closeCartridge();
  destroyShelf();
  if (state.ns) {
    try {
      state.ns.observer?.disconnect();
      state.ns.renderer.dispose();
      state.ns.renderer.domElement.remove();
    } catch (e) { /* 忽略 */ }
    state.ns = null;
  }
  if (state.box) {
    try { state.box.dispose(); } catch (e) { /* 忽略 */ }
    state.box = null;
  }
  if (state.dialog) {
    state.dialog.remove();
    state.dialog = null;
  }
}

window.addEventListener('hashchange', () => {
  if (state.dialog) closeCartridge();
  destroyShelf();
});
