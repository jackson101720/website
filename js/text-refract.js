/**
 * TextRefract — GPU optical refraction, edge distortion, and luminance-reactive
 * discoloration where the live 3D STL intersects display typography.
 *
 * Keeps the semantic DOM <h1> selectable and accessible while rendering the
 * visual letters through a crisp HiDPI WebGL shader driven by the live 3D STL
 * framebuffer's silhouette and surface-lighting gradients.
 */

const VERT_SRC = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const FRAG_SRC = `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uTextTex;
  uniform sampler2D uStlTex;
  uniform vec2 uRes;
  uniform float uDpr;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec2 sampleField(vec2 uv, vec2 pxOffset) {
    vec4 s = texture2D(uStlTex, clamp(uv + pxOffset / uRes, 0.0, 1.0));
    return vec2(s.a, luma(s.rgb) * s.a);
  }

  float sampleText(vec2 uv) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
    return texture2D(uTextTex, uv).a;
  }

  // Smooth 8-tap ring sample to compute continuous optical gradients without jagged shards
  void ringGrad(vec2 uv, float radiusPx, out vec2 gradA, out vec2 gradL, out float avgA, out float avgL) {
    float r = radiusPx * uDpr;
    float d = r * 0.70710678;

    vec2 pE  = sampleField(uv, vec2( r,  0.0));
    vec2 pW  = sampleField(uv, vec2(-r,  0.0));
    vec2 pS  = sampleField(uv, vec2( 0.0,  r));
    vec2 pN  = sampleField(uv, vec2( 0.0, -r));
    vec2 pSE = sampleField(uv, vec2( d,  d));
    vec2 pSW = sampleField(uv, vec2(-d,  d));
    vec2 pNE = sampleField(uv, vec2( d, -d));
    vec2 pNW = sampleField(uv, vec2(-d, -d));

    gradA = vec2(
      (pE.x - pW.x) + 0.5 * ((pSE.x + pNE.x) - (pSW.x + pNW.x)),
      (pS.x - pN.x) + 0.5 * ((pSE.x + pSW.x) - (pNE.x + pNW.x))
    ) * 0.5;

    gradL = vec2(
      (pE.y - pW.y) + 0.5 * ((pSE.y + pNE.y) - (pSW.y + pNW.y)),
      (pS.y - pN.y) + 0.5 * ((pSE.y + pSW.y) - (pNE.y + pNW.y))
    ) * 0.5;

    avgA = (pE.x + pW.x + pS.x + pN.x + pSE.x + pSW.x + pNE.x + pNW.x) * 0.125;
    avgL = (pE.y + pW.y + pS.y + pN.y + pSE.y + pSW.y + pNE.y + pNW.y) * 0.125;
  }

  void main() {
    vec4 stl = texture2D(uStlTex, vUv);

    vec2 gA1, gL1, gA2, gL2;
    float avgA1, avgL1, avgA2, avgL2;
    ringGrad(vUv, 5.5,  gA1, gL1, avgA1, avgL1);
    ringGrad(vUv, 13.0, gA2, gL2, avgA2, avgL2);

    float stlSmoothA = stl.a * 0.34 + avgA1 * 0.42 + avgA2 * 0.24;
    float stlSmoothL = (luma(stl.rgb) * stl.a) * 0.34 + avgL1 * 0.42 + avgL2 * 0.24;

    // Early out when far from both text and STL
    float rawText = sampleText(vUv);
    if (rawText < 0.002 && stlSmoothA < 0.004) {
      discard;
    }

    // Smooth optical lens displacement along 3D silhouette & chamfer curvature
    vec2 smoothGrad = (gA1 * 0.55 + gA2 * 0.85) * 6.8 + (gL1 * 0.50 + gL2 * 0.80) * 5.8;
    vec2 warpPx = smoothGrad * uDpr;

    // Soft-knee clamp (tanh-like) prevents harsh discontinuities or torn shards
    float warpLen = length(warpPx);
    float maxWarp = 7.5 * uDpr;
    if (warpLen > 0.0001) {
      float softLen = maxWarp * (warpLen / (warpLen + maxWarp * 0.65));
      warpPx *= softLen / warpLen;
      warpLen = softLen;
    }

    vec2 dispUv = warpPx / uRes;
    vec2 sampleUv = vUv + dispUv;
    float textA = sampleText(sampleUv);

    if (textA < 0.004) {
      discard;
    }

    // Smooth overlap mask so the transition across the metal edge feels deeply integrated
    float overlap = smoothstep(0.06, 0.58, max(stl.a * 0.92, stlSmoothA));
    float stlLum = stl.a > 0.03 ? mix(stlSmoothL, luma(stl.rgb), 0.55) : stlSmoothL;

    // Crisp anti-aliased edge of the refracted letterform for the etched glass rim
    float eStep = 1.25 * uDpr;
    float tR = sampleText(sampleUv + vec2( eStep, 0.0) / uRes);
    float tL = sampleText(sampleUv + vec2(-eStep, 0.0) / uRes);
    float tD = sampleText(sampleUv + vec2( 0.0,  eStep) / uRes);
    float tU = sampleText(sampleUv + vec2( 0.0, -eStep) / uRes);
    float letterEdge = clamp(length(vec2(tR - tL, tD - tU)) * 1.15, 0.0, 1.0);

    // Outside STL: pure editorial white
    vec3 pureWhite = vec3(0.961, 0.961, 0.953);

    // Inside STL: smoked translucent discoloration + crisp frosted etched rim
    // Adapts continuously to the 3D metal's lighting so the part reads with physical depth
    float brightFactor = smoothstep(0.18, 0.62, stlLum);
    vec3 shadowFrost = vec3(0.70, 0.74, 0.80);
    vec3 brightSmoke = vec3(0.045, 0.050, 0.062);
    vec3 interiorFill = mix(shadowFrost, brightSmoke, brightFactor);

    // Subtle monochrome optical sheen along the refracted rim
    float rimIntensity = letterEdge * overlap * (0.42 + 0.44 * brightFactor);
    vec3 rimTint = vec3(0.88, 0.91, 0.96);

    // Subtle contact darkening right where the metal silhouette crosses a letter stroke
    float silContact = clamp(stlSmoothA * (1.0 - stlSmoothA) * 3.8, 0.0, 1.0);

    // Fill alpha softens slightly inside the STL so machined speculars visibly shine through
    float fillAlpha = mix(1.0, mix(0.50, 0.58, brightFactor), overlap);
    vec3 fillCol = mix(pureWhite, interiorFill, overlap);
    fillCol *= 1.0 - silContact * 0.16;

    // Composite etched frosted rim cleanly over the translucent smoked fill
    float outA = clamp(textA * fillAlpha + rimIntensity * 0.78, 0.0, 1.0);
    vec3 outCol = mix(fillCol, rimTint, clamp(rimIntensity * 0.88, 0.0, 1.0));

    gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), outA);
  }
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('[TextRefract] Shader error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export class TextRefract {
  constructor() {
    this._canvas = null;
    this._gl = null;
    this._ready = false;
    this._visible = true;
    this._managedEls = [];
    this._w = 1;
    this._h = 1;
    this._dpr = 1;

    this._textCanvas = document.createElement('canvas');
    this._textCtx = this._textCanvas.getContext('2d');

    this._init();
  }

  _init() {
    const existing = document.getElementById('stl-text-fx');
    if (existing) existing.remove();

    const canvas = document.createElement('canvas');
    canvas.id = 'stl-text-fx';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      pointerEvents: 'none',
      zIndex: '13'
    });
    document.body.appendChild(canvas);
    this._canvas = canvas;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      depth: false,
      stencil: false
    });
    if (!gl) {
      canvas.remove();
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      canvas.remove();
      return;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[TextRefract] Program link failed');
      canvas.remove();
      return;
    }

    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const makeTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    };

    this._gl = gl;
    this._prog = prog;
    this._textTex = makeTex();
    this._stlTex = makeTex();
    this._uTextTex = gl.getUniformLocation(prog, 'uTextTex');
    this._uStlTex = gl.getUniformLocation(prog, 'uStlTex');
    this._uRes = gl.getUniformLocation(prog, 'uRes');
    this._uDpr = gl.getUniformLocation(prog, 'uDpr');

    gl.uniform1i(this._uTextTex, 0);
    gl.uniform1i(this._uStlTex, 1);

    this._ready = true;
  }

  resize(w, h, dpr) {
    if (!this._ready) return;
    this._w = w;
    this._h = h;
    this._dpr = dpr;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this._canvas.width !== pw || this._canvas.height !== ph) {
      this._canvas.width = pw;
      this._canvas.height = ph;
    }
    this._gl.viewport(0, 0, pw, ph);
  }

  setVisible(visible) {
    this._visible = Boolean(visible);
    if (!this._canvas) return;
    this._canvas.style.opacity = this._visible ? '1' : '0';
    if (!this._visible && this._gl) {
      this._gl.clearColor(0, 0, 0, 0);
      this._gl.clear(this._gl.COLOR_BUFFER_BIT);
    }
  }

  updateTargets() {
    if (!this._ready || !this._w || !this._h) return false;

    // Release previously managed elements that may have left the DOM
    for (const old of this._managedEls) {
      if (!document.contains(old)) continue;
      old.classList.remove('is-fx-managed');
    }
    this._managedEls = [];

    const targets = [...document.querySelectorAll('[data-hash-target], [data-depth-target]')];
    const pw = Math.max(1, Math.round(this._w * this._dpr));
    const ph = Math.max(1, Math.round(this._h * this._dpr));
    const tc = this._textCanvas;
    if (tc.width !== pw || tc.height !== ph) {
      tc.width = pw;
      tc.height = ph;
    }

    const tctx = this._textCtx;
    tctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    tctx.clearRect(0, 0, this._w, this._h);
    tctx.fillStyle = '#ffffff';

    let drawn = false;
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize);
      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 0.95;
      tctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      if ('letterSpacing' in tctx) {
        tctx.letterSpacing = cs.letterSpacing !== 'normal' ? cs.letterSpacing : '0px';
      }
      tctx.textBaseline = 'alphabetic';

      const fullText = el.textContent.trim();
      const singleLine = cs.whiteSpace === 'nowrap' || r.height < lineHeight * 1.45;
      const lines = [];
      if (singleLine) {
        lines.push(fullText);
      } else {
        const words = fullText.split(/\s+/);
        let line = '';
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (line && tctx.measureText(test).width > r.width + 8) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);
      }

      const m = tctx.measureText(lines[0] || 'M');
      const asc = m.fontBoundingBoxAscent || fontSize * 0.78;
      const desc = m.fontBoundingBoxDescent || fontSize * 0.22;
      const firstBaseline = r.top + (lineHeight - (asc + desc)) * 0.5 + asc;

      lines.forEach((ln, idx) => {
        if (singleLine) {
          const measured = tctx.measureText(ln).width;
          const sx = measured > 0 ? r.width / measured : 1;
          tctx.save();
          tctx.translate(r.left, firstBaseline);
          tctx.scale(sx, 1);
          tctx.fillText(ln, 0, 0);
          tctx.restore();
        } else {
          tctx.fillText(ln, r.left, firstBaseline + idx * lineHeight);
        }
      });

      el.classList.add('is-fx-managed');
      this._managedEls.push(el);
      drawn = true;
    }

    const gl = this._gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._textTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);

    this._hasTargets = drawn;
    return drawn;
  }

  render(stlCanvas) {
    if (!this._ready || !this._visible || !this._hasTargets || !stlCanvas) return;
    const gl = this._gl;

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._stlTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, stlCanvas);

    gl.uniform2f(this._uRes, this._canvas.width, this._canvas.height);
    gl.uniform1f(this._uDpr, this._dpr);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  destroy() {
    for (const el of this._managedEls) {
      el.classList.remove('is-fx-managed');
    }
    this._managedEls = [];
    if (this._canvas && this._canvas.parentNode) {
      this._canvas.parentNode.removeChild(this._canvas);
    }
    this._ready = false;
  }
}
