/* ==========================================================
   次元簿 · 卡带模式 · 3D 卡带详情
   移植自 NS Vault（MIT，© 2026 GuLu-Mi）的 viewer.js：
   同一个相机视野、同一组灯光、同一套拖拽与双击复位。
   模型与卡面贴图来自 NS Vault 的 ns1 / ns2.glb。
   ========================================================== */

import * as THREE from '../../vendor/three/three.module.min.js';
import {
  CanvasTexture, DataArrayTexture, LinearFilter, Matrix4, RedFormat, RepeatWrapping, Vector2
} from '../../vendor/three/three.module.min.js';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/three/libs/meshopt_decoder.module.js';

/* ---------------- 磨损度（原 wear.js） ---------------- */

const GOLD_MATERIALS = new Set(['material7', 'material8', 'material10', 'material11']);
const SHELL_MATERIAL = 'material2';
const SCRATCH_CHANNELS = ['#f00', '#0f0', '#00f'];
const GOLD_INTERVALS = 24;

let goldTexture;
let shellTexture;

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function paintScratch(context, x, y, length, drift, width, strength, channel) {
  const ink = context.createLinearGradient(0, y, 0, y + length);
  const color = SCRATCH_CHANNELS[channel];
  ink.addColorStop(0, color + '0');
  ink.addColorStop(0.19, color + strength);
  ink.addColorStop(0.67, color + strength);
  ink.addColorStop(1, color + '0');
  context.strokeStyle = ink;
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(x, y);
  context.quadraticCurveTo(x + drift * 0.24, y + length * 0.43, x + drift, y + length);
  context.stroke();
}

function wearTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = 'lighter';
  context.lineCap = 'round';
  paint(context, width, height);
  return new CanvasTexture(canvas);
}

function goldScratchTexture() {
  const width = 512;
  const height = 448;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  context.lineCap = 'round';
  const random = randomSource(4217);
  const plane = width * height;
  const layers = new Uint8Array(plane * (GOLD_INTERVALS + 1));

  let drawn = 0;
  for (let layer = 1; layer <= GOLD_INTERVALS; layer++) {
    const level = layer / GOLD_INTERVALS;
    const total = Math.round(760 * level + 1200 * level ** 2 + 3480 * level ** 4);
    for (; drawn < total; drawn++) {
      const x = random() * width;
      const y = random() * height;
      const length = 15 + random() ** 1.5 * (102 + 66 * level);
      const drift = (random() - 0.5) * (5 + 5 * random());
      const lineWidth = 1.3 + (random() ** 2) * (1.65 + level * 1.1);
      const opacity = 0.27 + (0.32 + level * 0.20) * Math.sqrt(random());
      const xOffsets = x < 8 ? [0, width] : x > width - 8 ? [0, -width] : [0];
      const yOffsets = y + length + 2 > height ? [0, -height] : [0];
      for (const dx of xOffsets) {
        for (const dy of yOffsets) {
          const startY = y + dy;
          const ink = context.createLinearGradient(0, startY, 0, startY + length);
          ink.addColorStop(0, 'rgba(255,255,255,0)');
          ink.addColorStop(0.15, 'rgba(255,255,255,' + opacity + ')');
          ink.addColorStop(0.74, 'rgba(255,255,255,' + (opacity * 0.80) + ')');
          ink.addColorStop(1, 'rgba(255,255,255,0)');
          context.strokeStyle = ink;
          context.lineWidth = lineWidth;
          context.beginPath();
          context.moveTo(x + dx, startY);
          context.quadraticCurveTo(x + dx + drift * 0.18, startY + length * 0.53,
            x + dx + drift, startY + length);
          context.stroke();
        }
      }
    }
    const { data } = context.getImageData(0, 0, width, height);
    for (let i = 0; i < plane; i++) layers[layer * plane + i] = data[i * 4];
  }
  const texture = new DataArrayTexture(layers, width, height, GOLD_INTERVALS + 1);
  texture.format = RedFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function paintShell(context, width, height) {
  const random = randomSource(190);
  for (let i = 0; i < 19; i++) {
    const group = i < 6 ? 0 : i < 13 ? 1 : 2;
    const length = height * (0.08 + random() * 0.31);
    paintScratch(context, width * (0.12 + 0.73 * random()), height * (0.08 + 0.50 * random()),
      length, (random() - 0.5) * 6,
      2.5 + random() ** 2 * 4.0,
      (6 + Math.floor(random() * 10)).toString(16), group);
  }
}

const goldWear = `
  if (wearLevel > 0.0) {
    vec2 uv = (wearPoint.xy - vec2(-0.88, -1.38)) / vec2(1.76, 1.21) + wearOffset;
    float groove = scoreAt(uv);
    float lip = max(0.0, scoreAt(uv + vec2(0.0024, 0.0)) - groove);
    diffuseColor.rgb *= 1.0 - groove * 0.63 + lip * 0.29;
    float intact = 1.0 - smoothstep(0.49, 0.92, groove);
    diffuseColor.a *= intact;
    if (diffuseColor.a < 0.003) discard;
  }
`;

const shellWear = `
  if (wearLevel > 0.0) {
    vec3 plane = normalize(cross(dFdx(wearPoint), dFdy(wearPoint)));
    float side = smoothstep(0.976, 0.997, abs(plane.x));
    if (side > 0.0 && wearPoint.x > 0.907 && wearPoint.z < -0.062 &&
        wearPoint.z > -0.157 && wearPoint.y > -1.29 && wearPoint.y < -0.61) {
      vec2 uv = (wearPoint.zy - vec2(-0.153, -1.29)) / vec2(0.092, 0.68);
      float groove = scoreAt(uv);
      float lip = max(0.0, scoreAt(uv + vec2(0.031, 0.0)) - groove);
      diffuseColor.rgb *= 1.0 - groove * side * 0.48;
      diffuseColor.rgb += vec3(0.14, 0.133, 0.127) * lip * side;
    }
  }
`;

const goldSampler = `
uniform highp sampler2DArray wearTexture;

float scoreAt(vec2 uv) {
  float stage = wearLevel * ${GOLD_INTERVALS.toFixed(1)};
  float layer = floor(stage);
  float current = texture(wearTexture, vec3(uv, layer)).r;
  float next = texture(wearTexture, vec3(uv, min(layer + 1.0, ${GOLD_INTERVALS.toFixed(1)}))).r;
  return mix(current, next, fract(stage));
}
`;

const shellSampler = `
uniform sampler2D wearTexture;

float scoreAt(vec2 uv) {
  vec3 marks = texture2D(wearTexture, uv).rgb;
  float early = wearLevel * (1.85 - 0.85 * wearLevel);
  vec3 strength = vec3(early,
                       smoothstep(0.02, 0.81, wearLevel),
                       smoothstep(0.10, 0.98, wearLevel));
  return min(1.0, dot(marks, strength));
}
`;

function configureMaterial(material, wear, texture, mode) {
  const contacts = mode === 'gold';
  material.customProgramCacheKey = () => 'ct-wear-r9-' + mode;
  if (contacts) {
    material.transparent = true;
    material.depthWrite = false;
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wearLevel = wear.amount;
    shader.uniforms.wearRootInverse = wear.rootInverse;
    shader.uniforms.wearOffset = wear.offset;
    shader.uniforms.wearTexture = { value: texture };
    shader.vertexShader = `
uniform mat4 wearRootInverse;
varying vec3 wearPoint;
` + shader.vertexShader.replace('#include <begin_vertex>', `
#include <begin_vertex>
wearPoint = (wearRootInverse * modelMatrix * vec4(position, 1.0)).xyz;
`);
    shader.fragmentShader = `
uniform float wearLevel;
uniform vec2 wearOffset;
varying vec3 wearPoint;
` + (contacts ? goldSampler : shellSampler) +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' +
        (contacts ? goldWear : shellWear));
  };
  material.needsUpdate = true;
}

export class CartridgeWear {
  constructor(root, { slider = null, output = null } = {}) {
    this.root = root;
    this.amount = { value: 0 };
    this.rootInverse = { value: new Matrix4() };
    this.offset = { value: new Vector2() };
    this.preparedModels = new WeakSet();
    this.hasWearModel = false;
    this.slider = slider;
    this.output = output;
    this.percent = new Intl.NumberFormat('zh-CN', { style: 'percent' });
  }

  attach(model, card) {
    if (!this.preparedModels.has(model)) {
      const pinMaterials = new Set();
      const shellMaterials = new Set();
      model.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        const material = node.material;
        if (material.map && GOLD_MATERIALS.has(material.name)) pinMaterials.add(material);
        else if (material.name === SHELL_MATERIAL) shellMaterials.add(material);
      });
      if (pinMaterials.size && shellMaterials.size) {
        goldTexture ??= goldScratchTexture();
        shellTexture ??= wearTexture(128, 384, paintShell);
        for (const material of pinMaterials) configureMaterial(material, this, goldTexture, 'gold');
        for (const material of shellMaterials) configureMaterial(material, this, shellTexture, 'shell');
        this.preparedModels.add(model);
      }
    }
    this.hasWearModel = this.preparedModels.has(model);
    let seed = 2166136261;
    const identity = String(card.id || card.title || '');
    for (const character of identity) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
    const random = randomSource(seed);
    this.offset.value.set(random(), random());
    this.copyID = card.id;
    const saved = Number(card.wear);
    this.savedLevel = saved >= 0 && saved <= 100 ? saved : 0;
    this.set(this.savedLevel);
  }

  set(value) {
    const level = Math.min(100, Math.max(0, Math.round(value)));
    this.amount.value = level / 100;
    if (!this.slider || !this.output) return;
    this.slider.value = level;
    this.output.value = this.percent.format(this.amount.value);
    this.output.textContent = this.output.value;
    this.slider.setAttribute('aria-valuetext', this.output.value);
  }

  updateTransform() {
    if (!this.hasWearModel) return;
    this.root.updateWorldMatrix(true, false);
    this.rootInverse.value.copy(this.root.matrixWorld).invert();
  }

  setReady(ready) {
    if (this.slider) this.slider.disabled = !(ready && this.hasWearModel);
  }

  close() {
    this.setReady(false);
    this.set(0);
    this.copyID = null;
    this.savedLevel = 0;
    this.hasWearModel = false;
  }
}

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
