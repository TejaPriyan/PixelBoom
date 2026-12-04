// Template catalogue. All layouts, colours and wording are original to this project; stickers are the app's own vector art.
// To add one: append an entry below. `build(b)` places things with fractions of the canvas (see template-kit.js).
import { applyCollage } from '../core/doc.js';
import { startDoc, builder, finalizeDoc, ROLE } from './template-kit.js';

export const TEMPLATE_CATEGORIES = ['Birthday', 'Thank You', 'Wedding', 'Holiday', 'Invitations', 'Social Media', 'Posters', 'Collages', 'Profile Pictures'];
const C = { ink: '#2b2250', plum: '#5b2ea6', pink: '#ff6b8b', sun: '#ffc233', mint: '#2fbf9b', sky: '#4fc3f7', cream: '#fff7e8', navy: '#1d1a3a', gold: '#e6c36a', white: '#ffffff' };
const T = (id, name, cat, size, tags, build, extra = {}) => ({ id, name, cat, size, tags, build, ...extra });
const sq = (b, f) => (f * b.W) / b.H; // height fraction of a square whose width is fraction f

export const TEMPLATES = [
  // ------------------------------------------------------------ Birthday
  T('bday-confetti', 'Confetti Party', 'Birthday', 'card-5x7', ['party', 'colourful', 'photo'], (b) => {
    b.bg('#fff3d1', { pattern: 'confetti', patternColor: C.pink });
    b.shape('rect', { w: 0.88, h: 0.9, r: 0.04, fill: C.white, opacity: 0.94, shadow: { y: 10, blur: 30 } });
    b.sticker('banner', { x: 0.5, y: 0.085, s: 0.74 });
    b.text('Happy Birthday', { role: ROLE.title, y: 0.255, size: 0.1, font: 'Archivo Black', color: C.plum, w: 0.78, lh: 1.05 });
    b.photo({ y: 0.53, w: 0.44, h: sq(b, 0.44), round: true, border: { w: 12, color: C.sun }, shadow: { y: 8, blur: 20 } });
    b.text('Alex', { role: ROLE.name, y: 0.745, size: 0.075, font: 'Lora', italic: true, weight: 600, color: C.pink });
    b.text('Wishing you a day filled with laughter, cake and everything you love.', { role: ROLE.message, y: 0.86, size: 0.034, weight: 500, color: '#3b3360', w: 0.62, lh: 1.35 });
    b.sticker('balloons', { x: 0.095, y: 0.9, s: 0.2, rot: -8 }); b.sticker('balloons', { x: 0.905, y: 0.9, s: 0.2, rot: 8, flip: true });
  }),
  T('bday-sky', 'Balloon Sky', 'Birthday', 'card-5x7', ['balloons', 'sky', 'photo'], (b) => {
    b.bg('#8ad4ff', { color2: '#eadcff', angle: 180 });
    b.sticker('cloud', { x: 0.17, y: 0.52, s: 0.34, colors: ['#ffffff'], opacity: 0.9 }); b.sticker('cloud', { x: 0.86, y: 0.3, s: 0.3, colors: ['#ffffff'], opacity: 0.85 });
    b.sticker('balloons', { x: 0.5, y: 0.17, s: 0.44 });
    b.text('Happy Birthday!', { role: ROLE.title, y: 0.395, size: 0.105, font: 'Poppins', color: C.white, shadow: { y: 6, blur: 12, color: 'rgba(40,40,120,.35)' }, w: 0.86 });
    b.photo({ y: 0.62, w: 0.54, h: 0.27, r: 0.03, border: { w: 14, color: C.white }, shadow: { y: 8, blur: 22 }, rot: -2 });
    b.text('Sam', { role: ROLE.name, y: 0.82, size: 0.068, font: 'Lora', italic: true, color: '#3a2d7a' });
    b.text('May this year bring you sunshine, surprises and plenty of reasons to smile.', { role: ROLE.message, y: 0.9, size: 0.031, weight: 500, color: '#2b2250', w: 0.7, lh: 1.35 });
  }),
  T('bday-gold', 'Elegant Gold', 'Birthday', 'card-5x7', ['elegant', 'dark', 'gold', 'photo'], (b) => {
    b.bg(C.navy, { color2: '#2d2760', angle: 160 });
    b.text('Happy', { y: 0.17, size: 0.075, font: 'Lora', italic: true, weight: 400, color: C.gold });
    b.text('BIRTHDAY', { role: ROLE.title, y: 0.255, size: 0.105, font: 'Crimson Text', weight: 700, color: C.gold, ls: 0.1 });
    b.photo({ y: 0.52, w: 0.5, h: sq(b, 0.5), round: true, border: { w: 10, color: C.gold }, shadow: { y: 10, blur: 24, color: 'rgba(0,0,0,.4)' } });
    b.text('ALEX', { role: ROLE.name, y: 0.77, size: 0.055, font: 'Crimson Text', weight: 700, color: C.cream, ls: 0.25 });
    b.text('Here is to another wonderful year. Wishing you joy that lasts long after the candles are out.', { role: ROLE.message, y: 0.87, size: 0.031, font: 'Lora', italic: true, weight: 400, color: C.cream, w: 0.66, lh: 1.4 });
    b.sticker('star', { x: 0.14, y: 0.16, s: 0.07, rot: -12 }); b.sticker('star', { x: 0.87, y: 0.1, s: 0.05, rot: 14 }); b.sticker('sparkles', { x: 0.88, y: 0.75, s: 0.1, colors: [C.gold] });
    b.frame('double', C.gold, '#f6e6b4', 0.05);
  }),
  T('bday-pastel', 'Sweet Pastel', 'Birthday', 'ig-square', ['cake', 'pastel', 'photo'], (b) => {
    b.bg('#ffd6e7', { color2: '#fff0c9', angle: 135 });
    b.shape('ellipse', { x: 0.5, y: 0.52, w: 0.86, h: 0.86, fill: C.white, opacity: 0.55 });
    b.sticker('cake', { x: 0.5, y: 0.19, s: 0.27 });
    b.text('Happy\nBirthday', { role: ROLE.title, y: 0.45, size: 0.092, font: 'Archivo Black', color: '#e0457b', w: 0.8, lh: 1.02 });
    b.text('Riley', { role: ROLE.name, y: 0.665, size: 0.07, font: 'Lora', italic: true, color: C.plum, bg: { color: '#ffffff', pad: 18, r: 40 } });
    b.text('Hope your day is as sweet as you are!', { role: ROLE.message, y: 0.82, size: 0.036, weight: 500, color: '#4a3d78', w: 0.62, lh: 1.35 });
    b.photo({ x: 0.85, y: 0.16, w: 0.2, h: sq(b, 0.2), round: true, border: { w: 8, color: C.white }, shadow: { y: 5, blur: 12 } });
    b.sticker('hearts', { x: 0.14, y: 0.86, s: 0.2, rot: -10 }); b.sticker('hearts', { x: 0.88, y: 0.88, s: 0.16, rot: 12, flip: true });
  }),
  T('bday-number', 'Big Milestone', 'Birthday', 'ig-square', ['number', 'bold', 'dark'], (b) => {
    b.bg(C.ink);
    b.shape('ellipse', { w: 0.64, h: 0.64, y: 0.4, fill: C.pink, fill2: C.sun, angle: 60, shadow: { y: 12, blur: 40, color: 'rgba(0,0,0,.4)' } });
    b.text('30', { role: ROLE.title, y: 0.4, size: 0.46, font: 'Anton', weight: 400, color: C.white, w: 0.7, lh: 1 });
    b.text('HAPPY BIRTHDAY', { y: 0.79, size: 0.054, font: 'Montserrat', weight: 800, color: C.sun, ls: 0.12 });
    b.text('Alex', { role: ROLE.name, y: 0.875, size: 0.05, font: 'Lora', italic: true, color: C.white });
    b.text('Here is to you!', { role: ROLE.message, y: 0.95, size: 0.03, weight: 500, color: '#cfc7f5', w: 0.8 });
    b.sticker('firework', { x: 0.12, y: 0.14, s: 0.2 }); b.sticker('firework', { x: 0.89, y: 0.15, s: 0.16, colors: [C.sky, C.sun, C.pink] }); b.sticker('confetti', { x: 0.88, y: 0.8, s: 0.18 });
  }),
  T('bday-kids', 'Happy Hat', 'Birthday', 'card-5x7', ['kids', 'fun', 'photo'], (b) => {
    b.bg('#e8faff', { pattern: 'dots', patternColor: '#bdeeff' });
    b.sticker('hat', { x: 0.17, y: 0.12, s: 0.2, rot: -14 }); b.sticker('balloons', { x: 0.84, y: 0.13, s: 0.28, rot: 8 });
    b.text('Happy Birthday!', { role: ROLE.title, y: 0.3, size: 0.11, font: 'Comic Relief', color: C.pink, stroke: { w: 8, color: C.white }, w: 0.84, shadow: { y: 6, blur: 0, color: 'rgba(90,60,160,.25)' } });
    b.photo({ y: 0.55, w: 0.5, h: sq(b, 0.5), round: true, border: { w: 14, color: C.sun }, shadow: { y: 8, blur: 18 } });
    b.text('Mia', { role: ROLE.name, y: 0.77, size: 0.075, font: 'Comic Relief', color: C.plum });
    b.text('Hope you have a super fun day full of cake and games!', { role: ROLE.message, y: 0.87, size: 0.034, font: 'Comic Relief', weight: 400, color: '#3b3360', w: 0.7, lh: 1.3 });
    b.sticker('cupcake', { x: 0.88, y: 0.9, s: 0.14, rot: 8 });
  }),
  T('bday-story', 'Birthday Story', 'Birthday', 'story', ['story', 'photo', 'social'], (b) => {
    b.bg('#7a3cc9', { color2: '#ff6b8b', angle: 160 });
    b.photo({ y: 0.34, w: 0.86, h: 0.46, r: 0.05, border: { w: 14, color: C.white }, shadow: { y: 12, blur: 30 } });
    b.text('HAPPY BIRTHDAY', { role: ROLE.title, y: 0.68, size: 0.095, font: 'Anton', weight: 400, color: C.white, w: 0.86, ls: 0.04 });
    b.text('Jordan', { role: ROLE.name, y: 0.745, size: 0.085, font: 'Lora', italic: true, color: C.sun });
    b.text('Thank you for being such a wonderful part of my life. Have the best day!', { role: ROLE.message, y: 0.84, size: 0.04, weight: 500, color: C.white, w: 0.8, lh: 1.35 });
    b.sticker('confetti', { x: 0.12, y: 0.07, s: 0.28 }); b.sticker('sparkles', { x: 0.88, y: 0.92, s: 0.2, colors: [C.sun] }); b.sticker('balloons', { x: 0.9, y: 0.1, s: 0.22, rot: 10 });
  }),
  // ------------------------------------------------------------ Thank you
  T('thanks-floral', 'Floral Thanks', 'Thank You', 'card-5x7', ['flowers', 'soft'], (b) => {
    b.bg('#fff7ec');
    b.sticker('flower', { x: 0.1, y: 0.08, s: 0.5, rot: -18, colors: ['#ff9fb8', '#ffc233'] }); b.sticker('leaves', { x: 0.2, y: 0.24, s: 0.3, rot: 28 });
    b.sticker('flower', { x: 0.92, y: 0.93, s: 0.46, rot: 14, colors: ['#c9a6ff', '#ffc233'] }); b.sticker('leaves', { x: 0.78, y: 0.83, s: 0.3, rot: 200 });
    b.text('Thank you', { role: ROLE.title, y: 0.42, size: 0.14, font: 'Lora', italic: true, weight: 600, color: '#7a3cc9' });
    b.text('Your kindness meant the world to me. I am so grateful for you.', { role: ROLE.message, y: 0.58, size: 0.04, weight: 500, color: '#4a3d78', w: 0.62, lh: 1.4 });
    b.text('With love, Alex', { role: ROLE.name, y: 0.72, size: 0.045, font: 'Lora', italic: true, color: C.pink });
  }),
  T('thanks-bold', 'Bold Thanks', 'Thank You', 'ig-square', ['bold', 'colourful'], (b) => {
    b.bg(C.sun);
    b.shape('rect', { x: 0.5, y: 0.5, w: 1.3, h: 0.5, fill: C.pink, rot: -12 });
    b.text('THANK\nYOU', { role: ROLE.title, x: 0.4, y: 0.42, w: 0.74, size: 0.2, font: 'Anton', weight: 400, color: C.ink, align: 'left', lh: 0.95, rot: -6 });
    b.text('for everything', { y: 0.75, x: 0.38, w: 0.6, size: 0.06, font: 'Lora', italic: true, color: C.ink, align: 'left', rot: -6 });
    b.text('Really appreciate you!', { role: ROLE.message, y: 0.88, size: 0.036, weight: 600, color: C.ink, w: 0.8 });
    b.photo({ x: 0.78, y: 0.28, w: 0.28, h: sq(b, 0.28), round: true, border: { w: 10, color: C.white }, shadow: { y: 6, blur: 14 } });
    b.sticker('star', { x: 0.9, y: 0.82, s: 0.14, rot: 12 }); b.sticker('sparkles', { x: 0.1, y: 0.12, s: 0.14, colors: [C.ink] });
  }),
  T('thanks-photo', 'Photo Thank-you', 'Thank You', 'ig-square', ['photo', 'simple'], (b) => {
    b.bg('#fdf3f6');
    b.photo({ y: 0.38, w: 0.84, h: 0.6, r: 0.03, shadow: { y: 10, blur: 26 } });
    b.text('Thank you!', { role: ROLE.title, y: 0.76, size: 0.1, font: 'Lora', italic: true, weight: 600, color: C.plum });
    b.text('So happy you were part of our day.', { role: ROLE.message, y: 0.86, size: 0.035, weight: 500, color: '#4a3d78', w: 0.7 });
    b.sticker('heart', { x: 0.5, y: 0.94, s: 0.06 });
  }),
  // ------------------------------------------------------------ Wedding
  T('wed-save', 'Save the Date', 'Wedding', 'card-5x7', ['elegant', 'date'], (b) => {
    b.bg('#fbf6ee');
    b.text('SAVE THE DATE', { y: 0.2, size: 0.045, font: 'Crimson Text', weight: 700, color: '#b08d4a', ls: 0.3 });
    b.text('Anna & Ben', { role: ROLE.name, y: 0.37, size: 0.125, font: 'Lora', italic: true, weight: 500, color: C.ink, w: 0.82 });
    b.sticker('rings', { y: 0.54, s: 0.22, colors: ['#d9b66a', '#e9d3a0'] });
    b.text('12 · 06 · 2027', { role: ROLE.date, y: 0.7, size: 0.06, font: 'Crimson Text', weight: 700, color: C.ink, ls: 0.14 });
    b.text('Rosewood Garden, Lisbon', { y: 0.77, size: 0.036, font: 'Crimson Text', weight: 400, italic: true, color: '#6b5a3a' });
    b.text('Formal invitation to follow', { role: ROLE.message, y: 0.87, size: 0.03, font: 'Crimson Text', weight: 400, color: '#8a7a5a', ls: 0.05 });
    b.frame('double', '#c9a86a', '#e7d3a6', 0.05);
  }),
  T('wed-blush', 'Blush Invitation', 'Wedding', 'invite-5x7l', ['blush', 'photo', 'landscape'], (b) => {
    b.bg('#fde8ea', { color2: '#fff6ef', angle: 120 });
    b.sticker('leaves', { x: 0.06, y: 0.12, s: 0.2, rot: -30, colors: ['#8fbf9f', '#6aa482'] }); b.sticker('leaves', { x: 0.94, y: 0.9, s: 0.2, rot: 150, colors: ['#8fbf9f', '#6aa482'] });
    b.photo({ x: 0.26, y: 0.5, w: 0.3, h: sq(b, 0.3) * 0.98, round: true, border: { w: 10, color: C.white }, shadow: { y: 6, blur: 16 } });
    b.text('together with their families', { x: 0.64, y: 0.2, w: 0.5, size: 0.034, font: 'Crimson Text', italic: true, weight: 400, color: '#7a5a60' });
    b.text('Anna & Ben', { role: ROLE.name, x: 0.64, y: 0.38, w: 0.55, size: 0.1, font: 'Lora', italic: true, weight: 500, color: '#8a3a52' });
    b.text('invite you to celebrate their wedding', { role: ROLE.message, x: 0.64, y: 0.53, w: 0.5, size: 0.034, font: 'Crimson Text', weight: 400, color: '#5b4046', lh: 1.35 });
    b.text('Saturday 12 June 2027 · 4 PM\nRosewood Garden, Lisbon', { role: ROLE.date, x: 0.64, y: 0.7, w: 0.5, size: 0.036, font: 'Crimson Text', weight: 700, color: '#5b4046', lh: 1.4 });
  }),
  T('wed-thanks', 'Wedding Thank-you', 'Wedding', 'card-5x7', ['photo', 'polaroid'], (b) => {
    b.bg('#f7efe6');
    b.photo({ y: 0.38, w: 0.74, h: 0.44, border: { w: 26, color: C.white }, shadow: { y: 10, blur: 24, color: 'rgba(60,40,20,.3)' }, rot: -3 });
    b.text('Thank you', { role: ROLE.title, y: 0.7, size: 0.11, font: 'Lora', italic: true, weight: 500, color: '#8a3a52' });
    b.text('for celebrating with us', { y: 0.78, size: 0.04, font: 'Crimson Text', italic: true, weight: 400, color: '#6b5a3a' });
    b.text('Anna & Ben', { role: ROLE.name, y: 0.88, size: 0.05, font: 'Crimson Text', weight: 700, color: C.ink, ls: 0.15, upper: true });
  }),
  // ------------------------------------------------------------ Holiday
  T('holiday-green', "Season's Greetings", 'Holiday', 'card-5x7', ['christmas', 'winter', 'photo'], (b) => {
    b.bg('#14532d', { color2: '#0b3a20', angle: 170 });
    b.sticker('snowflake', { x: 0.12, y: 0.1, s: 0.14, colors: ['#ffffff'], opacity: 0.8 }); b.sticker('snowflake', { x: 0.86, y: 0.18, s: 0.1, colors: ['#ffffff'], opacity: 0.7 }); b.sticker('snowflake', { x: 0.78, y: 0.06, s: 0.07, colors: ['#ffffff'], opacity: 0.6 });
    b.text("Season's\nGreetings", { role: ROLE.title, y: 0.22, size: 0.11, font: 'Lora', italic: true, weight: 600, color: C.cream, lh: 1.05 });
    b.photo({ y: 0.5, w: 0.44, h: sq(b, 0.44), round: true, border: { w: 10, color: C.cream } });
    b.text('Warm wishes for a cosy holiday and a bright new year.', { role: ROLE.message, y: 0.72, size: 0.036, weight: 500, color: C.cream, w: 0.66, lh: 1.4 });
    b.text('— The Parker family', { role: ROLE.name, y: 0.82, size: 0.04, font: 'Lora', italic: true, color: C.sun });
    for (const [x, s, c] of [[0.14, 0.2, '#2fbf6b'], [0.34, 0.15, '#3fcf7b'], [0.66, 0.15, '#3fcf7b'], [0.86, 0.2, '#2fbf6b']]) b.sticker('tree', { x, y: 0.92, s, colors: [c, '#ffc233'] });
  }),
  T('holiday-nye', 'New Year Sparkle', 'Holiday', 'ig-square', ['new year', 'dark'], (b) => {
    b.bg('#0e0b24', { color2: '#3a1f6e', angle: 170 });
    b.sticker('firework', { x: 0.2, y: 0.22, s: 0.3, colors: [C.sun, C.pink, C.sky] }); b.sticker('firework', { x: 0.8, y: 0.3, s: 0.24, colors: [C.pink, C.sun, C.mint] });
    b.text('HAPPY NEW YEAR', { role: ROLE.title, y: 0.56, size: 0.085, font: 'Anton', weight: 400, color: C.white, ls: 0.1 });
    b.text('2027', { y: 0.73, size: 0.2, font: 'Archivo Black', color: C.gold, ls: 0.05 });
    b.text('Wishing you health, happiness and adventure.', { role: ROLE.message, y: 0.9, size: 0.034, weight: 500, color: '#d9d2ff', w: 0.76 });
    b.sticker('sparkles', { x: 0.5, y: 0.1, s: 0.12, colors: [C.gold] });
  }),
  T('holiday-winter', 'Winter Snow', 'Holiday', 'card-5x7', ['snow', 'blue', 'photo'], (b) => {
    b.bg('#bfe3ff', { color2: '#ffffff', angle: 180 });
    for (const [x, y, s] of [[0.15, 0.1, 0.16], [0.82, 0.14, 0.12], [0.3, 0.88, 0.1], [0.88, 0.8, 0.18], [0.1, 0.6, 0.08]]) b.sticker('snowflake', { x, y, s, colors: ['#ffffff'], rot: x * 100 });
    b.text('Happy Holidays', { role: ROLE.title, y: 0.2, size: 0.1, font: 'Archivo Black', color: '#1f4e8c', w: 0.8 });
    b.photo({ y: 0.5, w: 0.62, h: 0.3, r: 0.04, border: { w: 12, color: C.white }, shadow: { y: 8, blur: 20, color: 'rgba(30,70,140,.3)' } });
    b.text('Wishing you peace, joy and a little bit of snow.', { role: ROLE.message, y: 0.75, size: 0.037, weight: 500, color: '#24508f', w: 0.66, lh: 1.4 });
    b.text('Love, Sam', { role: ROLE.name, y: 0.86, size: 0.05, font: 'Lora', italic: true, color: '#1f4e8c' });
  }),
  // ------------------------------------------------------------ Invitations
  T('invite-party', "You're Invited", 'Invitations', 'card-5x7', ['party', 'colourful'], (b) => {
    b.bg('#7a3cc9', { color2: '#ff6b8b', angle: 160 });
    b.sticker('balloons', { x: 0.15, y: 0.13, s: 0.28, rot: -8 }); b.sticker('confetti', { x: 0.86, y: 0.12, s: 0.26 });
    b.text("You're invited!", { role: ROLE.title, y: 0.3, size: 0.11, font: 'Archivo Black', color: C.white, w: 0.8, shadow: { y: 5, blur: 0, color: 'rgba(0,0,0,.2)' } });
    b.text("to Alex's birthday party", { y: 0.43, size: 0.045, font: 'Lora', italic: true, color: C.sun });
    b.shape('rect', { y: 0.68, w: 0.78, h: 0.26, r: 0.03, fill: C.white, opacity: 0.95 });
    b.text('Saturday, 14 June · 3 PM\n12 Maple Street\nRSVP: 555-0123', { role: ROLE.date, y: 0.68, size: 0.04, weight: 600, color: C.ink, w: 0.7, lh: 1.5 });
    b.sticker('hat', { x: 0.83, y: 0.5, s: 0.15, rot: 14 });
  }),
  T('invite-garden', 'Garden Party', 'Invitations', 'invite-5x7l', ['garden', 'green', 'landscape'], (b) => {
    b.bg('#eaf6ee');
    b.sticker('leaves', { x: 0.07, y: 0.15, s: 0.22, rot: -28 }); b.sticker('flower', { x: 0.93, y: 0.18, s: 0.16, colors: ['#ff9fb8', '#ffc233'] }); b.sticker('leaves', { x: 0.93, y: 0.88, s: 0.22, rot: 160 }); b.sticker('flower', { x: 0.08, y: 0.86, s: 0.14, colors: ['#c9a6ff', '#ffc233'] });
    b.text('Garden Party', { role: ROLE.title, y: 0.3, size: 0.12, font: 'Lora', italic: true, weight: 600, color: '#2c6e49' });
    b.text('Join us for lemonade, music and sunshine', { role: ROLE.message, y: 0.47, size: 0.04, font: 'Crimson Text', weight: 400, color: '#3b5a47' });
    b.text('Sunday 20 July · 2–6 PM\nThe Willows, 8 Orchard Lane', { role: ROLE.date, y: 0.68, size: 0.042, font: 'Crimson Text', weight: 700, color: '#2c6e49', lh: 1.45 });
  }),
  T('invite-kids', 'Party Time', 'Invitations', 'card-5x7', ['kids', 'fun'], (b) => {
    b.bg('#fff3d1', { pattern: 'stripes', patternColor: '#ffe08a' });
    b.shape('rect', { w: 0.86, h: 0.86, r: 0.05, fill: C.white, shadow: { y: 8, blur: 24 } });
    b.sticker('hat', { x: 0.5, y: 0.17, s: 0.2 }); b.sticker('balloons', { x: 0.16, y: 0.8, s: 0.2, rot: -8 }); b.sticker('cupcake', { x: 0.86, y: 0.82, s: 0.15, rot: 10 });
    b.text('Come to my party!', { role: ROLE.title, y: 0.4, size: 0.095, font: 'Comic Relief', color: C.pink, w: 0.72 });
    b.text('Saturday, 14 June · 3 PM\n12 Maple Street', { role: ROLE.date, y: 0.62, size: 0.04, font: 'Comic Relief', weight: 700, color: C.ink, lh: 1.5, w: 0.7 });
    b.text('Cake, games and fun for everyone!', { role: ROLE.message, y: 0.76, size: 0.034, font: 'Comic Relief', weight: 400, color: '#4a3d78', w: 0.62 });
  }),
  // ------------------------------------------------------------ Social media
  T('social-quote', 'Quote Post', 'Social Media', 'ig-square', ['quote', 'text'], (b) => {
    b.bg('#7a3cc9', { color2: '#ff6b8b', angle: 140 });
    b.text('“', { x: 0.16, y: 0.2, w: 0.2, size: 0.4, font: 'Lora', weight: 700, color: C.white, opacity: 0.3, align: 'left' });
    b.text('Make something you are proud of today.', { role: ROLE.message, y: 0.5, size: 0.075, font: 'Lora', italic: true, weight: 600, color: C.white, w: 0.76, lh: 1.25 });
    b.shape('rect', { y: 0.74, w: 0.12, h: 0.006, fill: C.sun });
    b.text('— Your Name', { role: ROLE.name, y: 0.8, size: 0.035, weight: 600, color: C.sun });
  }),
  T('social-story', 'Announcement Story', 'Social Media', 'story', ['story', 'photo', 'news'], (b) => {
    b.bg(C.ink);
    b.photo({ y: 0.3, w: 1, h: 0.6, name: 'Photo spot' });
    b.shape('rect', { y: 0.62, w: 1, h: 0.08, fill: C.pink, rot: -4 });
    b.sticker('burst', { x: 0.82, y: 0.2, s: 0.28, colors: [C.sun], rot: 10 });
    b.text('NEW', { x: 0.82, y: 0.2, w: 0.2, size: 0.07, font: 'Anton', weight: 400, color: C.ink, rot: 10 });
    b.text('BIG NEWS', { role: ROLE.title, y: 0.78, size: 0.14, font: 'Anton', weight: 400, color: C.white, ls: 0.03 });
    b.text('Add your announcement here. Keep it short and friendly.', { role: ROLE.message, y: 0.88, size: 0.042, weight: 500, color: '#d9d2ff', w: 0.8, lh: 1.35 });
  }),
  T('social-yt', 'Video Thumbnail', 'Social Media', 'yt-thumb', ['youtube', 'thumbnail', 'photo'], (b) => {
    b.bg('#17132a', { color2: '#4a1f8a', angle: 120 });
    b.photo({ x: 0.74, y: 0.5, w: 0.52, h: 1, name: 'Photo spot' });
    b.text('YOU WON’T\nBELIEVE THIS', { role: ROLE.title, x: 0.3, y: 0.5, w: 0.56, size: 0.2, font: 'Anton', weight: 400, color: C.sun, stroke: { w: 8, color: '#000000' }, align: 'left', lh: 1, shadow: { x: 4, y: 6, blur: 0, color: 'rgba(0,0,0,.6)' } });
    b.sticker('arrow', { x: 0.5, y: 0.86, s: 0.15, colors: [C.pink], rot: -10 });
  }),
  T('social-sale', 'Sale Banner', 'Social Media', 'fb-post', ['sale', 'shop'], (b) => {
    b.bg(C.pink, { color2: '#ff9a5c', angle: 120 });
    b.sticker('burst', { x: 0.78, y: 0.5, s: 0.62, colors: [C.sun] });
    b.text('50%\nOFF', { x: 0.78, y: 0.5, w: 0.4, size: 0.2, font: 'Anton', weight: 400, color: C.ink, lh: 0.95, rot: -8 });
    b.text('SUMMER SALE', { role: ROLE.title, x: 0.3, y: 0.38, w: 0.5, size: 0.13, font: 'Archivo Black', color: C.white, align: 'left', lh: 1 });
    b.text('This weekend only. Everything must go!', { role: ROLE.message, x: 0.3, y: 0.7, w: 0.48, size: 0.045, weight: 600, color: C.white, align: 'left', lh: 1.3 });
  }),
  // ------------------------------------------------------------ Posters
  T('poster-event', 'Event Poster', 'Posters', 'poster-a4', ['event', 'photo'], (b) => {
    b.bg(C.cream);
    b.photo({ y: 0.29, w: 1, h: 0.58, name: 'Photo spot' });
    b.shape('rect', { y: 0.585, w: 1, h: 0.04, fill: C.pink });
    b.text('SUMMER\nFESTIVAL', { role: ROLE.title, y: 0.73, size: 0.12, font: 'Anton', weight: 400, color: C.ink, lh: 1, ls: 0.04 });
    b.text('Saturday 19 July · Riverside Park', { role: ROLE.date, y: 0.86, size: 0.04, font: 'Montserrat', weight: 700, color: C.plum, ls: 0.06 });
    b.text('Live music, food trucks and family fun. Free entry.', { role: ROLE.message, y: 0.93, size: 0.032, weight: 500, color: '#4a3d78', w: 0.7 });
  }),
  T('poster-minimal', 'Minimal Poster', 'Posters', 'poster-a4', ['minimal', 'text'], (b) => {
    b.bg('#f3ede2');
    b.text('Design\nWeek', { role: ROLE.title, x: 0.5, y: 0.2, w: 0.8, size: 0.2, font: 'Montserrat', weight: 800, color: C.ink, align: 'left', lh: 0.95 });
    b.shape('rect', { x: 0.5, y: 0.42, w: 0.8, h: 0.004, fill: C.ink });
    b.shape('ellipse', { x: 0.7, y: 0.64, w: 0.45, h: 0.32, fill: C.pink });
    b.shape('ellipse', { x: 0.5, y: 0.64, w: 0.45, h: 0.32, fill: C.sun, opacity: 0.85 });
    b.text('10–16 October\nCity Gallery, Hall 2', { role: ROLE.date, x: 0.4, y: 0.88, w: 0.6, size: 0.035, font: 'Montserrat', weight: 600, color: C.ink, align: 'left', lh: 1.4 });
  }),
  T('poster-concert', 'Concert Night', 'Posters', 'poster-a4', ['music', 'dark'], (b) => {
    b.bg('#0e0b24', { color2: '#5b1f8a', angle: 160 });
    b.sticker('burst', { y: 0.36, s: 0.9, colors: ['#ff6b8b'], opacity: 0.9 });
    b.text('LIVE', { role: ROLE.title, y: 0.36, size: 0.3, font: 'Anton', weight: 400, color: C.white, shadow: { y: 8, blur: 0, color: 'rgba(0,0,0,.35)' } });
    b.text('THE NIGHT TOURS', { y: 0.66, size: 0.06, font: 'Montserrat', weight: 800, color: C.sun, ls: 0.16 });
    b.text('Friday 5 September · Doors 7 PM\nThe Grand Hall', { role: ROLE.date, y: 0.78, size: 0.036, font: 'Montserrat', weight: 600, color: C.white, lh: 1.5 });
    b.sticker('star', { x: 0.14, y: 0.1, s: 0.09, rot: -10 }); b.sticker('star', { x: 0.88, y: 0.92, s: 0.1, rot: 12 }); b.sticker('sparkles', { x: 0.86, y: 0.1, s: 0.12, colors: [C.sun] });
  }),
  T('poster-photo', 'Photo Poster', 'Posters', 'photo-4x6', ['photo', 'travel', 'caption'], (b) => {
    b.bg('#17132a');
    b.photo({ w: 1, h: 1, name: 'Photo spot' });
    b.shape('rect', { y: 0.9, w: 1, h: 0.2, fill: '#000000', opacity: 0.45 });
    b.text('Summer 2026', { role: ROLE.title, y: 0.875, size: 0.09, font: 'Lora', italic: true, weight: 600, color: C.white, shadow: { y: 3, blur: 8 } });
    b.text('LISBON · PORTUGAL', { role: ROLE.date, y: 0.94, size: 0.03, font: 'Montserrat', weight: 700, color: C.sun, ls: 0.2 });
  }),
  // ------------------------------------------------------------ Collages
  T('collage-grid', 'Memory Grid', 'Collages', 'ig-square', ['grid', 'photos', 'six'], (b) => { applyCollage(b.doc, 'grid-6', { gap: 18, radius: 14, background: { type: 'color', color: '#fff1f5' } }); }, { kind: 'collage' }),
  T('collage-hero', 'Weekend Hero', 'Collages', 'ig-portrait', ['hero', 'photos', 'title'], (b) => {
    applyCollage(b.doc, 'hero-5', { gap: 16, radius: 12, background: { type: 'color', color: '#2b2250' } });
    b.text('Our weekend', { y: 0.1, size: 0.07, font: 'Lora', italic: true, weight: 600, color: C.white, bg: { color: 'rgba(43,34,80,0.8)', pad: 18, r: 40 } });
  }, { kind: 'collage' }),
  T('collage-story', 'Story Trio', 'Collages', 'story', ['story', 'photos', 'three'], (b) => {
    applyCollage(b.doc, 'trio-v', { gap: 22, radius: 20, background: { type: 'gradient', color: '#7a3cc9', color2: '#ff6b8b', angle: 160 } });
    b.text('SUMMER DUMP', { y: 0.075, size: 0.06, font: 'Anton', weight: 400, color: C.white, ls: 0.08, bg: { color: 'rgba(43,34,80,0.82)', pad: 18, r: 40 } });
  }, { kind: 'collage' }),
  // ------------------------------------------------------------ Profile pictures
  T('profile-ring', 'Gradient Ring', 'Profile Pictures', 'profile', ['round', 'avatar', 'photo'], (b) => {
    b.bg('#7a3cc9', { color2: '#ff6b8b', angle: 135 });
    b.photo({ w: 0.78, h: 0.78, round: true, border: { w: 14, color: C.white }, shadow: { y: 8, blur: 20 } });
    b.shape('ellipse', { w: 0.9, h: 0.9, fill: 'rgba(255,255,255,0)', stroke: { w: 6, color: 'rgba(255,255,255,0.65)' } });
  }),
  T('profile-sun', 'Sunny Badge', 'Profile Pictures', 'profile', ['round', 'yellow', 'avatar'], (b) => {
    b.bg(C.sun);
    b.sticker('sun', { x: 0.84, y: 0.16, s: 0.24, colors: ['#ff9a1f', '#ff6b8b'] }); b.sticker('star', { x: 0.14, y: 0.86, s: 0.14, rot: -14, colors: ['#ffffff', '#ff9a1f'] });
    b.photo({ w: 0.72, h: 0.72, round: true, border: { w: 12, color: C.ink }, shadow: { y: 6, blur: 0, color: 'rgba(43,34,80,.3)' } });
  }),
  T('profile-mono', 'Night Frame', 'Profile Pictures', 'profile', ['square', 'dark', 'avatar'], (b) => {
    b.bg('#17132a');
    b.photo({ w: 0.72, h: 0.72, r: 0.08, shadow: { y: 8, blur: 22, color: 'rgba(0,0,0,.5)' } });
    b.frame('corners', C.white, C.pink, 0.05);
  }),
];
export const TEMPLATE_MAP = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

// Build a finished document (fonts loaded, text fitted) from a template. `sizeId` lets the Birthday studio reuse a design at another size.
export async function buildTemplate(t, renderer) {
  const doc = startDoc(t), b = builder(doc);
  t.build(b); await finalizeDoc(doc, renderer); doc.meta.template = t.id; return doc;
}
