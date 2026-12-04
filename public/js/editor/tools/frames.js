// Frames: decorative borders drawn around the whole canvas.
import { h, icon, button, slider, colorField, section, live } from '../helpers.js';
import { miniCanvas } from '../mini.js';

const FRAMES = [['simple', 'Simple'], ['rounded', 'Rounded'], ['double', 'Double line'], ['polaroid', 'Polaroid'], ['film', 'Film strip'], ['dots', 'Dotted'], ['scallop', 'Scalloped'], ['stamp', 'Postage stamp'], ['corners', 'Corners']];

export default {
  id: 'frames', label: 'Frames', title: 'Frames', icon: 'frame', group: 'Add', help: 'A frame sits on top of everything and follows the canvas edge.',
  panel(ctx) {
    const ed = ctx.editor, frame = ed.doc.layers.find((l) => l.type === 'frame'), kids = [];
    kids.push(section('Choose a frame', h('div', { class: 'grid-3' },
      h('button', { type: 'button', class: `thumb-btn ${frame ? '' : 'is-on'}`, onClick: () => { ed.removeFrame(); ctx.refresh(); } }, h('div', { class: 'none-tile' }, icon('x', 22)), h('span', {}, 'None')),
      FRAMES.map(([id, label]) => h('button', { type: 'button', class: `thumb-btn ${frame?.frameId === id ? 'is-on' : ''}`, title: label, onClick: () => { ed.setFrame(id, frame ? {} : { color: '#ffffff', color2: '#ff6b8b' }); ed.select(null); ctx.refresh(); } }, miniCanvas(ctx, { size: 84, background: '#9b8bd0', layers: [['frame', { frameId: id, color: '#ffffff', color2: '#ff6b8b', thickness: 11 }]] }), h('span', {}, label))))));
    if (frame) {
      const lv = live(ctx, frame.id, 'Frame');
      kids.push(section('Customise', colorField({ label: 'Colour', value: frame.color, onInput: (v) => lv.input({ color: v }), onChange: lv.done }), colorField({ label: 'Accent colour', value: frame.color2, onInput: (v) => lv.input({ color2: v }), onChange: lv.done }),
        slider({ label: 'Thickness', value: Math.round(frame.thickness), min: 4, max: Math.round(Math.min(ed.doc.width, ed.doc.height) / 5), onInput: (v) => lv.input({ thickness: v }), onChange: lv.done }),
        slider({ label: 'Opacity', value: Math.round(frame.opacity * 100), min: 10, max: 100, unit: '%', defaultValue: 100, onInput: (v) => lv.input({ opacity: v / 100 }), onChange: lv.done }),
        button({ label: 'Remove frame', icon: 'trash', cls: 'btn-sm', onClick: () => { ed.removeFrame(); ctx.refresh(); } })));
    }
    return h('div', {}, ...kids);
  },
};
