// Zero-dependency WebGL2 GPU accelerator for real-time color grading (tone, WB, curves, 8-channel HSL, filters, vignette, grain).
// Automatically falls back to CPU applyPipeline() whenever spatial CPU passes are active or WebGL2 is unavailable.
import { DEFAULT_ADJUST, FILTER_MAP, clamp, buildComposedCurveLuts, buildHslLuts, isNeutralHsl } from './imaging.js';

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;
uniform sampler2D u_curveLut;
uniform sampler2D u_hslLut;

uniform vec2 u_res;
uniform float u_exGain;
uniform float u_br;
uniform float u_cf;
uniform vec3 u_wb;
uniform vec2 u_shHi;
uniform float u_sat;
uniform float u_vib;
uniform int u_hasCurve;
uniform int u_hasHsl;

uniform float u_fGray;
uniform vec3 u_fGrayMix;
uniform float u_fSepia;
uniform float u_fDuotone;
uniform vec3 u_fDuoSh;
uniform vec3 u_fDuoHi;
uniform float u_fSplit;
uniform vec3 u_fSplSh;
uniform vec3 u_fSplHi;
uniform float u_fFade;

uniform float u_vig;
uniform float u_grain;
uniform float u_seed;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + u_seed * 0.0137);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hslToRgb(float h, float s, float l) {
  float c = (1.0 - abs(2.0 * l - 1.0)) * s;
  float hp = h / 60.0;
  float x = c * (1.0 - abs(mod(hp, 2.0) - 1.0));
  float m = l - 0.5 * c;
  vec3 rgb = vec3(0.0);
  if (hp < 1.0) rgb = vec3(c, x, 0.0);
  else if (hp < 2.0) rgb = vec3(x, c, 0.0);
  else if (hp < 3.0) rgb = vec3(0.0, c, x);
  else if (hp < 4.0) rgb = vec3(0.0, x, c);
  else if (hp < 5.0) rgb = vec3(x, 0.0, c);
  else rgb = vec3(c, 0.0, x);
  return rgb + m;
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  vec3 c = src.rgb;

  // Exposure, brightness, contrast
  if (u_exGain != 1.0) {
    c = pow(max(vec3(0.0), pow(max(c, vec3(0.0)), vec3(2.2)) * u_exGain), vec3(1.0 / 2.2));
  }
  c = clamp((c + u_br - 0.5) * u_cf + 0.5, 0.0, 1.0);

  // White balance
  c *= u_wb;

  // Shadows & highlights
  if (u_shHi.x != 0.0 || u_shHi.y != 0.0) {
    float l = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float d = u_shHi.x * 0.42 * (1.0 - l) * (1.0 - l) + u_shHi.y * 0.38 * l * l;
    c += d;
  }

  // Curves LUT
  if (u_hasCurve == 1) {
    vec3 cc = clamp(c, 0.0, 1.0);
    c.r = texture(u_curveLut, vec2((cc.r * 255.0 + 0.5) / 256.0, 0.5)).r;
    c.g = texture(u_curveLut, vec2((cc.g * 255.0 + 0.5) / 256.0, 0.5)).g;
    c.b = texture(u_curveLut, vec2((cc.b * 255.0 + 0.5) / 256.0, 0.5)).b;
  }

  // Saturation
  if (u_sat != 1.0) {
    float y = dot(c, vec3(0.299, 0.587, 0.114));
    c = vec3(y) + (c - vec3(y)) * u_sat;
  }

  // Vibrance (chroma-adaptive with warm skin protection)
  if (u_vib != 0.0) {
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float avg = (c.r + c.g + c.b) / 3.0;
    float satCur = mx > 0.0 ? (mx - mn) / mx : 0.0;
    float skin = (u_vib > 0.0 && c.r > c.g && c.g > c.b) ? clamp(1.0 - (c.r - c.g) * 0.7, 0.45, 1.0) : 1.0;
    float amtV = u_vib * (1.0 - satCur) * skin * 0.85;
    c += (c - vec3(avg)) * amtV;
  }

  // 8-channel HSL mixer
  if (u_hasHsl == 1) {
    vec3 cc = clamp(c, 0.0, 1.0);
    float mx = max(cc.r, max(cc.g, cc.b));
    float mn = min(cc.r, min(cc.g, cc.b));
    float ch = mx - mn;
    if (ch > 0.004) {
      float h = (mx == cc.r) ? ((cc.g - cc.b) / ch + (cc.g < cc.b ? 6.0 : 0.0))
              : (mx == cc.g) ? ((cc.b - cc.r) / ch + 2.0)
              : ((cc.r - cc.g) / ch + 4.0);
      h *= 60.0;
      vec3 dHSL = texture(u_hslLut, vec2((mod(h, 360.0) + 0.5) / 360.0, 0.5)).rgb * 2.0 - 1.0;
      float w = ch / (ch + 0.04);
      float l = (mx + mn) * 0.5;
      float s = l > 0.5 ? ch / (2.0 - mx - mn) : ch / (mx + mn);
      float nh = mod(h + dHSL.x * 30.0 * w + 360.0, 360.0);
      float dsW = dHSL.y * w;
      s = clamp(dsW >= 0.0 ? s + (1.0 - s) * dsW * 0.75 : s * (1.0 + dsW), 0.0, 1.0);
      l = clamp(l + dHSL.z * 0.25 * s * w, 0.0, 1.0);
      c = hslToRgb(nh, s, l);
    }
  }

  // Filter looks
  if (u_fGray > 0.0) {
    float y = dot(c, u_fGrayMix);
    c = mix(c, vec3(y), u_fGray);
  }
  if (u_fSepia > 0.0) {
    vec3 sep = vec3(
      0.393 * c.r + 0.769 * c.g + 0.189 * c.b,
      0.349 * c.r + 0.686 * c.g + 0.168 * c.b,
      0.272 * c.r + 0.534 * c.g + 0.131 * c.b
    );
    c = mix(c, sep, u_fSepia);
  }
  if (u_fDuotone > 0.0) {
    float y = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
    c = mix(c, mix(u_fDuoSh, u_fDuoHi, y), u_fDuotone);
  }
  if (u_fSplit > 0.0) {
    float l = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
    vec3 tint = mix(u_fSplSh, u_fSplHi, l) - 0.5;
    float o = dot(tint, vec3(0.299, 0.587, 0.114));
    c += (tint - o) * (u_fSplit * 0.55);
  }
  if (u_fFade > 0.0) {
    float lift = u_fFade * (38.0 / 255.0);
    c = vec3(lift) + c * (1.0 - lift);
  }

  c = clamp(c, 0.0, 1.0);

  // Vignette
  if (u_vig != 0.0) {
    vec2 n = v_uv * 2.0 - 1.0;
    float f = smoothstep(0.35, 1.05, length(n) / 1.41421356);
    if (f > 0.0) {
      float a = abs(u_vig);
      if (u_vig < 0.0) c *= 1.0 - a * 0.85 * f;
      else c += (1.0 - c) * (a * 0.7 * f);
    }
  }

  // Deterministic film grain
  if (u_grain > 0.0) {
    float gs = max(1.0, floor(max(u_res.x, u_res.y) / 1100.0 + 0.5));
    vec2 cell = floor(vec2(v_uv.x * u_res.x, (1.0 - v_uv.y) * u_res.y) / gs);
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    float n = (hash12(cell) * 2.0 - 1.0) * (u_grain * (42.0 / 255.0)) * (1.0 - pow(abs(2.0 * l - 1.0), 2.0) * 0.7);
    c += n;
  }

  outColor = vec4(clamp(c, 0.0, 1.0), src.a);
}`;

let state = null;
let disabled = false;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); return null; }
  return s;
}

function initGpu() {
  if (disabled) return null;
  if (state) return state;
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') { disabled = true; return null; }
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false });
    if (!gl) { disabled = true; return null; }
    canvas.addEventListener?.('webglcontextlost', (e) => { e.preventDefault?.(); state = null; disabled = true; });
    const vs = compile(gl, gl.VERTEX_SHADER, VERT), fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) { disabled = true; return null; }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); disabled = true; return null; }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const makeTex = (filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
      return t;
    };
    const texSrc = makeTex(gl.NEAREST), texCurve = makeTex(gl.NEAREST), texHsl = makeTex(gl.LINEAR);
    const u = {};
    for (const name of [
      'u_tex', 'u_curveLut', 'u_hslLut', 'u_res', 'u_exGain', 'u_br', 'u_cf', 'u_wb', 'u_shHi',
      'u_sat', 'u_vib', 'u_hasCurve', 'u_hasHsl', 'u_fGray', 'u_fGrayMix', 'u_fSepia',
      'u_fDuotone', 'u_fDuoSh', 'u_fDuoHi', 'u_fSplit', 'u_fSplSh', 'u_fSplHi', 'u_fFade',
      'u_vig', 'u_grain', 'u_seed',
    ]) u[name] = gl.getUniformLocation(prog, name);

    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    state = { canvas, gl, prog, vao, texSrc, texCurve, texHsl, u, maxTex, curveBuf: new Uint8Array(256 * 4), hslBuf: new Uint8Array(360 * 4) };
    return state;
  } catch {
    disabled = true;
    return null;
  }
}

export function canUseGpu(opts = {}) {
  if (disabled) return false;
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') return false;
  if (opts.focus) return false;
  const filter = typeof opts.filter === 'string' ? FILTER_MAP[opts.filter] : opts.filter || null;
  const amt = clamp(opts.filterAmount ?? 100, 0, 100) / 100;
  const p = { ...DEFAULT_ADJUST, ...(opts.adjust || {}) };
  if (filter && amt > 0 && filter.adjust) for (const k in filter.adjust) p[k] = (p[k] || 0) + filter.adjust[k] * amt;
  if (p.denoise > 0 || p.smooth > 0 || p.blur > 0 || p.clarity !== 0 || p.dehaze > 0 || p.sharpness > 0) return false;
  return true;
}

// Runs the color/curves/HSL/filter/vignette/grain pass on GPU and draws result onto `dstCanvas`. Returns true on success.
export function applyPipelineGpu(dstCanvas, opts = {}) {
  if (!canUseGpu(opts)) return false;
  const s = initGpu();
  if (!s) return false;
  const w = dstCanvas.width, h = dstCanvas.height;
  if (!w || !h || w > s.maxTex || h > s.maxTex) return false;

  const { gl, u } = s;
  if (gl.isContextLost()) { state = null; disabled = true; return false; }

  const filter = typeof opts.filter === 'string' ? FILTER_MAP[opts.filter] : opts.filter || null;
  const amt = clamp(opts.filterAmount ?? 100, 0, 100) / 100;
  const p = { ...DEFAULT_ADJUST, ...(opts.adjust || {}) };
  const f = filter && amt > 0 ? filter : null;
  if (f && f.adjust) for (const k in f.adjust) p[k] = (p[k] || 0) + f.adjust[k] * amt;

  try {
    if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.useProgram(s.prog);
    gl.bindVertexArray(s.vao);

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.texSrc);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dstCanvas);
    gl.uniform1i(u.u_tex, 0);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const curveLuts = buildComposedCurveLuts(opts.curves);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, s.texCurve);
    if (curveLuts) {
      for (let i = 0; i < 256; i++) { s.curveBuf[i * 4] = curveLuts.r[i]; s.curveBuf[i * 4 + 1] = curveLuts.g[i]; s.curveBuf[i * 4 + 2] = curveLuts.b[i]; s.curveBuf[i * 4 + 3] = 255; }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, s.curveBuf);
    }
    gl.uniform1i(u.u_curveLut, 1);
    gl.uniform1i(u.u_hasCurve, curveLuts ? 1 : 0);

    const hasHsl = !isNeutralHsl(opts.hsl);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, s.texHsl);
    if (hasHsl) {
      const hl = buildHslLuts(opts.hsl);
      for (let i = 0; i < 360; i++) {
        s.hslBuf[i * 4] = Math.round((clamp(hl.dH[i], -1, 1) * 0.5 + 0.5) * 255);
        s.hslBuf[i * 4 + 1] = Math.round((clamp(hl.dS[i], -1, 1) * 0.5 + 0.5) * 255);
        s.hslBuf[i * 4 + 2] = Math.round((clamp(hl.dL[i], -1, 1) * 0.5 + 0.5) * 255);
        s.hslBuf[i * 4 + 3] = 255;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 360, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, s.hslBuf);
    }
    gl.uniform1i(u.u_hslLut, 2);
    gl.uniform1i(u.u_hasHsl, hasHsl ? 1 : 0);

    const exGain = Math.pow(2, (p.exposure / 100) * 2), br = (p.brightness / 100) * 0.3, ct = p.contrast / 100;
    const cf = ct >= 0 ? 1 + ct * 1.1 : 1 + ct * 0.85;
    const t = p.temperature / 100, ti = p.tint / 100;
    gl.uniform2f(u.u_res, w, h);
    gl.uniform1f(u.u_exGain, exGain);
    gl.uniform1f(u.u_br, br);
    gl.uniform1f(u.u_cf, cf);
    gl.uniform3f(u.u_wb, 1 + t * 0.2 + ti * 0.06, 1 - ti * 0.14, 1 - t * 0.2 + ti * 0.06);
    gl.uniform2f(u.u_shHi, p.shadows / 100, p.highlights / 100);
    gl.uniform1f(u.u_sat, 1 + p.saturation / 100);
    gl.uniform1f(u.u_vib, (p.vibrance || 0) / 100);

    const gmix = f?.grayMix || [0.299, 0.587, 0.114];
    gl.uniform1f(u.u_fGray, f?.gray ? f.gray * amt : 0);
    gl.uniform3f(u.u_fGrayMix, gmix[0], gmix[1], gmix[2]);
    gl.uniform1f(u.u_fSepia, f?.sepia ? f.sepia * amt : 0);
    gl.uniform1f(u.u_fDuotone, f?.duotone ? amt : 0);
    gl.uniform3f(u.u_fDuoSh, (f?.duotone?.shadow?.[0] || 0) / 255, (f?.duotone?.shadow?.[1] || 0) / 255, (f?.duotone?.shadow?.[2] || 0) / 255);
    gl.uniform3f(u.u_fDuoHi, (f?.duotone?.highlight?.[0] || 0) / 255, (f?.duotone?.highlight?.[1] || 0) / 255, (f?.duotone?.highlight?.[2] || 0) / 255);
    gl.uniform1f(u.u_fSplit, f?.split ? f.split.strength * amt : 0);
    gl.uniform3f(u.u_fSplSh, (f?.split?.shadow?.[0] || 0) / 255, (f?.split?.shadow?.[1] || 0) / 255, (f?.split?.shadow?.[2] || 0) / 255);
    gl.uniform3f(u.u_fSplHi, (f?.split?.highlight?.[0] || 0) / 255, (f?.split?.highlight?.[1] || 0) / 255, (f?.split?.highlight?.[2] || 0) / 255);
    gl.uniform1f(u.u_fFade, f?.fade ? f.fade * amt : 0);

    gl.uniform1f(u.u_vig, (p.vignette || 0) / 100);
    gl.uniform1f(u.u_grain, (p.grain || 0) / 100);
    gl.uniform1f(u.u_seed, Number(opts.seed ?? 1));

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const g2d = dstCanvas.getContext('2d');
    g2d.save(); g2d.globalCompositeOperation = 'copy'; g2d.drawImage(s.canvas, 0, 0); g2d.restore();
    return true;
  } catch {
    return false;
  }
}
