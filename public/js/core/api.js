// Inbuilt AI capability client. Every AI tool runs 100% locally in the browser with zero API keys and zero uploads.
export class ApiError extends Error {
  constructor(message, code = 'error', status = 0) { super(message); this.code = code; this.status = status; }
}

const LOCAL_TOOLS = {
  removeBackground: { label: 'AI subject cutout', desc: 'Multi-prototype OKLab border clustering, geodesic flood segmentation, and Guided Filter alpha matting.' },
  erase: { label: 'AI object remover', desc: 'Coarse-to-fine multi-scale PatchMatch texture synthesis that removes objects of any size.' },
  inpaint: { label: 'AI magic replace', desc: 'Erases the painted area and synthesizes prompt-driven artwork harmonised to photo lighting.' },
  upscale: { label: 'AI super-resolution (2×)', desc: 'Lanczos-3 + Iterative Back-Projection (IBP) super-resolution with edge-coherent crispening.' },
  outpaint: { label: 'AI photo expand', desc: 'Horizon- and seam-aware multi-band texture synthesis beyond the canvas edges.' },
  generateBackground: { label: 'AI scene background', desc: 'Procedural natural-language scene, sky, bokeh, aurora, floral, and studio backdrop generator.' },
  colorize: { label: 'AI photo colorizer', desc: 'Spatial-semantic sky/foliage/skin prior colorization with luminance-guided edge propagation.' },
  restore: { label: 'AI old photo restore', desc: 'Automatic morphological dust & scratch detection, inpainting, and faded cast recovery.' },
  retouch: { label: 'AI portrait retouch', desc: 'Skin-selective frequency-separation tone evening that preserves natural pore detail.' },
  makeSticker: { label: 'AI die-cut sticker', desc: 'Prompt-driven vector/canvas illustration synthesizer with extruded vinyl die-cut border.' },
  writeWishes: { label: 'AI card wish writer', desc: 'Context-weaving natural-language birthday wish generator across 7 languages.' },
};

function buildLocalCaps() {
  const tools = {};
  for (const [id, info] of Object.entries(LOCAL_TOOLS)) {
    tools[id] = {
      ...info,
      available: true,
      status: 'ready',
      local: true,
      provider: 'inbuilt',
      providerLabel: 'Inbuilt On-Device AI',
      limits: { maxPixels: 16_000_000, fastUpscale: { minSide: 24, maxSide: 2400, maxPixels: 4_200_000 } },
    };
  }
  return { tools, reachable: true, mode: 'inbuilt', apiKeysRequired: false, requiresToken: false };
}

export function createApi() {
  const caps = buildLocalCaps();
  return {
    ApiError,
    async capabilities() { return caps; },
    async tool(id) { return caps.tools[id] || { available: true, status: 'ready', local: true, provider: 'inbuilt', providerLabel: 'Inbuilt On-Device AI', label: id }; },
    get token() { return ''; },
    setToken() {},
    async hasConsent() { return true; },
    async rememberConsent() {},
    async forgetAllConsent() {},
  };
}
