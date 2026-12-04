// Tool registry: the order here is the order in the rail. A tool is { id, label, title, icon, group, help, panel(ctx), enter?, exit?, overlay?, pointer?, ... }.
import select from './select.js';
import adjust from './adjust.js';
import filters from './filters.js';
import text from './text.js';
import elements from './elements.js';
import frames from './frames.js';
import background from './background.js';
import crop from './crop.js';
import cutout from './cutout.js';
import effects from './effects.js';
import privacy from './privacy.js';
import enhance from './enhance.js';
import eraser from './eraser.js';
import aistudio from './aistudio.js';
import collage from './collage.js';
import resize from './resize.js';
import palette from './palette.js';

export const TOOLS = [select, crop, adjust, filters, enhance, cutout, effects, eraser, privacy, palette, text, elements, frames, background, collage, resize, aistudio];
export const TOOL_MAP = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
