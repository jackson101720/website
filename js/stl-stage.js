/**
 * <stl-stage> — Interactive 3D STL showcase, optical headline refraction,
 * and edge-aware ASCII-mosaic cursor/inspector hash engine.
 *
 * Modes:
 *   mode="hero"      Full-viewport centerpiece with inertial drag-spin, click hash
 *                    sonar rings, optical edge refraction + discoloration on
 *                    [data-hash-target], and switchable cursor stims ('hash' | 'ripple' | 'thermal').
 *   mode="inspector" Dedicated project viewer with 360° orbit, zoom, double-click
 *                    reset, and display modes ('solid' | 'wireframe' | 'hash').
 */

import { TextRefract } from './text-refract.js';

const THREE_URL = 'https://unpkg.com/three@0.160.0/build/three.module.js';
let threePromise = null;
const loadThree = () => (threePromise ||= import(THREE_URL));

// Shared geometry cache across hero & inspector instances
const geoCache = new Map();

// Dashiell-inspired rich tonal glyph ramp + directional edge hashes
const RAMP = ' .,:;irsXA253hMHGS#9B&@';
const EDGE_GLYPHS = ['|', '/', '-', '\\'];
const ALL_GLYPHS = [...RAMP, ...EDGE_GLYPHS];
const EDGE_OFFSET = RAMP.length;
const TAN225 = Math.SQRT2 - 1; // ~0.4142 for 8-sector gradient quantization

const RAMP_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  RAMP_LUT[i] = Math.min(RAMP.length - 1, Math.floor((i / 255) * (RAMP.length - 1) + 0.5));
}

// Fast deterministic integer hash -> [0, 1)
function cellHash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function parseSTL(buffer, THREE) {
  const dv = new DataView(buffer);
  const isBinary = (() => {
    if (buffer.byteLength < 84) return false;
    const n = dv.getUint32(80, true);
    return 84 + n * 50 === buffer.byteLength;
  })();

  let positions;
  if (isBinary) {
    const n = dv.getUint32(80, true);
    positions = new Float32Array(n * 9);
    let off = 84;
    let p = 0;
    for (let i = 0; i < n; i++) {
      off += 12; // skip facet normal
      for (let v = 0; v < 9; v++) {
        positions[p++] = dv.getFloat32(off, true);
        off += 4;
      }
      off += 2; // attribute byte count
    }
  } else {
    const text = new TextDecoder().decode(buffer);
    const nums = [];
    const re = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
    let m;
    while ((m = re.exec(text))) {
      nums.push(+m[1], +m[2], +m[3]);
    }
    positions = new Float32Array(nums);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeBoundingBox();

  const size = new THREE.Vector3();
  geo.boundingBox.getSize(size);
  geo.center();
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  return {
    geo,
    triangles: Math.floor(positions.length / 9),
    dims: {
      x: Math.round(size.x * 10) / 10,
      y: Math.round(size.y * 10) / 10,
      z: Math.round(size.z * 10) / 10
    }
  };
}

// Machined titanium / gunmetal base RGB (deeper midtone for high-contrast studio shading)
const BASE_R = 0.64;
const BASE_G = 0.67;
const BASE_B = 0.72;

// Thermal ramp for upgraded cursor paint mode: metal -> ember -> vermilion -> white-gold
function thermalColor(h, out) {
  if (h <= 0.002) {
    out[0] = BASE_R;
    out[1] = BASE_G;
    out[2] = BASE_B;
    return;
  }
  const t = Math.min(1, h);
  if (t < 0.35) {
    const u = t / 0.35;
    out[0] = BASE_R + (0.82 - BASE_R) * u;
    out[1] = BASE_G + (0.20 - BASE_G) * u;
    out[2] = BASE_B + (0.10 - BASE_B) * u;
  } else if (t < 0.72) {
    const u = (t - 0.35) / 0.37;
    out[0] = 0.82 + (0.98 - 0.82) * u;
    out[1] = 0.20 + (0.50 - 0.20) * u;
    out[2] = 0.10 + (0.12 - 0.10) * u;
  } else {
    const u = (t - 0.72) / 0.28;
    out[0] = 0.98 + (1.0 - 0.98) * u;
    out[1] = 0.50 + (0.94 - 0.50) * u;
    out[2] = 0.12 + (0.76 - 0.12) * u;
  }
}

class STLStage extends HTMLElement {
  static get observedAttributes() {
    return ['mode', 'spin', 'stim', 'view-mode'];
  }

  constructor() {
    super();
    this._models = [];
    this._idx = -1;
    this._spin = 20;
    this._stim = 'hash'; // 'hash' | 'ripple' | 'thermal'
    this._viewMode = 'solid'; // inspector: 'solid' | 'wireframe' | 'hash'
    this._autoSpin = true;
    this._reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;

    // Inertial drag & orbit state
    this._dragging = false;
    this._dragMoved = false;
    this._dragStartX = 0;
    this._dragStartY = 0;
    this._lastDragX = 0;
    this._lastDragY = 0;
    this._velY = 0;
    this._velX = 0;
    this._pitch = 0;
    this._zoom = 4.35;
    this._targetZoom = 4.35;

    // Cursor stim state
    this._pointerNDC = null;
    this._pointerScreen = null;
    this._pointerDirty = false;
    this._pointerDown = false;
    this._bubbles = [];
    this._lastBubbleTime = 0;
    this._pulses = [];

    // Hash grid buffers
    this._cellW = 10;
    this._cellH = 15;
    this._cols = 0;
    this._rows = 0;
    this._textExact = null;
    this._textAura = null;
    this._targetsStale = true;
    this._hasTargets = false;
    this._overlayHidden = false;
  }

  connectedCallback() {
    if (this._init) return;
    this._init = true;

    this._mode = this.getAttribute('mode') || 'hero';
    this._spin = +(this.getAttribute('spin') || (this._mode === 'hero' ? 20 : 28));
    this._stim = this.getAttribute('stim') || 'hash';
    this._viewMode = this.getAttribute('view-mode') || 'solid';

    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          position: relative;
          width: 100%;
          height: 100%;
          overflow: hidden;
          touch-action: pan-y;
          cursor: grab;
        }
        :host(.is-dragging) {
          cursor: grabbing;
        }
        canvas.gl {
          display: block;
          width: 100%;
          height: 100%;
        }
        canvas.fx-local {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          z-index: 3;
        }
      </style>
      <canvas class="gl"></canvas>
      ${this._mode === 'inspector' ? '<canvas class="fx-local"></canvas>' : ''}
    `;

    if (this._mode === 'hero') {
      this._textRefract = new TextRefract();

      const existing = document.getElementById('stl-hash-overlay');
      if (existing) existing.remove();
      const overlay = document.createElement('canvas');
      overlay.id = 'stl-hash-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: '14'
      });
      document.body.appendChild(overlay);
      this._fx = overlay;
    } else {
      this._fx = this.shadowRoot.querySelector('canvas.fx-local');
    }

    this._fxCtx = this._fx.getContext('2d');
    this._smallCanvas = document.createElement('canvas');
    this._smallCtx = this._smallCanvas.getContext('2d', { willReadFrequently: true });

    this._bindEvents();
    this._start();
  }

  disconnectedCallback() {
    this._destroyed = true;
    clearInterval(this._cycleTimer);
    if (this._resizeObserver) this._resizeObserver.disconnect();
    if (this._renderer) {
      this._renderer.setAnimationLoop(null);
      this._renderer.dispose();
    }
    this._unbindEvents();
    if (this._textRefract) {
      this._textRefract.destroy();
      this._textRefract = null;
    }
    if (this._mode === 'hero' && this._fx && this._fx.parentNode) {
      this._fx.parentNode.removeChild(this._fx);
    }
  }

  attributeChangedCallback(name, _oldVal, newVal) {
    if (name === 'spin') this._spin = +newVal || 20;
    if (name === 'stim') this.setStimMode(newVal || 'hash');
    if (name === 'view-mode') this.setViewMode(newVal || 'solid');
  }

  /* ---- Public API ---- */

  setModels(models) {
    this._models = Array.isArray(models) ? models : [];
    this._idx = -1;
    clearInterval(this._cycleTimer);
    if (!this._models.length) return;
    if (this._scene) {
      this._showIndex(0);
      this._armCycle();
    }
  }

  nextModel() {
    if (this._models.length < 2) return;
    this._showIndex((this._idx + 1) % this._models.length);
    this._armCycle();
  }

  prevModel() {
    if (this._models.length < 2) return;
    this._showIndex((this._idx - 1 + this._models.length) % this._models.length);
    this._armCycle();
  }

  setStimMode(mode) {
    const valid = ['hash', 'ripple', 'thermal'];
    this._stim = valid.includes(mode) ? mode : 'hash';
    this._bubbles.length = 0;
    // Gently clear thermal colors if switching away from thermal
    if (this._stim !== 'thermal' && this._heat) {
      this._heat.fill(0);
      this._syncThermalColors();
    }
  }

  setViewMode(mode) {
    const valid = ['solid', 'wireframe', 'hash'];
    this._viewMode = valid.includes(mode) ? mode : 'solid';
    if (this._current) {
      this._current.material.wireframe = this._viewMode === 'wireframe';
    }
  }

  setAutoSpin(enabled) {
    this._autoSpin = Boolean(enabled);
  }

  resetView() {
    this._velX = 0;
    this._velY = 0;
    this._pitch = 0;
    this._targetZoom = this._mode === 'inspector' ? 3.85 : 4.35;
    if (this._pivot) {
      this._pivot.rotation.set(0, 0.35, 0);
    }
  }

  setOverlayVisible(visible) {
    this._overlayHidden = !visible;
    if (this._textRefract) {
      this._textRefract.setVisible(visible);
    }
    if (this._mode === 'hero' && this._fx) {
      this._fx.style.opacity = visible ? '1' : '0';
      if (!visible) {
        this._fxCtx?.clearRect(0, 0, this._fx.width, this._fx.height);
      }
    }
  }

  refreshTargets() {
    this._targetsStale = true;
  }

  triggerPulse(clientX, clientY) {
    const rect = this.getBoundingClientRect();
    const x = (clientX ?? rect.left + rect.width * 0.5) - rect.left;
    const y = (clientY ?? rect.top + rect.height * 0.5) - rect.top;
    this._pulses.push({
      x,
      y,
      born: performance.now(),
      maxRadius: Math.hypot(rect.width, rect.height) * 0.42
    });
    if (this._pulses.length > 5) this._pulses.shift();
  }

  /* ---- Pointer & Interaction Binding ---- */

  _bindEvents() {
    const target = this._mode === 'hero' ? window : this;

    this._onPointerDown = (e) => {
      if (this._mode === 'hero' && this._overlayHidden) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // Ignore clicks starting on interactive UI controls
      if (e.target && e.target.closest?.('a, button, input, select, .hero-hud, .site-nav, .inspector-controls')) {
        return;
      }
      this._dragging = true;
      this._pointerDown = true;
      this._dragMoved = false;
      this._dragStartX = e.clientX;
      this._dragStartY = e.clientY;
      this._lastDragX = e.clientX;
      this._lastDragY = e.clientY;
      this.classList.add('is-dragging');
    };

    this._onPointerMove = (e) => {
      if (this._mode === 'hero' && this._overlayHidden) return;
      const r = this.getBoundingClientRect();
      if (!r.width || !r.height) return;

      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      const inside = sx >= 0 && sx <= r.width && sy >= 0 && sy <= r.height;

      if (inside || this._dragging) {
        this._pointerScreen = { x: sx, y: sy };
        this._pointerNDC = {
          x: (sx / r.width) * 2 - 1,
          y: -(sy / r.height) * 2 + 1
        };
        this._pointerDirty = true;
      }

      if (this._dragging) {
        const dx = e.clientX - this._lastDragX;
        const dy = e.clientY - this._lastDragY;
        this._lastDragX = e.clientX;
        this._lastDragY = e.clientY;
        if (Math.hypot(e.clientX - this._dragStartX, e.clientY - this._dragStartY) > 5) {
          this._dragMoved = true;
        }
        const sens = this._mode === 'inspector' ? 0.0085 : 0.0075;
        this._velY = dx * sens * 26;
        this._velX = dy * sens * 20;
        if (this._pivot) {
          this._pivot.rotation.y += dx * sens;
          const pitchLimit = this._mode === 'inspector' ? 1.42 : 0.55;
          this._pitch = Math.max(-pitchLimit, Math.min(pitchLimit, this._pitch + dy * sens * 0.85));
          this._pivot.rotation.x = this._pitch;
        }
      } else if (inside && this._mode === 'hero' && this._stim === 'hash' && !this._reducedMotion) {
        const now = performance.now();
        if (now - this._lastBubbleTime > 22) {
          const prev = this._bubbles[this._bubbles.length - 1];
          const speed = prev ? Math.hypot(sx - prev.x, sy - prev.y) : 14;
          const radius = Math.min(115, Math.max(54, 52 + speed * 0.72));
          this._bubbles.push({ x: sx, y: sy, radius, born: now });
          if (this._bubbles.length > 16) this._bubbles.shift();
          this._lastBubbleTime = now;
        }
      }
    };

    this._onPointerUp = (e) => {
      if (!this._dragging) return;
      this._dragging = false;
      this._pointerDown = false;
      this.classList.remove('is-dragging');
      if (!this._dragMoved && this._mode === 'hero' && !this._overlayHidden) {
        this.triggerPulse(e.clientX, e.clientY);
      }
    };

    this._onWheel = (e) => {
      if (this._mode !== 'inspector') return;
      e.preventDefault();
      this._targetZoom = Math.max(2.3, Math.min(7.2, this._targetZoom + e.deltaY * 0.0028));
    };

    this._onDblClick = () => {
      if (this._mode === 'inspector') this.resetView();
    };

    this._onFontsReady = () => {
      this._targetsStale = true;
    };

    target.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    if (this._mode === 'inspector') {
      this.addEventListener('wheel', this._onWheel, { passive: false });
      this.addEventListener('dblclick', this._onDblClick);
    }
    document.fonts?.ready?.then(this._onFontsReady);
  }

  _unbindEvents() {
    const target = this._mode === 'hero' ? window : this;
    target.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.removeEventListener('wheel', this._onWheel);
    this.removeEventListener('dblclick', this._onDblClick);
  }

  /* ---- Glyph Atlas (5 contrast tiers, crisp HiDPI) ---- */

  _buildAtlas() {
    const pr = this._PR;
    const cw = Math.round(this._cellW * pr);
    const ch = Math.round(this._cellH * pr);
    const tiers = [
      'rgba(165, 172, 184, 0.88)', // 0: muted steel
      'rgba(218, 222, 228, 0.94)', // 1: machined silver
      'rgba(248, 248, 246, 1.00)', // 2: stark white
      'rgba(218, 244, 255, 1.00)', // 3: electric white-cyan glint
      'rgba(10, 10, 12, 1.00)'     // 4: dark glyph for inverted stutter cells
    ];

    const atlas = document.createElement('canvas');
    atlas.width = ALL_GLYPHS.length * cw;
    atlas.height = tiers.length * ch;
    const ctx = atlas.getContext('2d');
    const fontSize = Math.round(ch * 0.78);
    ctx.font = `500 ${fontSize}px 'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let t = 0; t < tiers.length; t++) {
      ctx.fillStyle = tiers[t];
      for (let g = 0; g < ALL_GLYPHS.length; g++) {
        const chStr = ALL_GLYPHS[g];
        if (chStr === ' ') continue;
        ctx.fillText(chStr, g * cw + cw * 0.5, t * ch + ch * 0.52);
      }
    }

    this._atlas = atlas;
    this._atlasCW = cw;
    this._atlasCH = ch;
  }

  /* ---- WebGL Setup & Main Loop ---- */

  async _start() {
    const THREE = (this._THREE = await loadThree());
    if (this._destroyed) return;

    const glCanvas = this.shadowRoot.querySelector('canvas.gl');
    const renderer = (this._renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    }));

    const PR = (this._PR = Math.min(window.devicePixelRatio || 1, 2));
    renderer.setPixelRatio(PR);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    const scene = (this._scene = new THREE.Scene());
    const cam = (this._cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100));
    this._zoom = this._mode === 'inspector' ? 3.85 : 4.35;
    this._targetZoom = this._zoom;
    cam.position.set(0, this._mode === 'inspector' ? 0.35 : 0.42, this._zoom);
    cam.lookAt(0, 0, 0);

    // High-contrast 4-point dark studio lighting for machined metal chiaroscuro
    scene.add(new THREE.HemisphereLight(0xb8c4d8, 0x0b0c10, 0.36));

    const key = new THREE.DirectionalLight(0xffffff, 2.85);
    key.position.set(4.6, 5.4, 4.2);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xd8ecff, 2.45);
    rim.position.set(-5.2, 2.6, -4.0);
    scene.add(rim);

    const fill = new THREE.DirectionalLight(0x6d7788, 0.46);
    fill.position.set(-1.2, -3.8, 2.8);
    scene.add(fill);

    this._pivot = new THREE.Group();
    if (this._mode === 'hero') {
      // Balanced slightly right/lower-center so lower silhouette sweeps across the display name
      this._pivot.position.set(0.08, -0.06, 0);
    }
    this._pivot.rotation.y = 0.52;
    scene.add(this._pivot);

    this._baseMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      metalness: 0.54,
      roughness: 0.30,
      flatShading: true,
      transparent: true,
      opacity: 1
    });

    this._ray = new THREE.Raycaster();
    this._buildAtlas();

    const resize = () => {
      const w = this.clientWidth || window.innerWidth || 1;
      const h = this.clientHeight || window.innerHeight || 1;
      this._w = w;
      this._h = h;
      renderer.setSize(w, h, false);

      // Keep >= 72 columns on narrow viewports just like dashiellbrooks.com
      const cellW = Math.max(7, Math.min(10, Math.floor(w / 76)));
      const cellH = Math.round(cellW * 1.52);
      if (cellW !== this._cellW || cellH !== this._cellH) {
        this._cellW = cellW;
        this._cellH = cellH;
        this._buildAtlas();
      }

      this._cols = Math.max(1, Math.ceil(w / this._cellW));
      this._rows = Math.max(1, Math.ceil(h / this._cellH));

      this._fx.width = Math.round(w * PR);
      this._fx.height = Math.round(h * PR);
      if (this._textRefract) {
        this._textRefract.resize(w, h, PR);
      }

      this._smallCanvas.width = this._cols;
      this._smallCanvas.height = this._rows;

      cam.aspect = w / h;
      if (this._mode === 'hero') {
        const aspectBoost = w < 780 ? 1.24 : 1.0;
        cam.position.z = 4.45 * aspectBoost;
        this._pivot.position.set(w < 780 ? 0 : 0.08, w < 780 ? 0.14 : -0.06, 0);
      }
      cam.updateProjectionMatrix();
      this._targetsStale = true;
    };

    this._resizeObserver = new ResizeObserver(resize);
    this._resizeObserver.observe(this);
    resize();

    let last = performance.now();
    const loop = (now) => {
      if (this._destroyed) return;
      const dt = Math.min(now - last, 64) / 1000;
      last = now;

      this._stepMotion(dt);
      this._stepFade(dt);
      this._stepMeshStim(dt);

      renderer.render(scene, cam);
      this._stepTextRefract(now);
      this._stepHashOverlay(now);
    };

    renderer.setAnimationLoop(loop);
    this._onVisibility = () => {
      if (this._destroyed) return;
      renderer.setAnimationLoop(document.hidden ? null : loop);
      last = performance.now();
    };
    document.addEventListener('visibilitychange', this._onVisibility);

    if (this._models.length) {
      this._showIndex(0);
      this._armCycle();
    }
  }

  _stepMotion(dt) {
    if (!this._pivot) return;

    if (this._mode === 'inspector') {
      this._zoom += (this._targetZoom - this._zoom) * Math.min(1, dt * 10);
      this._cam.position.z = this._zoom;
    }

    if (!this._dragging) {
      // Apply flicked momentum with velvety damping
      if (Math.abs(this._velY) > 0.001) {
        this._pivot.rotation.y += this._velY * dt;
        this._velY *= Math.exp(-3.6 * dt);
      }
      if (Math.abs(this._velX) > 0.001) {
        const limit = this._mode === 'inspector' ? 1.42 : 0.55;
        this._pitch = Math.max(-limit, Math.min(limit, this._pitch + this._velX * dt));
        this._velX *= Math.exp(-4.2 * dt);
      }

      // In hero mode, gently level out pitch back to 0 when released
      if (this._mode === 'hero' && Math.abs(this._pitch) > 0.0005) {
        this._pitch *= Math.exp(-2.8 * dt);
      }
      this._pivot.rotation.x = this._pitch;

      // Steady sculptural idle spin
      if (this._autoSpin && !this._reducedMotion) {
        this._pivot.rotation.y += ((Math.PI * 2) / this._spin) * dt;
      }
    }
  }

  _stepFade(dt) {
    if (!this._fade) return;
    this._fade.t += dt / 0.65;
    const k = Math.min(1, this._fade.t);
    if (this._fade.out) this._fade.out.material.opacity = 1 - k;
    if (this._fade.in) this._fade.in.material.opacity = k;
    if (k >= 1) {
      if (this._fade.out) this._pivot.remove(this._fade.out);
      this._fade = null;
    }
  }

  /* ---- Mesh-level Stims: Ripple & Thermal ---- */

  _stepMeshStim(dt) {
    if (this._mode !== 'hero' || !this._current || this._overlayHidden) return;
    const mesh = this._current;
    const geo = mesh.geometry;

    // 1. Raycast pointer when needed for ripple or thermal
    if ((this._stim === 'ripple' || this._stim === 'thermal') && this._pointerDirty && this._pointerNDC) {
      this._pointerDirty = false;
      this._ray.setFromCamera(this._pointerNDC, this._cam);
      const hits = this._ray.intersectObject(mesh, false);
      if (hits.length) {
        const local = mesh.worldToLocal(hits[0].point.clone());
        const radius = geo.boundingSphere.radius * (this._stim === 'ripple' ? 0.22 : 0.16);
        const r2 = radius * radius;
        const pos = geo.getAttribute('position');

        if (this._stim === 'ripple' && this._basePos && this._dispVel) {
          const strength = this._pointerDown ? 16.0 : 9.5;
          for (let i = 0; i < pos.count; i++) {
            const bx = this._basePos[i * 3];
            const by = this._basePos[i * 3 + 1];
            const bz = this._basePos[i * 3 + 2];
            const dx = bx - local.x;
            const dy = by - local.y;
            const dz = bz - local.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > r2) continue;
            const falloff = 1 - d2 / r2;
            this._dispVel[i] += falloff * falloff * strength * geo.boundingSphere.radius * 0.04;
          }
          this._rippleActive = true;
        } else if (this._stim === 'thermal' && this._heat) {
          const deposit = this._pointerDown ? 0.92 : 0.62;
          for (let i = 0; i < pos.count; i++) {
            const dx = pos.getX(i) - local.x;
            const dy = pos.getY(i) - local.y;
            const dz = pos.getZ(i) - local.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > r2) continue;
            const falloff = 1 - d2 / r2;
            this._heat[i] = Math.min(1, this._heat[i] + falloff * falloff * deposit);
          }
          this._thermalActive = true;
        }
      }
    }

    // 2. Integrate spring ripple physics (zero work when settled)
    if (this._rippleActive && this._basePos && this._baseNorm && this._disp && this._dispVel) {
      const pos = geo.getAttribute('position');
      const arr = pos.array;
      const maxDisp = geo.boundingSphere.radius * 0.12;
      let energy = 0;
      const stiff = 64.0;
      const damp = 6.2;

      for (let i = 0; i < pos.count; i++) {
        let d = this._disp[i];
        let v = this._dispVel[i];
        if (Math.abs(d) < 1e-5 && Math.abs(v) < 1e-5) continue;
        const acc = -stiff * d - damp * v;
        v += acc * dt;
        d = Math.max(-maxDisp, Math.min(maxDisp, d + v * dt));
        this._disp[i] = d;
        this._dispVel[i] = v;
        energy += Math.abs(d) + Math.abs(v);
        const i3 = i * 3;
        arr[i3] = this._basePos[i3] + this._baseNorm[i3] * d;
        arr[i3 + 1] = this._basePos[i3 + 1] + this._baseNorm[i3 + 1] * d;
        arr[i3 + 2] = this._basePos[i3 + 2] + this._baseNorm[i3 + 2] * d;
      }

      pos.needsUpdate = true;
      if (energy < 0.001) {
        arr.set(this._basePos);
        this._disp.fill(0);
        this._dispVel.fill(0);
        pos.needsUpdate = true;
        this._rippleActive = false;
      }
    }

    // 3. Cool thermal heat smoothly back to machined metal
    if (this._thermalActive && this._heat) {
      const cool = Math.exp(-0.42 * dt);
      let maxH = 0;
      for (let i = 0; i < this._heat.length; i++) {
        if (this._heat[i] > 0.001) {
          this._heat[i] *= cool;
          if (this._heat[i] > maxH) maxH = this._heat[i];
        } else {
          this._heat[i] = 0;
        }
      }
      this._syncThermalColors();
      if (maxH < 0.002) {
        this._heat.fill(0);
        this._syncThermalColors();
        this._thermalActive = false;
      }
    }
  }

  _syncThermalColors() {
    if (!this._current || !this._heat) return;
    const col = this._current.geometry.getAttribute('color');
    const out = [0, 0, 0];
    for (let i = 0; i < this._heat.length; i++) {
      thermalColor(this._heat[i], out);
      col.setXYZ(i, out[0], out[1], out[2]);
    }
    col.needsUpdate = true;
  }

  /* ---- Optical Headline Edge Refraction & Discoloration ---- */

  _stepTextRefract(now) {
    if (this._mode !== 'hero' || !this._textRefract || this._overlayHidden) return;
    if (this._targetsStale || now - (this._lastTargetScan || 0) > 900) {
      this._targetsStale = false;
      this._lastTargetScan = now;
      this._textRefract.updateTargets();
    }
    this._textRefract.render(this._renderer.domElement);
  }

  /* ---- Edge-Aware ASCII-Mosaic Cursor Wake, Click Sonar & Inspector Hash ---- */

  _stepHashOverlay(now) {
    const ctx = this._fxCtx;
    if (!ctx || !this._atlas || !this._current) return;

    const w = this._fx.width;
    const h = this._fx.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (this._mode === 'hero' && this._overlayHidden) return;
    if (this._mode === 'inspector' && this._viewMode !== 'hash') return;

    // Prune expired cursor wake bubbles & click sonar rings
    const bubbleLife = 1150;
    while (this._bubbles.length && now - this._bubbles[0].born > bubbleLife) {
      this._bubbles.shift();
    }
    const pulseLife = 880;
    while (this._pulses.length && now - this._pulses[0].born > pulseLife) {
      this._pulses.shift();
    }

    const fullHashInspector = this._mode === 'inspector' && this._viewMode === 'hash';
    const hasInteractiveFx = this._bubbles.length > 0 || this._pulses.length > 0;
    if (!fullHashInspector && !hasInteractiveFx) return;

    // Sample WebGL framebuffer at exact cell resolution (cols x rows)
    const cols = this._cols;
    const rows = this._rows;
    const sctx = this._smallCtx;
    sctx.clearRect(0, 0, cols, rows);
    sctx.drawImage(this._renderer.domElement, 0, 0, cols, rows);
    const px = sctx.getImageData(0, 0, cols, rows).data;

    const total = cols * rows;
    if (!this._lumaBuf || this._lumaBuf.length !== total) {
      this._lumaBuf = new Float32Array(total);
      this._alphaBuf = new Float32Array(total);
    }
    const lumaBuf = this._lumaBuf;
    const alphaBuf = this._alphaBuf;

    for (let i = 0; i < total; i++) {
      const p4 = i * 4;
      const a = px[p4 + 3] / 255;
      alphaBuf[i] = a;
      lumaBuf[i] = a > 0.02
        ? (0.2126 * px[p4] + 0.7152 * px[p4 + 1] + 0.0722 * px[p4 + 2]) * a
        : 0;
    }

    const cw = this._atlasCW;
    const ch = this._atlasCH;
    const tileW = Math.max(1, cw - 1);
    const tileH = Math.max(1, ch - 1);
    const cssCW = this._cellW;
    const cssCH = this._cellH;
    const tick = this._reducedMotion ? 0 : Math.floor(now / 85);

    const pickGlyph = (x, y, idx, tonalVal, jitterSeed, edgeThresh = 14) => {
      let gx = 0;
      let gy = 0;
      if (x > 0 && x < cols - 1 && y > 0 && y < rows - 1) {
        gx = lumaBuf[idx + 1] - lumaBuf[idx - 1];
        gy = lumaBuf[idx + cols] - lumaBuf[idx - cols];
      }
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag >= edgeThresh) {
        const ax = Math.abs(gx);
        const ay = Math.abs(gy);
        let dir;
        if (ax > ay * (1 / TAN225)) dir = 0; // '|'
        else if (ay > ax * (1 / TAN225)) dir = 2; // '-'
        else dir = (gx * gy > 0) ? 1 : 3; // '/' or '\'
        return EDGE_OFFSET + dir;
      }
      const jitter = (cellHash(x, y, jitterSeed) - 0.5) * 28;
      const l = Math.max(1, Math.min(250, Math.round(tonalVal + jitter)));
      return RAMP_LUT[l];
    };

    // ---- Inspector Full-Model Hash Mode ----
    if (fullHashInspector) {
      ctx.fillStyle = 'rgba(7, 7, 8, 0.92)';
      ctx.fillRect(0, 0, w, h);

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const idx = y * cols + x;
          const a = alphaBuf[idx];
          if (a < 0.05) continue;
          const lum = lumaBuf[idx];
          const bgV = Math.round(8 + lum * 0.25);
          ctx.fillStyle = `rgba(${bgV}, ${bgV + 2}, ${bgV + 5}, ${Math.min(0.96, a * 0.96)})`;
          ctx.fillRect(x * cw, y * ch, tileW, tileH);

          const glyph = pickGlyph(x, y, idx, lum * 0.92 + 12, tick, 14);
          const tier = lum > 170 ? 2 : lum > 95 ? 1 : 0;
          ctx.drawImage(this._atlas, glyph * cw, tier * ch, cw, ch, x * cw, y * ch, cw, ch);
        }
      }
      return;
    }

    // ---- Hero Mode: Cursor Hash Wake + Click Sonar Shockwaves ----
    for (let y = 0; y < rows; y++) {
      const cellCenterY = (y + 0.5) * cssCH;
      for (let x = 0; x < cols; x++) {
        const idx = y * cols + x;
        const stlA = alphaBuf[idx];
        if (stlA < 0.05) continue;

        const stlLum = lumaBuf[idx];
        const cellCenterX = (x + 0.5) * cssCW;

        let cursorStrength = 0;
        if (this._bubbles.length) {
          for (let b = 0; b < this._bubbles.length; b++) {
            const bub = this._bubbles[b];
            const age = (now - bub.born) / bubbleLife;
            if (age >= 1) continue;
            const life = 1 - age;
            const rad = bub.radius * (0.42 + 0.58 * life);
            const dx = cellCenterX - bub.x;
            const dy = (cellCenterY - bub.y) * 1.15;
            const dist = Math.hypot(dx, dy);
            if (dist < rad) {
              const s = (1 - dist / rad) * life;
              if (s > cursorStrength) cursorStrength = s;
            }
          }
        }

        let pulseStrength = 0;
        if (this._pulses.length) {
          for (let p = 0; p < this._pulses.length; p++) {
            const pul = this._pulses[p];
            const age = (now - pul.born) / pulseLife;
            if (age >= 1) continue;
            const ringR = pul.maxRadius * (1 - Math.pow(1 - age, 2.2));
            const band = 44 * (1 - age * 0.45);
            const dist = Math.hypot(cellCenterX - pul.x, cellCenterY - pul.y);
            const delta = Math.abs(dist - ringR);
            if (delta < band) {
              const s = (1 - delta / band) * (1 - age);
              if (s > pulseStrength) pulseStrength = s;
            }
          }
        }

        const boost = Math.max(cursorStrength, pulseStrength);
        if (boost < 0.08) continue;

        const pxX = x * cw;
        const pxY = y * ch;
        const v = Math.round(7 + stlLum * (0.20 + boost * 0.22));
        const alpha = Math.min(0.94, 0.46 + boost * 0.48);
        ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 8}, ${alpha})`;
        ctx.fillRect(pxX, pxY, tileW, tileH);

        const tonalVal = 24 + stlLum * 0.76 + boost * 58;
        const glyph = pickGlyph(x, y, idx, tonalVal, tick, 14);
        const tier =
          pulseStrength > 0.35 || cursorStrength > 0.52
            ? 3
            : stlLum < 68 || boost < 0.32
              ? 0
              : 1;

        ctx.drawImage(this._atlas, glyph * cw, tier * ch, cw, ch, pxX, pxY, cw, ch);
      }
    }
  }

  /* ---- Model Loading & Cycling ---- */

  _armCycle() {
    clearInterval(this._cycleTimer);
    if (this._mode === 'hero' && this._models.length > 1) {
      this._cycleTimer = setInterval(() => {
        this._showIndex((this._idx + 1) % this._models.length);
      }, 18000);
    }
  }

  async _showIndex(index) {
    if (!this._models.length || !this._THREE) return;
    const THREE = this._THREE;
    this._idx = index;
    const m = this._models[index];

    let entry = geoCache.get(m.src);
    if (!entry) {
      try {
        const res = await fetch(m.src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        entry = parseSTL(buf, THREE);
        geoCache.set(m.src, entry);
      } catch (err) {
        console.warn('[stl-stage] Failed to load STL:', m.src, err);
        return;
      }
    }
    if (this._destroyed) return;

    // Clone geometry per stage instance so ripple/thermal edits stay isolated
    const geo = entry.geo.clone();
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    const count = pos.count;

    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = BASE_R;
      colors[i * 3 + 1] = BASE_G;
      colors[i * 3 + 2] = BASE_B;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this._basePos = new Float32Array(pos.array);
    this._baseNorm = new Float32Array(norm.array);
    this._disp = new Float32Array(count);
    this._dispVel = new Float32Array(count);
    this._heat = new Float32Array(count);
    this._rippleActive = false;
    this._thermalActive = false;

    const targetRadius = this._mode === 'inspector' ? 1.44 : 1.38;
    const scale = targetRadius / geo.boundingSphere.radius;
    const mat = this._baseMat.clone();
    mat.wireframe = this._mode === 'inspector' && this._viewMode === 'wireframe';
    mat.opacity = this._current ? 0 : 1;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(scale);
    const rot = m.rotation || [-Math.PI / 2, 0, 0];
    mesh.rotation.set(rot[0] + (this._mode === 'hero' ? 0.22 : 0), rot[1], rot[2]);

    const prev = this._current;
    this._pivot.add(mesh);
    this._current = mesh;

    if (prev) {
      this._fade = { t: 0, in: mesh, out: prev };
    }

    this.dispatchEvent(
      new CustomEvent('modelchange', {
        detail: {
          model: m,
          index,
          total: this._models.length,
          triangles: entry.triangles,
          dims: entry.dims
        }
      })
    );
  }
}

if (!customElements.get('stl-stage')) {
  customElements.define('stl-stage', STLStage);
}

export { STLStage };
