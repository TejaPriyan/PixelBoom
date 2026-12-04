// Inbuilt AI registry: every AI tool in PixelBloom Studio runs 100% locally via inbuilt algorithms with zero API keys.
export const INBUILT_PROVIDER = 'inbuilt';
export const INBUILT_LABEL = 'Inbuilt On-Device AI';

export const TOOL_INFO = {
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

export function describeCapabilities() {
  const tools = {};
  for (const [id, info] of Object.entries(TOOL_INFO)) {
    tools[id] = {
      ...info,
      available: true,
      status: 'ready',
      local: true,
      provider: INBUILT_PROVIDER,
      providerLabel: INBUILT_LABEL,
      limits: { maxPixels: 16_000_000, fastUpscale: { minSide: 24, maxSide: 2400, maxPixels: 4_200_000 } },
    };
  }
  return { tools, mode: 'inbuilt', apiKeysRequired: false, requiresToken: false };
}
