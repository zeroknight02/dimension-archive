/* ==========================================================
   次元簿 · 实体陈列 · 盒装 / 标准卡的 3D 展示
   NS 卡带用真实模型（viewer.js），PS 盒装与其它平台的卡片
   用一块真正有厚度的 CSS 3D 板：能拖动旋转、双击复位。
   ========================================================== */

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export class BoxViewer {
  constructor(stage, { kind = 'card', paint } = {}) {
    this.stage = stage;
    this.kind = kind;
    /* 卡面画法由调用方传入，免得 box 反过来 import 入口造成循环 */
    this.paint = paint;
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    /* 静止时给一点角度，塑壳的厚度才看得出来（卡带是全 3D 模型，不需要） */
    this.home = { yaw: -16, pitch: 3 };
    this.yawAngle = this.home.yaw;
    this.pitchAngle = this.home.pitch;
    this.token = 0;
    this.pixelWidth = 0;

    const wrap = document.createElement('div');
    wrap.className = 'ct-box-wrap';
    const box = document.createElement('div');
    box.className = 'ct-box';
    box.dataset.kind = kind;
    box.innerHTML =
      '<div class="ct-box-face front"></div>' +
      '<div class="ct-box-face back"></div>' +
      '<div class="ct-box-edge right"></div>' +
      '<div class="ct-box-edge left"></div>' +
      '<div class="ct-box-edge top"></div>' +
      '<div class="ct-box-edge bottom"></div>';
    wrap.append(box);
    stage.append(wrap);
    this.wrap = wrap;
    this.box = box;
    this.front = box.querySelector('.front');

    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(stage);
    this.layout();
    this.bind();
  }

  bind() {
    const stage = this.stage;
    let pointer = null;
    let last = null;
    let tap = null;
    let lastTap = null;
    let motion = null;

    const apply = () => {
      this.box.style.transform = 'rotateX(' + this.pitchAngle.toFixed(3) + 'deg) rotateY(' + this.yawAngle.toFixed(3) + 'deg)';
    };
    this.apply = apply;

    const rotate = (dyaw, dpitch) => {
      motion = null;
      this.yawAngle = (this.yawAngle + dyaw) % 360;
      this.pitchAngle = clamp(this.pitchAngle + dpitch, -78, 78);
      apply();
    };

    const reset = (animate) => {
      if (animate && !this.reduceMotion.matches) {
        motion = {
          yaw: this.yawAngle - this.home.yaw,
          pitch: this.pitchAngle - this.home.pitch,
          start: performance.now(),
          duration: 320
        };
        this.step();
        return;
      }
      motion = null;
      this.yawAngle = this.home.yaw;
      this.pitchAngle = this.home.pitch;
      apply();
    };
    this.reset = reset;

    this.step = () => {
      if (!motion) return;
      const t = Math.min(1, Math.max(0, (performance.now() - motion.start) / motion.duration));
      const remain = (1 - t) ** 3;
      this.yawAngle = this.home.yaw + motion.yaw * remain;
      this.pitchAngle = this.home.pitch + motion.pitch * remain;
      apply();
      if (t >= 1) motion = null;
      else requestAnimationFrame(this.step);
    };

    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointer = e.pointerId;
      last = { x: e.clientX, y: e.clientY };
      motion = null;
      tap = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      if (e.pointerType !== 'mouse') stage.setPointerCapture(e.pointerId);
      stage.focus({ preventScroll: true });
    });
    stage.addEventListener('pointermove', (e) => {
      if (pointer == null || e.pointerId !== pointer || !last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      rotate(dx * 0.42, -dy * 0.28);
    });
    const finish = (e) => {
      if (pointer == null || (e && e.pointerId !== pointer)) return;
      pointer = null;
      last = null;
      if (!tap || !e || this.coarse === false) { tap = null; return; }
      const quick = e.timeStamp - tap.time < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12;
      if (quick && lastTap && e.timeStamp - lastTap.time < 420) {
        lastTap = null;
        reset(true);
      } else {
        lastTap = quick ? { time: e.timeStamp } : null;
      }
      tap = null;
    };
    stage.addEventListener('pointerup', finish);
    stage.addEventListener('pointercancel', () => { pointer = null; last = null; tap = null; });
    stage.addEventListener('dblclick', () => reset(this.coarse));
    stage.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
      if (!step) return;
      e.preventDefault();
      rotate(step[0], step[1]);
    });
  }

  layout() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (!w || !h) return;
    const ratio = this.kind === 'ps4' || this.kind === 'ps5' ? 866 / 672 : this.kind === 'card' ? 860 / 672 : 992 / 672;
    const height = Math.min(h * 0.72, w * 0.86 * ratio, 520);
    const width = height / ratio;
    this.width = width;
    this.height = height;
    this.depth = Math.max(10, Math.round(width * (this.kind === 'card' ? 0.035 : 0.105)));
    this.box.style.setProperty('--w', width + 'px');
    this.box.style.setProperty('--h', height + 'px');
    this.box.style.setProperty('--d', this.depth + 'px');
    this.apply?.();
    this.repaint();
  }

  async show(spec) {
    this.spec = spec;
    this.kind = spec.kind || this.kind;
    this.box.dataset.kind = this.kind;
    /* 换了一件就必须重画：宽度没变时 repaint 会以为已经画过 */
    this.pixelWidth = 0;
    this.layout();
  }

  async repaint() {
    if (!this.spec || !this.width || !this.paint) return;
    const width = Math.min(1344, Math.max(600, Math.ceil(this.width * devicePixelRatio * 1.25)));
    if (width === this.pixelWidth) return;
    this.pixelWidth = width;
    const token = ++this.token;
    let canvas = null;
    try { canvas = await this.paint(this.spec, width); }
    catch (error) { console.warn('实体卡面绘制失败', error); }
    if (token !== this.token || !canvas) return;
    this.front.replaceChildren(canvas);
  }

  close() {
    this.token++;
    this.front.replaceChildren();
    this.pixelWidth = 0;
  }

  dispose() {
    this.observer?.disconnect();
    this.wrap?.remove();
  }
}
