// Lightweight progress wrapper for inbuilt on-device AI jobs.
// Nothing ever leaves the browser — zero external servers, zero API keys, zero consent popups.
import { h, openDialog, toast } from './dom.js';

export async function runLocalAi(title, work) {
  const stage = h('p', { class: 'field-hint', role: 'status' }, 'Running inbuilt AI on this device…');
  const prog = openDialog({
    title: title || 'Working on this device…',
    size: 'sm',
    dismissible: false,
    body: h('div', { class: 'stack' },
      h('div', { class: 'progress indeterminate', role: 'progressbar', 'aria-label': 'Working' }, h('div', { class: 'progress-fill' })),
      stage,
      h('p', { class: 'field-hint' }, '100% local processing — your photo never leaves this browser.')),
  });
  try {
    await new Promise((r) => setTimeout(r, 24)); // allow dialog to paint smoothly before heavy pixel work
    return await work((msg) => { stage.textContent = msg; });
  } catch (e) {
    toast(e?.message || 'The inbuilt AI tool could not finish this step.', { type: 'error', timeout: 7000 });
    return null;
  } finally {
    prog.close('done');
  }
}

// Legacy alias kept so any caller importing runAiTool continues to resolve cleanly.
export const runAiTool = (_app, _toolId, opts = {}) => runLocalAi(opts?.title, opts?.work || (async () => null));
