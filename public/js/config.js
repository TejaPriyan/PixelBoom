// Branding and product settings. Change the name, tagline or colours here; everything else reads from this file.
export const BRAND = {
  name: 'PixelBloom Studio',      // working name - replace freely
  short: 'PixelBloom',
  tagline: 'Edit photos, design cards, make memories bloom.',
  colors: {
    primary: '#7a3cc9',           // buttons, selection, links
    primaryInk: '#ffffff',        // text on primary
    accent: '#ff6b8b',            // highlights, badges
    sun: '#ffc233',
    mint: '#2fbf9b',
    ink: '#2b2250',               // main text (light theme)
  },
  // Default colours offered in every colour picker (the photo's own palette is added when you use Palette Finder).
  swatches: ['#ffffff', '#2b2250', '#000000', '#ff6b8b', '#ffc233', '#2fbf9b', '#4fc3f7', '#7a3cc9', '#ff8a3d', '#e63946', '#f4d6e4', '#fff2cc'],
};

export const LIMITS = { maxLayers: 300, batchMax: 60 };

export function applyBrand() {
  const r = document.documentElement.style, c = BRAND.colors;
  r.setProperty('--c-primary', c.primary); r.setProperty('--c-primary-ink', c.primaryInk); r.setProperty('--c-accent', c.accent); r.setProperty('--c-sun', c.sun); r.setProperty('--c-mint', c.mint); r.setProperty('--c-ink', c.ink);
  document.title = `${BRAND.name}`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.primary);
}
