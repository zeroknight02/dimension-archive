/* ==========================================================
   次元簿 · 卡带模式 · 3D 卡带详情
   移植自 NS Vault（MIT，© 2026 GuLu-Mi）的 viewer.js：
   同一个相机视野、同一组灯光、同一套拖拽与双击复位。
   模型与卡面贴图来自 NS Vault 的 ns1 / ns2.glb。
   ========================================================== */

import * as THREE from '../../vendor/three/three.module.min.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/three/libs/meshopt_decoder.module.js';
import { CartridgeWear } from './wear.js';

const MODEL_BASE = 'assets/cartridge/models/';
const models = new Map();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function modelFor(name, url) {
  if (!models.has(name)) {
    const pending = loader.loadAsync(url).then(({ scene }) => {
      /* SceneKit 导出的树脂色是 sRGB，glTF 要线性值 */
      const seen = new Set();
      scene.traverse((node) => {
        if (!node.isMesh) return;
        for (const m of [].concat(node.material)) {
          if (seen.has(m)) continue;
          seen.add(m);
          if (!m.map) m.color.convertSRGBToLinear();
          else { m.roughness = 0.42; m.metalness = 0.18; }
        }
      });
      const sticker = scene.getObjectByName('Sticker');
      const pos = sticker.geometry.getAttribute('position');
      const uv = [];
      for (let i = 0; i < pos.count; i++) uv.push(pos.getX(i) / 1.80 + 0.5, pos.getY(i) / 2.5125 + 0.5);
      sticker.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      sticker.material = new THREE.MeshBasicMaterial();
      return scene;
    }).catch((error) => {
      models.delete(name);
      throw error;
    });
    models.set(name, pending);
  }
  return models.get(name);
}

export class CartridgeViewer {
  constructor(stage, { slider = null, output = null, onWearChange = () => true } = {}) {
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.animateReset = this.coarse;
    this.mouseDragOnly = !this.coarse;
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.stage = stage;
    this.scene = new THREE.Scene();
    this.pitch = new THREE.Group();
    this.yaw = new THREE.Group();
    this.pitch.add(this.yaw);
    this.wear = new CartridgeWear(this.yaw, { slider, output });
    if (slider) {
      slider.addEventListener('input', () => {
        this.wear.set(slider.valueAsNumber);
        this.render();
      });
      slider.addEventListener('change', async () => {
        const { copyID, savedLevel } = this.wear;
        if (!copyID) return;
        const level = slider.valueAsNumber;
        if (await onWearChange(copyID, level)) {
          if (this.wear.copyID === copyID) this.wear.savedLevel = level;
        } else if (this.wear.copyID === copyID && slider.valueAsNumber === level) {
          this.wear.set(savedLevel);
          this.render();
        }
      });
    }
    this.scene.add(this.pitch);
    this.modelFieldOfView = 2 * Math.atan(2.22 / 20) * 180 / Math.PI;
    this.camera = new THREE.PerspectiveCamera(this.modelFieldOfView, 1, 0.1, 30);
    this.camera.position.z = 20.165;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xbabecc, 1.35));
    for (const [x, y, z, power] of [[-2, 3, 4, 2], [4, 1, 2, 0.9], [-1, 2, -3, 1.8]]) {
      const light = new THREE.DirectionalLight(0xfff6eb, power);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    this.renderer.domElement.addEventListener('webglcontextlost', () => this.onContextLost?.());
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.render();
      this.onContextRestored?.();
    });
    stage.append(this.renderer.domElement);
    this.renderer.domElement.className = 'ct-model-canvas';
    this.version = 0;
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(stage);

    const tracksPointer = (e) => e.pointerType !== 'mouse' || this.mouseDragOnly;
    let mouseReportsButtons = false;
    stage.addEventListener('pointermove', (e) => {
      if (tracksPointer(e) ? e.pointerId !== this.activePointer : this.activePointer != null) return;
      if (this.mouseDragOnly && e.pointerType === 'mouse' && mouseReportsButtons && !(e.buttons & 1)) {
        this.activePointer = this.last = null;
        return;
      }
      if (this.tapStart && Math.hypot(e.clientX - this.tapStart.x, e.clientY - this.tapStart.y) > 10) {
        this.tapStart = this.lastTap = null;
      }
      const last = this.last;
      this.last = { x: e.clientX, y: e.clientY };
      if (!last) return;
      const sensitivity = Math.PI / (stage.clientWidth * 0.48);
      this.rotate((e.clientX - last.x) * sensitivity, (e.clientY - last.y) * sensitivity * 0.52, e.pointerType);
    });
    stage.addEventListener('pointerdown', (e) => {
      if (tracksPointer(e)) {
        if (!e.isPrimary) return;
        if (e.pointerType === 'mouse' && (e.button !== 0 || this.activePointer != null)) return;
        this.activePointer = e.pointerId;
        if (e.pointerType === 'mouse') mouseReportsButtons = Boolean(e.buttons & 1);
        if (e.pointerType !== 'mouse') stage.setPointerCapture(e.pointerId);
      }
      this.returnMotion = null;
      if (this.animateReset && e.pointerType === 'touch') {
        this.tapStart = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      }
      if (e.pointerType === 'mouse') stage.focus({ preventScroll: true });
      this.last = { x: e.clientX, y: e.clientY };
    });
    stage.addEventListener('pointerleave', (e) => {
      if (this.mouseDragOnly && e.pointerType === 'mouse' && e.pointerId === this.activePointer) this.activePointer = null;
      if (this.activePointer == null) this.last = null;
    });
    const cancelPointer = (e) => {
      if (e.pointerId !== this.activePointer) return;
      this.activePointer = this.last = this.tapStart = this.lastTap = null;
    };
    stage.addEventListener('pointercancel', cancelPointer);
    stage.addEventListener('lostpointercapture', cancelPointer);
    stage.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.activePointer) return;
      this.activePointer = this.last = null;
      if (!this.animateReset || e.pointerType !== 'touch') return;
      const start = this.tapStart;
      const previous = this.lastTap;
      this.last = this.tapStart = this.lastTap = null;
      if (!start || e.timeStamp - start.time > 350 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
      if (previous && e.timeStamp - previous.time <= 400 && Math.hypot(e.clientX - previous.x, e.clientY - previous.y) <= 26) {
        this.doubleTapTime = e.timeStamp;
        this.reset(true);
      } else {
        this.lastTap = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      }
    });
    stage.addEventListener('dblclick', (e) => {
      if (this.animateReset && this.doubleTapTime != null && e.timeStamp - this.doubleTapTime < 450) return;
      this.reset(this.animateReset);
    });
    stage.addEventListener('keydown', (e) => {
      const delta = {
        ArrowLeft: [-Math.PI / 8, 0], ArrowRight: [Math.PI / 8, 0],
        ArrowUp: [0, -Math.PI / 12], ArrowDown: [0, Math.PI / 12]
      }[e.key];
      if (delta) {
        e.preventDefault();
        this.rotate(...delta, 'keyboard');
      }
    });
  }

  rotate(yaw, pitch) {
    this.returnMotion = null;
    this.yaw.rotation.y = (this.yaw.rotation.y + yaw) % (2 * Math.PI);
    this.pitch.rotation.x = Math.max(-1.32, Math.min(1.32, this.pitch.rotation.x + pitch));
    this.render();
  }

  reset(animate = false) {
    this.last = null;
    const yaw = Math.atan2(Math.sin(this.yaw.rotation.y), Math.cos(this.yaw.rotation.y));
    const pitch = this.pitch.rotation.x;
    const distance = Math.max(Math.abs(yaw), Math.abs(pitch));
    if (animate && !this.reduceMotion.matches && distance > 0.005) {
      this.returnMotion = { yaw, pitch, start: performance.now(), duration: 200 + 170 * distance / Math.PI };
    } else {
      this.returnMotion = null;
      this.yaw.rotation.y = this.pitch.rotation.x = 0;
    }
    this.render();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (!w || !h) return;
    const density = Math.min(devicePixelRatio, 3.5, Math.sqrt(2200000 / (w * h)));
    this.renderer.setDrawingBufferSize(w, h, density);
    this.camera.aspect = w / h;
    /* 留出旋转余量，又尽量填满面板 */
    const visibleHeight = Math.max(3.12 / 0.84, 2.14 / (0.80 * this.camera.aspect));
    this.camera.fov = 2 * Math.atan(visibleHeight / (2 * this.camera.position.z)) * 180 / Math.PI;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  get facePixels() {
    return Math.min(1344, Math.max(672, Math.ceil(this.renderer.domElement.height * 672 / 992)));
  }

  render() {
    if (this.frame || !this.stage.clientWidth) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = 0;
      const motion = this.returnMotion;
      if (motion) {
        const t = Math.min(1, Math.max(0, (time - motion.start) / motion.duration));
        const remaining = (1 - t) ** 3;
        this.yaw.rotation.y = motion.yaw * remaining;
        this.pitch.rotation.x = motion.pitch * remaining;
        if (t === 1) this.returnMotion = null;
      }
      this.wear.updateTransform();
      this.renderer.render(this.scene, this.camera);
      if (this.returnMotion) this.render();
    });
  }

  close() {
    this.version++;
    this.activePointer = this.last = this.returnMotion = null;
    this.tapStart = this.lastTap = this.doubleTapTime = null;
    this.wear.close();
    this.yaw.clear();
    if (this.texture) this.texture.dispose();
    this.texture = null;
    this.drawFailed = false;
  }

  async show(card, img, greenPCB = false) {
    this.close();
    const version = this.version;
    this.generation = card.gen;
    this.drawFailed = false;
    this.reset();
    this.resize();
    const name = 'ns' + (card.gen === 2 ? 2 : 1);
    const variant = greenPCB && card.gen === 1 ? 'ns1-green' : name;
    const loadModel = (id) => modelFor(id, MODEL_BASE + id + '.glb');
    const model = await loadModel(variant).catch(() => loadModel(name)).catch((error) => {
      if (variant !== name) throw error;
      throw error;
    });
    if (version !== this.version) return;
    const material = model.getObjectByName('Sticker').material;
    material.map = null;
    material.color.setHex(0x292929);
    material.needsUpdate = true;
    this.wear.attach(model, card);
    this.yaw.add(model);
    this.render();
    const image = await Promise.resolve(img).catch(() => null);
    if (version !== this.version) return;
    if (image) {
      try {
        if (this.applyFace(material, image)) return;
      } catch (error) { /* 贴图失败就保持素卡 */ }
    }
    this.drawFailed = true;
  }

  applyFace(material, img) {
    const label = document.createElement('canvas');
    label.width = Math.round(576 * img.width / 672);
    label.height = Math.round(804 * img.height / 992);
    const context = label.getContext('2d');
    if (!context) return false;
    context.drawImage(img, 48 * img.width / 672, 71 * img.height / 992, label.width, label.height, 0, 0, label.width, label.height);
    this.texture = new THREE.CanvasTexture(label);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    material.map = this.texture;
    material.color.setHex(0xffffff);
    material.needsUpdate = true;
    this.render();
    return true;
  }
}
