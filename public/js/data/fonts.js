// Fonts bundled with the app (all SIL Open Font License; licence texts are in public/fonts/licenses/).
// To add a font: copy the .ttf into public/fonts, add an @font-face rule in css/fonts.css, and list it here.
export const FONTS = [
  { id: 'Poppins', label: 'Poppins', style: 'Friendly sans', weights: [400, 500, 700], italic: false },
  { id: 'Montserrat', label: 'Montserrat', style: 'Modern sans', weights: [300, 400, 500, 600, 700, 800, 900], italic: true },
  { id: 'Lora', label: 'Lora', style: 'Elegant serif', weights: [400, 500, 600, 700], italic: true },
  { id: 'Crimson Text', label: 'Crimson Text', style: 'Classic book serif', weights: [400, 700], italic: true },
  { id: 'Anton', label: 'Anton', style: 'Tall poster headline', weights: [400], italic: false },
  { id: 'Archivo Black', label: 'Archivo Black', style: 'Heavy display', weights: [400], italic: false },
  { id: 'Comic Relief', label: 'Comic Relief', style: 'Playful rounded', weights: [400, 700], italic: false },
];
export const FONT_MAP = Object.fromEntries(FONTS.map((f) => [f.id, f]));
export const fontStack = (id) => `"${FONT_MAP[id] ? id : 'Poppins'}", "Helvetica Neue", Arial, sans-serif`;

// Make sure a face is loaded before drawing or exporting text with it.
export async function ensureFonts(list) {
  if (!document.fonts) return;
  const jobs = [];
  for (const { font, weight = 400, italic = false } of list) jobs.push(document.fonts.load(`${italic ? 'italic ' : ''}${weight} 32px "${font}"`).catch(() => {}));
  await Promise.all(jobs);
}
