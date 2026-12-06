/* ==========================================================
   次元簿 · 卡带模式 · 陈列架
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
      this.width = Math.max(1, Math.min(stage.clientHeight * 0.5, stage.clientWidth * 0.4, 310));
      this.visibleDistance = 1 + (stage.clientWidth / 2 / this.width + 0.6) / 0.35;
      stage.style.setProperty('--ct-card-width', this.width + 'px');
      stage.style.setProperty('--ct-card-height', (this.width * 3.12 / 2.14) + 'px');
      this.wake();
    };
    resize();
    new ResizeObserver(resize).observe(stage);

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
    this.cards = [];
  }
}
