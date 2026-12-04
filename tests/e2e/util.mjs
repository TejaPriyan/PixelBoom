// Small helpers shared by the browser tests.
import path from 'node:path';
import { fixturesDir } from './harness.mjs';

export const fx = (name) => path.join(fixturesDir, name);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Home screen → "Start with a photo" → the editor with that photo open.
export async function startWithPhoto(page, base, file = 'scene.jpg') {
  await page.goto(base + '/'); await page.waitForSelector('.hero');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hero button:has-text("Start with a photo")')]);
  await chooser.setFiles(fx(file));
  await page.waitForSelector('.ed canvas.stage');
  await page.waitForFunction(() => window.__pb?.editor.doc.layers.some((l) => l.type === 'image'));
  await settle(page);
}

// Wait for the stage to finish drawing (draft pass, then final pass).
export const settle = (page, ms = 450) => page.waitForTimeout(ms);

// Average brightness / colourfulness of what the stage canvas is showing for the design area.
export const stageStats = (page) => page.evaluate(() => {
  const { stage } = window.__pb.current, d = window.__pb.editor.doc, c = stage.canvas, g = c.getContext('2d'), dpr = stage.dpr;
  const [x0, y0] = stage.toScreen(0, 0), [x1, y1] = stage.toScreen(d.width, d.height);
  const X = Math.max(0, Math.round(x0 * dpr)), Y = Math.max(0, Math.round(y0 * dpr));
  const W = Math.min(c.width, Math.round(x1 * dpr)) - X, H = Math.min(c.height, Math.round(y1 * dpr)) - Y;
  const data = g.getImageData(X, Y, W, H).data; let lum = 0, sat = 0, n = 0;
  for (let i = 0; i < data.length; i += 16) { const r = data[i], gg = data[i + 1], b = data[i + 2]; lum += 0.299 * r + 0.587 * gg + 0.114 * b; sat += Math.max(r, gg, b) - Math.min(r, gg, b); n++; }
  return { lum: lum / n, sat: sat / n };
});

// Where a layer's centre / a handle is on the page (CSS pixels), for mouse interaction.
export const screenPoint = (page, id, handle = null) => page.evaluate(async ([layerId, hd]) => {
  const { handlePoints } = await import('/js/core/geometry.js');
  const { stage } = window.__pb.current, l = window.__pb.editor.doc.layers.find((x) => x.id === layerId), r = stage.canvas.getBoundingClientRect();
  const [px, py] = hd ? handlePoints(l, 30 / stage.view.scale)[hd] : [l.x, l.y], [sx, sy] = stage.toScreen(px, py);
  return { x: r.left + sx, y: r.top + sy };
}, [id, handle]);

export const layers = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__pb.editor.doc.layers)));
export const layerOf = async (page, type) => (await layers(page)).filter((l) => l.type === type);

// Set a range slider the way a user would (input events while dragging, then change on release).
export const setRange = (locator, value) => locator.evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, value);

// Tools are named by their label under the icon in the rail.
export const clickTool = (page, label) => page.click(`.rail button.tool:has(> span:text-is("${label}"))`);
