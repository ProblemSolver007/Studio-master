// Aspectul programului: temă închisă sau deschisă, culoarea de accent (și a undelor) și fundalul.
// Toate culorile sunt variabile CSS (calculate aici), citite și de desenele pe canvas (unde, piste, riglă).

import { getSettings } from '../settings.js';
import { _t } from '../i18n.js';
import { clockType, clockFontKey } from './clocks.js';
import { applyBtnLook } from './btnpacks.js';
import { WAVE_STYLES } from '../audio/peaks.js';

export const ACCENTS = {
  green: { name: _t('Verde (clasic)'), dark: '#3ddc68', wave: '#2ee860', light: '#127d40' },
  blue: { name: _t('Albastru'), dark: '#4cb8ff', wave: '#4fbcff', light: '#1c6fce' },
  violet: { name: _t('Mov'), dark: '#a98bff', wave: '#b7a0ff', light: '#6a46d8' },
  teal: { name: _t('Turcoaz'), dark: '#2dd4bf', wave: '#3ae3cc', light: '#0b7a6d' },
  amber: { name: _t('Chihlimbar'), dark: '#ffb547', wave: '#ffc25e', light: '#a35a08' },
  rose: { name: _t('Roz'), dark: '#ff7aa8', wave: '#ff8ab2', light: '#c7356b' },
  // 1.17: culori des folosite la editoarele audio (gri + portocaliu, galben pe cărbune, verde aprins, indigo, argintiu)
  orange: { name: _t('Portocaliu'), dark: '#ff8f3f', wave: '#ff9a52', light: '#b5500f' },
  yellow: { name: _t('Galben'), dark: '#ffd84d', wave: '#ffe066', light: '#7d6300' },
  lime: { name: _t('Verde aprins'), dark: '#b6e34a', wave: '#c2ef55', light: '#4b7a0c' },
  indigo: { name: _t('Indigo'), dark: '#8b97ff', wave: '#98a3ff', light: '#3f4fd0' },
  silver: { name: _t('Argintiu'), dark: '#d3dae1', wave: '#dfe5eb', light: '#46525e' },
};

export const BACKGROUNDS = {
  aurora: _t('Aurora (lumini colorate, discrete)'),
  lights: _t('Lumini de studio (estompate)'),
  waves: _t('Unde (model fin)'),
  photo: _t('Poza mea'),
  plain: _t('Simplu (fără fundal)'),
};

// ---------------------------------------------------------------- culori
const hex2rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgb2hex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
export const rgba = (hex, a) => {
  const [r, g, b] = hex2rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};
const mix = (a, b, t) => {
  const x = hex2rgb(a);
  const y = hex2rgb(b);
  return rgb2hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
};
/** Rotește nuanța (pentru culorile vecine din aurora). */
function hueShift(hex, deg) {
  let [r, g, b] = hex2rgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = (h * 60 + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgb2hex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

// Tema „Clasică” (1.14): ca editoarele audio de pe vremea Windows 98/2000 — panouri opace cu margini în relief,
// unda verde pe negru, ceas negru cu cifre verzi. Doar stilul general: nicio grafică, iconiță sau nume
// luate din alte programe. `classic` = varianta. Din 1.17 sunt mai multe variante de culori (nume și culori alese de noi):
// face = panourile, hi / shade / darkest = marginile în relief, acc = selecția, titleA → titleB = bara de titlu a ferestrelor.
export const CLASSIC_VARIANTS = {
  gray: { name: _t('Gri (Windows clasic)'), face: '#d4d0c8', hi: '#ffffff', shade: '#808080', darkest: '#404040', acc: '#0a246a', panel3: '#e4e1da', menu: '#f2f0eb', titleA: '#808080', titleB: '#b5b5b5' },
  navy: { name: _t('Gri cu bare albastre'), face: '#d4d0c8', hi: '#ffffff', shade: '#808080', darkest: '#404040', acc: '#0a246a', panel3: '#e4e1da', menu: '#f2f0eb', titleA: '#0a246a', titleB: '#a6caf0' },
  sand: { name: _t('Nisip'), face: '#d9cdb4', hi: '#f7f1e3', shade: '#9a8a69', darkest: '#463b26', acc: '#6b3f0c', titleA: '#6b3f0c', titleB: '#c9a46a' },
  steel: { name: _t('Oțel'), face: '#b3bdc5', hi: '#e6ecf0', shade: '#6c7883', darkest: '#2c343b', acc: '#24476b', titleA: '#24476b', titleB: '#87a3bb' },
  sage: { name: _t('Salvie'), face: '#b4c4ae', hi: '#e6efe2', shade: '#667a5f', darkest: '#283425', acc: '#24502d', titleA: '#24502d', titleB: '#86aa80' },
  lagoon: { name: _t('Lagună'), face: '#a9cac7', hi: '#e2f1ef', shade: '#5e8783', darkest: '#203f3c', acc: '#0b5552', titleA: '#0b5552', titleB: '#77b3ad' },
  amethyst: { name: _t('Ametist'), face: '#c6bfd6', hi: '#f0ecf7', shade: '#7d7497', darkest: '#373050', acc: '#46327f', titleA: '#46327f', titleB: '#a593d1' },
  terracotta: { name: _t('Teracotă'), face: '#d3bcb0', hi: '#f5ebe5', shade: '#906f60', darkest: '#45291e', acc: '#7c2512', titleA: '#7c2512', titleB: '#cf8b6c' },
  silverc: { name: _t('Argint'), face: '#dedede', hi: '#ffffff', shade: '#9a9a9a', darkest: '#505050', acc: '#34348f', panel3: '#ececec', menu: '#f4f4f4', titleA: '#c4c4c4', titleB: '#ececec', titleText: '#000000' },
  dark: { name: _t('Gri închis'), dark: true, face: '#3a3a3a', hi: '#5a5a5a', shade: '#1c1c1c', darkest: '#0c0c0c', acc: '#5b9bd5', accInk: '#0b1622', accText: '#9cc4ee', panel3: '#474747', field: '#1e1e1e', menu: '#333333', titleA: '#4a4a4a', titleB: '#5e5e5e', titleText: '#f0f0f0' },
  night: { name: _t('Noapte albastră'), dark: true, face: '#2c3341', hi: '#4b5568', shade: '#151a23', darkest: '#090c11', acc: '#6aa5ff', accInk: '#0a1222', accText: '#a9cbff', panel3: '#38404f', field: '#141820', menu: '#262d3a', muted: '#bcc4d0', dim: '#8d96a5', text: '#e9eef6', titleA: '#1b3a78', titleB: '#4a78c4' },
  rack: { name: _t('Rack metalic'), dark: true, face: '#474a4f', hi: '#6c7076', shade: '#26282b', darkest: '#111214', acc: '#ff9a3c', accInk: '#1a0d00', accText: '#ffb877', panel3: '#4c5055', field: '#1c1d20', menu: '#3c3f43', text: '#f2f2f2', muted: '#c9cbce', dim: '#9fa3a8', titleA: '#2b2d31', titleB: '#5a5e64' },
  phosphor: { name: _t('Fosfor'), dark: true, face: '#0f1a11', hi: '#2b4a2f', shade: '#060b07', darkest: '#000000', acc: '#3ddc68', accInk: '#03140a', accText: '#7ff09b', panel3: '#16261a', field: '#050a06', menu: '#0c160e', text: '#c9f7cf', muted: '#93d39d', dim: '#6aa575', titleA: '#123d1d', titleB: '#2a6b38' },
  // teme jazz (1.36.1; culori și nume alese de noi)
  jazzbrass: { name: _t('Alamă de saxofon'), face: '#cdbd8a', hi: '#f2e9c8', shade: '#8b7a45', darkest: '#3d3318', acc: '#5c4108', titleA: '#5c4108', titleB: '#d1b565' },
  jazzwine: { name: _t('Vin de club'), face: '#cdb0b3', hi: '#f2e3e4', shade: '#8c6469', darkest: '#3d1d22', acc: '#6e1a2a', titleA: '#6e1a2a', titleB: '#c98a93' },
  jazzclub: { name: _t('Club de jazz'), dark: true, face: '#2b1c1e', hi: '#4d3639', shade: '#150c0d', darkest: '#080405', acc: '#e0a43a', accInk: '#1a1000', accText: '#f0c26e', panel3: '#372528', field: '#150d0e', menu: '#261819', text: '#f3e6d6', muted: '#cbb7a3', dim: '#9a8573', titleA: '#4a1f27', titleB: '#8a4a3e' },
  jazzbass: { name: _t('Contrabas'), dark: true, face: '#33261c', hi: '#57442f', shade: '#1a120c', darkest: '#0a0705', acc: '#d98b3a', accInk: '#1c0f02', accText: '#f0b672', panel3: '#3f3023', field: '#1a110b', menu: '#2c2017', text: '#f4e8d8', muted: '#cdb9a2', dim: '#9d8a74', titleA: '#4e3523', titleB: '#8f6842' },
  contrast: { name: _t('Contrast mare'), dark: true, face: '#000000', hi: '#ffffff', shade: '#8a8a8a', darkest: '#ffffff', acc: '#19e6ff', accInk: '#000000', accText: '#19e6ff', panel3: '#161616', field: '#000000', menu: '#000000', text: '#ffffff', muted: '#f0f0f0', dim: '#cfcfcf', titleA: '#0039a6', titleB: '#0039a6' },
};

function classicVars(v, A) {
  const dark = !!v.dark;
  const wave = A.wave;
  const { face, hi, shade, darkest, acc } = v;
  const text = v.text || (dark ? '#e8e8e8' : '#000000');
  return {
    '--base': face,
    '--bg': face,
    '--glass': face,
    '--glass-strong': face,
    '--glass-border': shade,
    '--glass-blur': '0px',
    '--panel': face,
    '--panel-2': face,
    '--panel-3': v.panel3 || (dark ? mix(face, '#ffffff', 0.08) : mix(face, '#ffffff', 0.35)),
    '--field': v.field || (dark ? mix(face, '#000000', 0.5) : '#ffffff'),
    '--menu-bg': v.menu || (dark ? mix(face, '#000000', 0.12) : mix(face, '#ffffff', 0.65)),
    '--modal-bg': face,
    '--backdrop': 'rgba(0, 0, 0, 0.25)',
    '--line': dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.22)',
    '--line-strong': shade,
    '--text': text,
    '--text-muted': v.muted || (dark ? '#b8b8b8' : '#333333'),
    '--text-dim': v.dim || (dark ? '#8a8a8a' : '#5f5f5f'),
    '--accent': acc,
    '--accent-hover': mix(acc, '#ffffff', 0.15),
    '--accent-ink': v.accInk || '#ffffff',
    '--accent-soft': rgba(acc, dark ? 0.3 : 0.16),
    '--accent-soft-2': rgba(acc, dark ? 0.42 : 0.26),
    '--accent-line': rgba(acc, 0.7),
    '--accent-text': v.accText || acc,
    '--accent-glow': rgba(acc, 0.3),
    '--sage': acc,
    '--danger': dark ? '#ff6b5e' : '#b00000',
    '--ok': dark ? '#5fd35f' : '#006400',
    '--warn': dark ? '#ffd60a' : '#8a6d00',
    '--playhead': '#ffff00',
    '--overview-box': '#ffff00',
    '--env': '#ffb020',
    '--duck': '#ff8a65',
    '--clip-mark': '#ff2020',
    '--marker': '#ff66cc',
    '--lane-a': '#000000',
    '--lane-b': '#060806',
    '--wave-bg': '#000000',
    '--wave': wave,
    '--wave-sel': mix(wave, '#ffffff', 0.85),
    '--wave-dim': rgba(wave, 0.4),
    '--grid': rgba(wave, 0.2),
    '--grid-soft': rgba(wave, 0.09),
    '--sel': 'rgba(255, 255, 255, 0.24)',
    '--sel-mt': 'rgba(255, 255, 255, 0.12)',
    '--sel-strong': 'rgba(255, 255, 255, 0.32)',
    '--sel-edge': 'rgba(255, 255, 255, 0.7)',
    '--clip-bg': rgba(mix(wave, '#000000', 0.86), 0.9),
    '--clip-bg-sel': rgba(mix(wave, '#000000', 0.72), 0.95),
    '--fade-shade': 'rgba(0, 0, 0, 0.5)',
    '--fade-line': 'rgba(255, 255, 255, 0.8)',
    '--beyond': 'rgba(60, 60, 60, 0.45)',
    '--ov-dim': 'rgba(0, 0, 0, 0.5)',
    '--meter-bg': '#000000',
    '--seg-on': wave,
    '--seg-off': rgba(wave, 0.12),
    '--clock-bg': '#000000',
    '--clock-border': shade,
    '--time-text': wave,
    '--shadow': '2px 2px 0 rgba(0, 0, 0, 0.35)',
    '--card-shadow': 'none',
    // margini în relief (folosite de stilurile din `:root[data-mode='classic']`)
    '--bevel-hi': hi,
    '--bevel-shade': shade,
    '--bevel-dark': darkest,
    '--title-a': v.titleA,
    '--title-b': v.titleB,
    '--title-text': v.titleText || '#ffffff',
  };
}

// Temele moderne (1.17): „tonul” panourilor și al fundalului; culoarea (accentul) și fundalul se aleg separat.
// Fără `base` = culorile de până acum (Închisă / Deschisă). grad = degradeul de sub fundaluri (aurora, unde, lumini).
export const MODERN_THEMES = {
  dark: { name: _t('Închisă'), mode: 'dark' },
  midnight: { name: _t('Miezul nopții'), mode: 'dark', base: '#070b16', panel: '#121b2e', text: '#e8eef9', muted: '#9fadc8', dim: '#6c7a97', grad: ['#050913', '#0c1630', '#060a15'] },
  graphite: { name: _t('Grafit'), mode: 'dark', base: '#121212', panel: '#1f1f1f', text: '#ededed', muted: '#ababab', dim: '#7a7a7a', grad: ['#0c0c0c', '#1b1b1b', '#0f0f0f'] },
  oled: { name: _t('Negru total (OLED)'), mode: 'dark', base: '#000000', panel: '#0b0b0b', text: '#f2f2f2', muted: '#a8a8a8', dim: '#767676', grad: ['#000000', '#000000', '#000000'] },
  espresso: { name: _t('Espresso'), mode: 'dark', base: '#120d0a', panel: '#231b16', text: '#f3eae3', muted: '#bcab9e', dim: '#89796d', grad: ['#0c0806', '#1d150f', '#100b08'] },
  // după stilurile cele mai apreciate la editoarele audio (culori și nume alese de noi): gri mediu-închis, gri-albastru rece,
  // neon pe mov-negru, retro cald, ocean adânc
  charcoal: { name: _t('Cărbune'), mode: 'dark', base: '#25272a', panel: '#33363a', text: '#eff1f3', muted: '#b6bbc1', dim: '#8a9097', grad: ['#202225', '#2c2f33', '#222427'] },
  polar: { name: _t('Polar'), mode: 'dark', base: '#1f242d', panel: '#2b323e', text: '#eceff4', muted: '#b4bccb', dim: '#87909f', grad: ['#1a1f27', '#273040', '#1c2129'] },
  neon: { name: _t('Neon'), mode: 'dark', base: '#0d0716', panel: '#1b112a', text: '#f3ecff', muted: '#bcabd9', dim: '#8a77ad', grad: ['#090412', '#1d0f33', '#0b0614'] },
  retro: { name: _t('Retro cald'), mode: 'dark', base: '#1d1b15', panel: '#2c2920', text: '#f3e9cf', muted: '#c5b99b', dim: '#958b72', grad: ['#181610', '#29251a', '#1a1812'] },
  ocean: { name: _t('Ocean adânc'), mode: 'dark', base: '#04212a', panel: '#0b2f3a', text: '#e7f0f1', muted: '#a0babf', dim: '#718f95', grad: ['#021a21', '#0a3240', '#031c24'] },
  // teme jazz (1.36.1; culori și nume alese de noi): vin roșu și lemn de club, alamă de saxofon, fum albastru-verzui
  jazzclub: { name: _t('Club de jazz'), mode: 'dark', base: '#170c0f', panel: '#2a171b', text: '#f6e9df', muted: '#c9aca3', dim: '#977d76', grad: ['#10070a', '#2c1519', '#130a0c'] },
  jazzbrass: { name: _t('Saxofon'), mode: 'dark', base: '#17130a', panel: '#292210', text: '#f7edc9', muted: '#c8b98a', dim: '#968a63', grad: ['#100d06', '#2b2310', '#130f07'] },
  jazzsmoke: { name: _t('Fum de club'), mode: 'dark', base: '#0d1819', panel: '#17292b', text: '#e6f0ec', muted: '#a3bdb7', dim: '#729089', grad: ['#091213', '#14292b', '#0a1516'] },
  light: { name: _t('Deschisă'), mode: 'light' },
  paper: { name: _t('Hârtie'), mode: 'light', base: '#eee8dc', panel: '#fbf8f1', text: '#28221a', muted: '#625849', dim: '#928778', grad: ['#f6f1e7', '#e9e1d0', '#f1ebdf'] },
  lavender: { name: _t('Lavandă'), mode: 'light', base: '#eae6f3', panel: '#f8f6fc', text: '#211b32', muted: '#5b5372', dim: '#8d86a2', grad: ['#f3f0f9', '#e3dcf0', '#efebf7'] },
  mint: { name: _t('Mentă'), mode: 'light', base: '#e2efe9', panel: '#f4faf7', text: '#12251d', muted: '#476155', dim: '#7d948a', grad: ['#eef7f3', '#dbebe3', '#eaf4ef'] },
  silver: { name: _t('Gri deschis'), mode: 'light', base: '#e3e3e3', panel: '#f6f6f6', text: '#1b1b1b', muted: '#595959', dim: '#8a8a8a', grad: ['#efefef', '#dedede', '#ebebeb'] },
  midgray: { name: _t('Gri mediu'), mode: 'light', base: '#bfc2c6', panel: '#d3d6d9', text: '#0f1114', muted: '#30343a', dim: '#4d5259', grad: ['#c8cbcf', '#b3b7bc', '#c4c7cb'] },
  peach: { name: _t('Piersică'), mode: 'light', base: '#f5e6de', panel: '#fdf6f2', text: '#2c1c16', muted: '#694f45', dim: '#9a8176', grad: ['#faeee8', '#efd9cd', '#f6e8e1'] },
  sky: { name: _t('Cer senin'), mode: 'light', base: '#dfeaf5', panel: '#f3f8fc', text: '#0e1d2d', muted: '#435669', dim: '#7b8ea2', grad: ['#ebf3fa', '#d3e2f1', '#e6eff8'] },
  jazzrose: { name: _t('Trandafir de seară'), mode: 'light', base: '#f0dfe0', panel: '#fbf3f3', text: '#2d1a1e', muted: '#6b4a50', dim: '#9b7f84', grad: ['#f7e9ea', '#e8cfd2', '#f3e2e4'] },
  jazzgold: { name: _t('Alamă lustruită'), mode: 'light', base: '#efe5c6', panel: '#faf5e3', text: '#2a2410', muted: '#62572f', dim: '#938759', grad: ['#f6eed2', '#e8dbb0', '#f1e7c6'] },
};
// ---------------------------------------------------------------- stiluri (1.45)
// Teme care amintesc de ferestrele unor sisteme de operare (de la 98 la 11, plus un telefon) și de un editor video.
// Sunt doar culori și forme (colțuri, degradeuri, relief, sticlă), alese de noi: nicio siglă, iconiță, poză de fundal
// sau font luate de la ele. Numele temelor sunt ale noastre; `like` spune doar de ce stil amintește (o descriere).
// base = pe ce temă se sprijină ('classic' = relief, 'light' / 'dark' = moderne); v = culorile clasice (ca la
// CLASSIC_VARIANTS); tone = tonul modern (ca la MODERN_THEMES); acc = accentul, wave = undele; glass = panouri de sticlă;
// bg = fundalul (CSS); head = bara de sus; font = scrisul.
const UI_FONT = "'Segoe UI', 'Noto Sans', 'DejaVu Sans', system-ui, sans-serif";
/** Grupele stilurilor (1.46), în ordinea din Setări → Aspect. */
export const STYLE_GROUPS = {
  os: { name: _t('Sisteme de operare'), sub: _t('Windows de la 98 la 11, macOS, iOS, Android, Linux') },
  audio: { name: _t('Programe audio'), sub: _t('Editoare și studiouri de sunet') },
  video: { name: _t('Programe video'), sub: _t('Editoare video și transmisiuni') },
  apps: { name: _t('Alte aplicații'), sub: _t('Playere, chat, cod, poze, jocuri') },
  more: { name: _t('Alte stiluri'), sub: _t('Retro, lemn, casetofon, pastel, contrast mare') },
  // 1.48: temele „pe negru” (varianta A „Negru curat”, aleasă de proprietar)
  bcode: { name: _t('Pe negru · editoare de cod'), sub: _t('Teme cunoscute din editoarele de cod, pe fundal negru, fără strălucire') },
  bapps: { name: _t('Pe negru · aplicații'), sub: _t('Culorile unor programe și aplicații cunoscute, pe negru') },
  bstyle: { name: _t('Pe negru · stiluri'), sub: _t('Chihlimbar, osciloscop, DJ, neon și altele, pe negru') },
};

/** Fundalul și panourile temelor „pe negru” (1.48): negru curat, panouri aproape negre, neutre. */
export const BLACK_BG = '#000000';
export const BLACK_PANEL = '#111111';
const BLACK_FONT = "'Inter', 'Noto Sans', system-ui, sans-serif";

/**
 * O temă „pe negru” (1.48): fundal negru simplu (fără degradeu, fără poză), panouri aproape negre, bara de sus neagră;
 * culorile temei apar doar la litere, accent, undă și linia de redare. `glow: false` = fără strălucire nicăieri
 * (linia de redare, ceasul, butoanele apăsate). [text, accent, undă, linia de redare]
 */
function onBlack(group, name, like, [text, acc, wave, playhead]) {
  return {
    th: BLACK_BG, name, like, base: 'dark', group, shape: 'soft', black: true, glow: false,
    tone: { base: BLACK_BG, panel: BLACK_PANEL, text, muted: mix(text, BLACK_PANEL, 0.3), dim: mix(text, BLACK_PANEL, 0.5) },
    acc, wave, playhead, head: BLACK_BG, bg: BLACK_BG, font: BLACK_FONT,
  };
}

export const STYLE_THEMES = {
  s98: {
    name: _t('Clasic 98'), like: 'Windows 98', base: 'classic', group: 'os',
    v: { face: '#c0c0c0', hi: '#ffffff', shade: '#808080', darkest: '#000000', acc: '#000080', panel3: '#d6d6d6', menu: '#ffffff', titleA: '#000080', titleB: '#1084d0' },
    wave: '#00ff40', bg: '#008080', font: "'MS Sans Serif', Tahoma, Verdana, 'DejaVu Sans', sans-serif",
  },
  sme: {
    name: _t('Clasic ME'), like: 'Windows ME', base: 'classic', group: 'os',
    v: { face: '#d4d0c8', hi: '#ffffff', shade: '#808080', darkest: '#404040', acc: '#0a246a', panel3: '#e4e1da', menu: '#ffffff', titleA: '#0a246a', titleB: '#3a6ea5' },
    wave: '#40ff60', bg: 'linear-gradient(180deg, #2f6f8f, #0f4f6f)', font: "Tahoma, Verdana, 'DejaVu Sans', sans-serif",
  },
  s2000: {
    name: _t('Clasic 2000'), like: 'Windows 2000', base: 'classic', group: 'os',
    v: { face: '#d4d0c8', hi: '#ffffff', shade: '#808080', darkest: '#404040', acc: '#0a246a', panel3: '#e4e1da', menu: '#f6f5f2', titleA: '#0a246a', titleB: '#a6caf0' },
    wave: '#2ee860', bg: '#3a6ea5', font: "Tahoma, Verdana, 'DejaVu Sans', sans-serif",
  },
  sxp: {
    th: '#0a5ae6', name: _t('Câmpie albastră'), like: 'Windows XP', base: 'light', group: 'os',
    tone: { base: '#ece9d8', panel: '#f4f3ee', text: '#000000', muted: '#3b3b3b', dim: '#6f6f6f' },
    acc: '#316ac5', wave: '#245edb', head: 'linear-gradient(180deg, #3d95ff 0%, #0a5fe8 12%, #0050e0 55%, #0a5ae6 88%, #003dc0 100%)',
    bg: 'linear-gradient(180deg, #3b7de0 0%, #77aef0 38%, #b9d9f7 55%, #7fbf4a 58%, #4f9a2a 75%, #3d7f1f 100%)', font: "Tahoma, 'Segoe UI', 'DejaVu Sans', sans-serif",
  },
  svista: {
    th: '#1d3a46', name: _t('Sticlă fumurie'), like: 'Windows Vista', base: 'dark', group: 'os', glass: true,
    tone: { base: '#081419', panel: '#16303b', text: '#eef6fa', muted: '#a9c3cf', dim: '#7895a2' },
    acc: '#3fb6f2', wave: '#5fd0ff', head: 'linear-gradient(180deg, rgba(255,255,255,0.22), rgba(255,255,255,0.04) 48%, rgba(0,0,0,0.25) 52%, rgba(0,0,0,0.4))',
    bg: 'radial-gradient(ellipse 70% 55% at 30% 70%, rgba(40, 180, 120, 0.55), transparent 70%), radial-gradient(ellipse 60% 50% at 75% 30%, rgba(30, 120, 200, 0.5), transparent 70%), linear-gradient(160deg, #03141a, #0a2a33 55%, #041016)', font: UI_FONT,
  },
  s7: {
    th: '#a9cdef', name: _t('Sticlă de cer'), like: 'Windows 7', base: 'light', group: 'os', glass: true,
    tone: { base: '#cfe0f3', panel: '#f2f5f9', text: '#000000', muted: '#333333', dim: '#6a6a6a' },
    acc: '#3399ff', wave: '#1f6fc5', head: 'linear-gradient(180deg, rgba(220, 236, 252, 0.85), rgba(170, 205, 240, 0.75) 50%, rgba(150, 190, 232, 0.75))',
    bg: 'radial-gradient(ellipse 60% 40% at 60% 45%, rgba(120, 200, 255, 0.55), transparent 70%), linear-gradient(165deg, #0d3c84, #1d64c0 50%, #0b2f6d)', font: UI_FONT,
  },
  s8: {
    th: '#4b1a7c', name: _t('Plăci mov'), like: 'Windows 8', base: 'light', group: 'os',
    tone: { base: '#e6e6e6', panel: '#ffffff', text: '#000000', muted: '#444444', dim: '#777777' },
    acc: '#7a2fbe', wave: '#6b23b0', head: '#4b1a7c', bg: '#4b1a7c', font: UI_FONT,
  },
  s81: {
    th: '#0e3a5c', name: _t('Plăci de seară'), like: 'Windows 8.1', base: 'dark', group: 'os',
    tone: { base: '#1b1b1f', panel: '#2a2a30', text: '#ffffff', muted: '#c8c8cc', dim: '#8f8f95' },
    acc: '#1ba1e2', wave: '#33b5f0', head: '#0e3a5c', bg: '#0e3a5c', font: UI_FONT,
  },
  s10: {
    th: '#ffffff', name: _t('Plat albastru'), like: 'Windows 10', base: 'light', group: 'os',
    tone: { base: '#f0f0f0', panel: '#ffffff', text: '#000000', muted: '#444444', dim: '#767676' },
    acc: '#0078d7', wave: '#0067b8', head: '#ffffff',
    bg: 'radial-gradient(ellipse 45% 70% at 55% 50%, rgba(80, 160, 255, 0.55), transparent 70%), linear-gradient(160deg, #031a3d, #0a3f8c 55%, #04224d)', font: UI_FONT,
  },
  s11: {
    th: '#f3f3f3', name: _t('Colțuri moi'), like: 'Windows 11', base: 'light', group: 'os',
    tone: { base: '#f3f3f3', panel: '#fbfbfb', text: '#1b1b1b', muted: '#5c5c5c', dim: '#8a8a8a' },
    acc: '#005fb8', wave: '#0067c0', head: '#f3f3f3',
    bg: 'radial-gradient(ellipse 60% 70% at 70% 60%, rgba(110, 160, 235, 0.45), transparent 70%), radial-gradient(ellipse 50% 60% at 25% 30%, rgba(170, 200, 245, 0.5), transparent 70%), linear-gradient(160deg, #e9f0fb, #d6e3f7)', font: "'Segoe UI Variable', 'Segoe UI', 'Noto Sans', system-ui, sans-serif",
  },
  sios: {
    th: '#f9f9f9', name: _t('Buzunar'), like: 'iOS', base: 'light', group: 'os',
    tone: { base: '#f2f2f7', panel: '#ffffff', text: '#000000', muted: '#3c3c43', dim: '#8e8e93' },
    acc: '#007aff', wave: '#007aff', head: 'rgba(249, 249, 249, 0.94)', bg: '#f2f2f7', font: "-apple-system, 'SF Pro Text', 'Helvetica Neue', 'Inter', system-ui, sans-serif",
  },
  sfilm: {
    th: '#17171a', name: _t('Montaj video'), like: 'Filmora', base: 'dark', group: 'video',
    tone: { base: '#111113', panel: '#1c1c20', text: '#f2f2f4', muted: '#a6a6ad', dim: '#74747b' },
    acc: '#13d6c1', wave: '#13d6c1', head: '#17171a', bg: '#111113', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  // 1.45: și în stilul altor programe de sunet și video (culori și forme alese de noi, fără nimic luat de la ele)
  // 1.51: așezarea „ca în poza” unui prieten al proprietarului, în stilul Cool Edit Pro (layout: 'ce'): rigla sub undă,
  // scala cu eșantioane în dreapta, Play/Stop pe două rânduri, ceasul mare alb care umple panoul, tabelul Selecție /
  // Vedere, zonele care se trag de margine. Numele, culorile și iconițele sunt ale noastre (nimic copiat).
  sce: {
    name: _t('Studio clasic'), like: 'Cool Edit Pro', base: 'classic', group: 'audio', layout: 'ce', clock: 'regular',
    // 1.51: lista de fișiere din stânga plină, în griul închis din poză (nu albă), cu litere deschise
    v: { face: '#8b929a', hi: '#b8bec5', shade: '#5b6168', darkest: '#24282c', acc: '#1d3f7a', panel3: '#9aa1a9', field: '#3b4148', menu: '#dfe2e6', titleA: '#1d3f7a', titleB: '#5f7fae' },
    wave: '#22e8a0', bg: '#8b929a', font: "Tahoma, Verdana, 'DejaVu Sans', sans-serif",
    vars: { '--seg-on': '#f2f2f2', '--seg-off': 'rgba(242, 242, 242, 0.08)', '--clock-bg': '#8b929a', '--clock-border': '#5b6168', '--time-text': '#ffffff', '--overview-box': '#22e8a0' },
  },
  // 1.51: același aspect, în gri închis (varianta C din machete, cerută și ea)
  scen: {
    th: '#3d4249', name: _t('Studio clasic închis'), like: 'Cool Edit Pro', base: 'classic', group: 'audio', layout: 'ce', clock: 'regular',
    v: { dark: true, face: '#3d4249', hi: '#5c636c', shade: '#23272c', darkest: '#0f1113', acc: '#2c5fae', accInk: '#ffffff', accText: '#a9cbff', panel3: '#464c54', field: '#24282d', menu: '#353a40', text: '#eef0f2', muted: '#c3c8ce', dim: '#8f969e', titleA: '#1d3f7a', titleB: '#4a6fa8' },
    wave: '#22e8a0', bg: '#3d4249', font: "Tahoma, Verdana, 'DejaVu Sans', sans-serif",
    vars: { '--seg-on': '#f2f2f2', '--seg-off': 'rgba(242, 242, 242, 0.08)', '--clock-bg': '#2f343a', '--clock-border': '#1c1f23', '--time-text': '#ffffff', '--overview-box': '#22e8a0' },
  },
  saud: {
    th: '#262626', name: _t('Studio întunecat'), like: 'Adobe Audition', base: 'dark', group: 'audio',
    tone: { base: '#1b1b1b', panel: '#262626', text: '#e8e8e8', muted: '#a8a8a8', dim: '#787878' },
    acc: '#2d8ceb', wave: '#33d66b', head: '#262626', bg: '#1b1b1b', font: UI_FONT,
  },
  sprem: {
    th: '#232323', name: _t('Montaj profesional'), like: 'Adobe Premiere Pro', base: 'dark', group: 'video',
    tone: { base: '#1d1d1d', panel: '#232323', text: '#e6e6e6', muted: '#a3a3a3', dim: '#747474' },
    acc: '#3e8bf0', wave: '#8d8cf5', head: '#232323', bg: '#1d1d1d', font: UI_FONT,
  },
  sres: {
    th: '#28282b', name: _t('Sală de culoare'), like: 'DaVinci Resolve', base: 'dark', group: 'video',
    tone: { base: '#1c1c1e', panel: '#28282b', text: '#e3e3e6', muted: '#a2a2a8', dim: '#727278' },
    acc: '#e8833a', wave: '#d6a23c', head: '#1f1f21', bg: '#1c1c1e', font: UI_FONT,
  },
  saudy: {
    th: '#d9d9d9', name: _t('Undă albastră'), like: 'Audacity', base: 'light', group: 'audio',
    tone: { base: '#e2e2e2', panel: '#f2f2f2', text: '#111111', muted: '#3d3d3d', dim: '#6e6e6e' },
    acc: '#2f5fb8', wave: '#3434c8', head: '#d9d9d9', bg: '#d2d2d2', font: UI_FONT,
  },
  sfl: {
    th: '#3a4148', name: _t('Studio de ritmuri'), like: 'FL Studio', base: 'dark', group: 'audio',
    tone: { base: '#2b3035', panel: '#3a4148', text: '#e9ecef', muted: '#aab3bb', dim: '#7d868e' },
    acc: '#ff9a2e', wave: '#9be06a', head: '#3a4148', bg: '#23272b', font: UI_FONT,
  },
  sabl: {
    th: '#3c3c3c', name: _t('Scenă live'), like: 'Ableton Live', base: 'dark', group: 'audio',
    tone: { base: '#2c2c2c', panel: '#3c3c3c', text: '#e9e9e9', muted: '#b0b0b0', dim: '#848484' },
    acc: '#ffad33', wave: '#ffad33', head: '#363636', bg: '#262626', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  scap: {
    th: '#0f0f10', name: _t('Tăieturi rapide'), like: 'CapCut', base: 'dark', group: 'video',
    tone: { base: '#0a0a0b', panel: '#18181a', text: '#f4f4f5', muted: '#a1a1a8', dim: '#6f6f76' },
    acc: '#22d3ee', wave: '#22d3ee', head: '#0f0f10', bg: '#0a0a0b', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sspot: {
    th: '#000000', name: _t('Listă de redare'), like: 'Spotify', base: 'dark', group: 'apps',
    tone: { base: '#000000', panel: '#121212', text: '#ffffff', muted: '#b3b3b3', dim: '#7a7a7a' },
    acc: '#1ed760', wave: '#1ed760', head: '#000000', bg: '#000000', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  // 1.46: încă multe, în grupe (sisteme, programe audio, video, aplicații, alte stiluri); nume și culori ale noastre
  smac: {
    th: '#d9d9d9', name: _t('Aluminiu lucios'), like: 'macOS', base: 'light', group: 'os', shape: 'round',
    tone: { base: '#e9e9eb', panel: '#f6f6f7', text: '#1d1d1f', muted: '#4a4a4f', dim: '#7c7c82' },
    acc: '#0a84ff', wave: '#0a84ff', head: 'linear-gradient(180deg, #f3f3f4, #dcdcde)',
    bg: 'linear-gradient(160deg, #5f8fd8, #9a7fd2 55%, #e79bb3)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sdroid: {
    th: '#e8def8', name: _t('Material de toamnă'), like: 'Android', base: 'light', group: 'os', shape: 'pill',
    tone: { base: '#f3edf7', panel: '#fffbfe', text: '#1c1b1f', muted: '#49454f', dim: '#79747e' },
    acc: '#6750a4', wave: '#6750a4', head: '#f3edf7',
    bg: 'linear-gradient(160deg, #e8def8, #f6edff 60%, #ffd8e4)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  subu: {
    th: '#2c001e', name: _t('Vânătă și portocală'), like: 'Ubuntu', base: 'dark', group: 'os', shape: 'round',
    tone: { base: '#1d1d1d', panel: '#2c2c2c', text: '#f7f7f7', muted: '#c3c3c3', dim: '#8f8f8f' },
    acc: '#e95420', wave: '#ff7a45', head: 'linear-gradient(180deg, #3e0a2e, #2c001e)',
    bg: 'linear-gradient(135deg, #2c001e, #77216f 60%, #e95420)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  skde: {
    th: '#31363b', name: _t('Briză'), like: 'KDE Plasma', base: 'dark', group: 'os', shape: 'soft',
    tone: { base: '#1b1e20', panel: '#2a2e32', text: '#fcfcfc', muted: '#bdc3c7', dim: '#8a9096' },
    acc: '#3daee9', wave: '#3daee9', head: '#31363b',
    bg: 'linear-gradient(160deg, #0f2a3f, #1d4e6e 55%, #0b1a26)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sgnome: {
    th: '#303030', name: _t('Ardezie blândă'), like: 'GNOME', base: 'dark', group: 'os', shape: 'round',
    tone: { base: '#1e1e1e', panel: '#303030', text: '#ffffff', muted: '#c0c0c0', dim: '#8c8c8c' },
    acc: '#3584e4', wave: '#62a0ea', head: '#303030',
    bg: 'linear-gradient(160deg, #1a2b45, #24365a 55%, #141c2c)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  smint: {
    th: '#2b2b2b', name: _t('Frunză verde'), like: 'Linux Mint', base: 'dark', group: 'os', shape: 'soft',
    tone: { base: '#1f1f1f', panel: '#2d2d2d', text: '#f2f2f2', muted: '#bdbdbd', dim: '#8a8a8a' },
    acc: '#6ab04c', wave: '#8fd26b', head: '#2d2d2d',
    bg: 'linear-gradient(160deg, #1b2a1b, #2d4a2a 55%, #121a12)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  schrome: {
    th: '#dfe3e8', name: _t('Nori de birou'), like: 'ChromeOS', base: 'light', group: 'os', shape: 'pill',
    tone: { base: '#eef1f4', panel: '#ffffff', text: '#202124', muted: '#5f6368', dim: '#80868b' },
    acc: '#1a73e8', wave: '#1a73e8', head: '#eef1f4',
    bg: 'linear-gradient(160deg, #cfe2ff, #e8f0fe 55%, #d2e3fc)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sptools: {
    th: '#3a3f47', name: _t('Sala de control'), like: 'Pro Tools', base: 'dark', group: 'audio', shape: 'square',
    tone: { base: '#24272c', panel: '#353a41', text: '#f0f2f5', muted: '#b4bac3', dim: '#848b95' },
    acc: '#4f9cf7', wave: '#8ec5ff', head: 'linear-gradient(180deg, #454b54, #353a41)',
    bg: '#1c1f23', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  slogic: {
    th: '#2c2c2e', name: _t('Consolă argintie'), like: 'Logic Pro', base: 'dark', group: 'audio', shape: 'round',
    tone: { base: '#1c1c1e', panel: '#2c2c2e', text: '#f2f2f7', muted: '#aeaeb2', dim: '#7c7c80' },
    acc: '#f2b134', wave: '#5ac8fa', head: 'linear-gradient(180deg, #3a3a3c, #2c2c2e)',
    bg: '#161618', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sreaper: {
    th: '#40454a', name: _t('Câmp de grâu'), like: 'REAPER', base: 'dark', group: 'audio', shape: 'square',
    tone: { base: '#2b2f33', panel: '#40454a', text: '#eceff1', muted: '#b0b8bf', dim: '#838b92' },
    acc: '#e0b44c', wave: '#6fd08c', head: '#40454a',
    bg: '#24282b', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  scubase: {
    th: '#3a4049', name: _t('Studio albastru'), like: 'Cubase', base: 'dark', group: 'audio', shape: 'soft',
    tone: { base: '#23272d', panel: '#363c45', text: '#eef2f7', muted: '#afb8c4', dim: '#7f8996' },
    acc: '#3aa0ff', wave: '#64c3ff', head: 'linear-gradient(180deg, #424a55, #363c45)',
    bg: '#1b1f24', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sone: {
    th: '#2e3339', name: _t('Prima scenă'), like: 'Studio One', base: 'dark', group: 'audio', shape: 'soft',
    tone: { base: '#1f2327', panel: '#2e3339', text: '#eef1f4', muted: '#adb5bd', dim: '#7d858d' },
    acc: '#40b3e0', wave: '#8bd36b', head: '#2e3339',
    bg: '#181b1e', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sgarage: {
    th: '#3a332c', name: _t('Garajul cu chitare'), like: 'GarageBand', base: 'dark', group: 'audio', shape: 'round',
    tone: { base: '#221e1a', panel: '#3a332c', text: '#f7f1ea', muted: '#c9bba9', dim: '#978979' },
    acc: '#f29e38', wave: '#5cd6ff', head: 'linear-gradient(180deg, #5a4a3a, #3a332c)',
    bg: 'linear-gradient(160deg, #2a1f16, #4a3524 55%, #1c1510)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sforge: {
    th: '#2a2a2a', name: _t('Nicovala'), like: 'Sound Forge', base: 'dark', group: 'audio', shape: 'square',
    tone: { base: '#161616', panel: '#2a2a2a', text: '#f5f5f5', muted: '#bdbdbd', dim: '#8a8a8a' },
    acc: '#f7b500', wave: '#ffd23f', head: 'linear-gradient(180deg, #3a3a3a, #262626)',
    bg: '#101010', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sbitwig: {
    th: '#2b2b2b', name: _t('Laborator portocaliu'), like: 'Bitwig Studio', base: 'dark', group: 'audio', shape: 'square',
    tone: { base: '#1a1a1a', panel: '#2b2b2b', text: '#f0f0f0', muted: '#b5b5b5', dim: '#858585' },
    acc: '#ff5a00', wave: '#ff9b4a', head: '#262626',
    bg: '#141414', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sfcp: {
    th: '#2c2c2e', name: _t('Cutie neagră'), like: 'Final Cut Pro', base: 'dark', group: 'video', shape: 'round',
    tone: { base: '#161618', panel: '#2a2a2d', text: '#f2f2f7', muted: '#aeaeb2', dim: '#7c7c80' },
    acc: '#7f6df2', wave: '#3fc0ff', head: '#232325',
    bg: '#101012', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  svegas: {
    th: '#32353a', name: _t('Bandă de montaj'), like: 'VEGAS Pro', base: 'dark', group: 'video', shape: 'square',
    tone: { base: '#1f2124', panel: '#32353a', text: '#eef0f2', muted: '#b2b7bd', dim: '#83888e' },
    acc: '#2f8de4', wave: '#7fd36b', head: 'linear-gradient(180deg, #3c4046, #2c2f34)',
    bg: '#18191b', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  savid: {
    th: '#283142', name: _t('Cameră de montaj'), like: 'Avid Media Composer', base: 'dark', group: 'video', shape: 'square',
    tone: { base: '#161c26', panel: '#283142', text: '#eaf0fa', muted: '#aab6c8', dim: '#7a879a' },
    acc: '#8ab4ff', wave: '#71e0b2', head: '#202838',
    bg: '#0f141c', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  skden: {
    th: '#31363b', name: _t('Montaj liber'), like: 'Kdenlive', base: 'dark', group: 'video', shape: 'soft',
    tone: { base: '#202326', panel: '#31363b', text: '#f4f6f7', muted: '#b8c0c6', dim: '#879097' },
    acc: '#29b6c9', wave: '#7cd9a8', head: '#2a2e32',
    bg: '#16181a', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sshot: {
    th: '#353535', name: _t('Cadru cu cadru'), like: 'Shotcut', base: 'dark', group: 'video', shape: 'soft',
    tone: { base: '#232323', panel: '#353535', text: '#f0f0f0', muted: '#b8b8b8', dim: '#878787' },
    acc: '#36a3d9', wave: '#59c36a', head: '#2d2d2d',
    bg: '#1a1a1a', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sobs: {
    th: '#2b2e38', name: _t('Pe post'), like: 'OBS Studio', base: 'dark', group: 'video', shape: 'soft',
    tone: { base: '#1a1c22', panel: '#2b2e38', text: '#eef0f6', muted: '#adb2c2', dim: '#7c8193' },
    acc: '#476be0', wave: '#3dd68c', head: '#22252d',
    bg: '#131418', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  swamp: {
    th: '#2a2a35', name: _t('Amplificator vechi'), like: 'Winamp', base: 'dark', group: 'apps', shape: 'square',
    tone: { base: '#15151b', panel: '#2a2a35', text: '#e8e8f0', muted: '#b0b0c0', dim: '#80808f' },
    acc: '#00c800', wave: '#00ff2a', head: 'linear-gradient(180deg, #5a5a6e, #2a2a35 60%, #1c1c24)',
    bg: 'linear-gradient(160deg, #1c1c24, #2e2e3c 55%, #101016)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  svlc: {
    th: '#ff8800', name: _t('Con portocaliu'), like: 'VLC', base: 'light', group: 'apps', shape: 'soft',
    tone: { base: '#ececec', panel: '#ffffff', text: '#111111', muted: '#444444', dim: '#767676' },
    acc: '#c25e00', wave: '#ff8800', head: 'linear-gradient(180deg, #ffffff, #e6e6e6)',
    bg: '#d8d8d8', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  situnes: {
    th: '#cfcfcf', name: _t('Discotecă argintie'), like: 'iTunes', base: 'light', group: 'apps', shape: 'round',
    tone: { base: '#e4e4e4', panel: '#f7f7f7', text: '#141414', muted: '#454545', dim: '#757575' },
    acc: '#1f6fd0', wave: '#2b8cf2', head: 'linear-gradient(180deg, #ededed, #c4c4c4)',
    bg: 'linear-gradient(180deg, #dadada, #b8b8b8)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sdiscord: {
    th: '#2b2d31', name: _t('Seară la sfat'), like: 'Discord', base: 'dark', group: 'apps', shape: 'round',
    tone: { base: '#1e1f22', panel: '#2b2d31', text: '#f2f3f5', muted: '#b5bac1', dim: '#80848e' },
    acc: '#5865f2', wave: '#8b94ff', head: '#1e1f22',
    bg: '#111214', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  svscode: {
    th: '#252526', name: _t('Editor de cod'), like: 'Visual Studio Code', base: 'dark', group: 'apps', shape: 'square',
    tone: { base: '#1e1e1e', panel: '#252526', text: '#d4d4d4', muted: '#a8a8a8', dim: '#7a7a7a' },
    acc: '#007acc', wave: '#4fc1ff', head: '#3c3c3c',
    bg: '#181818', font: "'DejaVu Sans Mono', 'Noto Sans Mono', monospace",
  },
  sps: {
    th: '#323232', name: _t('Atelier de poze'), like: 'Photoshop', base: 'dark', group: 'apps', shape: 'soft',
    tone: { base: '#1e1e1e', panel: '#323232', text: '#f0f0f0', muted: '#b8b8b8', dim: '#878787' },
    acc: '#31a8ff', wave: '#31a8ff', head: '#2b2b2b',
    bg: '#161616', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  ssteam: {
    th: '#1b2838', name: _t('Seară de jocuri'), like: 'Steam', base: 'dark', group: 'apps', shape: 'soft',
    tone: { base: '#171a21', panel: '#1b2838', text: '#c7d5e0', muted: '#8f98a0', dim: '#6d7880' },
    acc: '#66c0f4', wave: '#66c0f4', head: 'linear-gradient(180deg, #171a21, #1b2838)',
    bg: 'linear-gradient(180deg, #1b2838, #2a475e)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  ssynth: {
    th: '#3b0f5c', name: _t('Apus sintetic'), like: _t('anii ’80, synthwave'), base: 'dark', group: 'more', shape: 'soft',
    tone: { base: '#140a24', panel: '#26123f', text: '#fbeaff', muted: '#d3b3e6', dim: '#a27fb8' },
    acc: '#ff3cac', wave: '#2de2e6', head: 'linear-gradient(90deg, #ff3cac, #784ba0 50%, #2b86c5)',
    bg: 'linear-gradient(180deg, #140a24 0%, #3b0f5c 55%, #ff3cac 100%)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  scrt: {
    th: '#051405', name: _t('Monitor vechi'), like: _t('ecran verde, CRT'), base: 'dark', group: 'more', shape: 'square',
    tone: { base: '#020a02', panel: '#061806', text: '#7dff7d', muted: '#4fcf4f', dim: '#3a9a3a' },
    acc: '#33ff33', wave: '#33ff33', head: '#061806',
    bg: 'repeating-linear-gradient(180deg, #020a02 0 2px, #041204 2px 4px)', font: "'DejaVu Sans Mono', 'Noto Sans Mono', monospace",
  },
  swood: {
    th: '#4a2c17', name: _t('Lemn de studio'), like: _t('panouri de lemn'), base: 'dark', group: 'more', shape: 'soft',
    tone: { base: '#1d140e', panel: '#2e2016', text: '#f8ecdf', muted: '#d1b89c', dim: '#9f876d' },
    acc: '#e0a052', wave: '#f0c27b', head: 'linear-gradient(180deg, #7a4d2a, #4a2c17)',
    bg: 'linear-gradient(160deg, #2a1a10, #4a2c17 55%, #1a110a)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  stape: {
    th: '#2c2c2c', name: _t('Casetofon'), like: _t('bandă magnetică'), base: 'dark', group: 'more', shape: 'square',
    tone: { base: '#181818', panel: '#2a2a2a', text: '#f1ece0', muted: '#c7c0b0', dim: '#958e80' },
    acc: '#d64541', wave: '#e8d8b0', head: 'linear-gradient(180deg, #5a5a5a, #2c2c2c)',
    bg: 'linear-gradient(160deg, #222222, #353535 55%, #151515)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  shc: {
    th: '#000000', name: _t('Contrast mare'), like: _t('pentru vedere slabă'), base: 'dark', group: 'more', shape: 'square',
    tone: { base: '#000000', panel: '#000000', text: '#ffffff', muted: '#ffffff', dim: '#e6e6e6' },
    acc: '#ffff00', wave: '#00ffff', head: '#000000',
    bg: '#000000', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  spastel: {
    th: '#fbe4f1', name: _t('Bomboane'), like: _t('culori pastel'), base: 'light', group: 'more', shape: 'pill',
    tone: { base: '#fdf2f8', panel: '#ffffff', text: '#2b1b2e', muted: '#5e4a63', dim: '#857089' },
    acc: '#a24bd6', wave: '#e5539b', head: '#fbe4f1',
    bg: 'linear-gradient(160deg, #fde2f3, #e9e3ff 55%, #dff6ff)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  ssepia: {
    th: '#d9c7a8', name: _t('Fotografie veche'), like: _t('sepia'), base: 'light', group: 'more', shape: 'soft',
    tone: { base: '#efe4d0', panel: '#f8f1e3', text: '#2f2114', muted: '#5c4630', dim: '#86705a' },
    acc: '#8b5a2b', wave: '#7a4a1f', head: '#e2d3b8',
    bg: '#d9c7a8', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  sgrid: {
    th: '#e6f2ea', name: _t('Hârtie milimetrică'), like: _t('caiet de inginer'), base: 'light', group: 'more', shape: 'square',
    tone: { base: '#f2f8f4', panel: '#ffffff', text: '#0f2a1a', muted: '#34533f', dim: '#5f7d69' },
    acc: '#1f8a4c', wave: '#1f6f9a', head: '#e6f2ea',
    bg: 'repeating-linear-gradient(0deg, #f2f8f4 0 19px, #d4e8da 19px 20px), repeating-linear-gradient(90deg, transparent 0 19px, #d4e8da 19px 20px)', font: "'Inter', 'Noto Sans', system-ui, sans-serif",
  },
  // 1.48: pe negru — numele sunt ale noastre; dedesubt, mic, „în stilul …” (doar culorile, fără sigle sau fonturi)
  ndracula: onBlack('bcode', _t('Liliac de noapte'), 'Dracula', ['#f8f8f2', '#bd93f9', '#ff79c6', '#f1fa8c']),
  nnord: onBlack('bcode', _t('Fiord înghețat'), 'Nord', ['#eceff4', '#88c0d0', '#81a1c1', '#ebcb8b']),
  ngruvbox: onBlack('bcode', _t('Toamnă caldă'), 'Gruvbox', ['#ebdbb2', '#fe8019', '#b8bb26', '#fabd2f']),
  nmocha: onBlack('bcode', _t('Cafea cu lapte'), 'Catppuccin Mocha', ['#cdd6f4', '#cba6f7', '#89b4fa', '#f9e2af']),
  nsolar: onBlack('bcode', _t('Soare pe mare'), 'Solarized Dark', ['#93a1a1', '#268bd2', '#2aa198', '#b58900']),
  nmonokai: onBlack('bcode', _t('Neon de birou'), 'Monokai', ['#f8f8f2', '#a6e22e', '#66d9ef', '#f92672']),
  nonedark: onBlack('bcode', _t('Seara programatorului'), 'One Dark', ['#abb2bf', '#61afef', '#98c379', '#e5c07b']),
  ntokyo: onBlack('bcode', _t('Luminile orașului'), 'Tokyo Night', ['#c0caf5', '#7aa2f7', '#bb9af7', '#e0af68']),
  nrosepine: onBlack('bcode', _t('Grădină de seară'), 'Rosé Pine', ['#e0def4', '#c4a7e7', '#ebbcba', '#f6c177']),
  neverforest: onBlack('bcode', _t('Pădure de brazi'), 'Everforest', ['#d3c6aa', '#a7c080', '#83c092', '#dbbc7f']),
  nkanagawa: onBlack('bcode', _t('Marele val'), 'Kanagawa', ['#dcd7ba', '#7e9cd8', '#957fb8', '#e6c384']),
  nayu: onBlack('bcode', _t('Nisip de noapte'), 'Ayu Dark', ['#bfbdb6', '#e6b450', '#39bae6', '#aad94c']),
  nnightowl: onBlack('bcode', _t('Bufnița'), 'Night Owl', ['#d6deeb', '#82aaff', '#c792ea', '#addb67']),
  ncobalt: onBlack('bcode', _t('Albastru cobalt'), 'Cobalt2', ['#ffffff', '#ffc600', '#9effff', '#ff9d00']),
  npalenight: onBlack('bcode', _t('Violet pal'), 'Palenight', ['#a6accd', '#c792ea', '#82aaff', '#ffcb6b']),
  ngithub: onBlack('bcode', _t('Depozit de noapte'), 'GitHub Dark', ['#e6edf3', '#2f81f7', '#3fb950', '#d29922']),
  noceanic: onBlack('bcode', _t('Larg de mare'), 'Oceanic Next', ['#d8dee9', '#6699cc', '#5fb3b3', '#fac863']),
  ntomorrow: onBlack('bcode', _t('Mină de creion'), 'Tomorrow Night', ['#c5c8c6', '#81a2be', '#b5bd68', '#f0c674']),
  nzenburn: onBlack('bcode', _t('Grădină zen'), 'Zenburn', ['#dcdccc', '#8cd0d3', '#7f9f7f', '#f0dfaf']),
  nhorizon: onBlack('bcode', _t('Orizont la apus'), 'Horizon', ['#d5d8da', '#e95678', '#25b0bc', '#fab795']),
  npoimandres: onBlack('bcode', _t('Mentă rece'), 'Poimandres', ['#a6accd', '#5de4c7', '#89ddff', '#fffac2']),
  nmoonlight: onBlack('bcode', _t('Lună plină'), 'Moonlight', ['#c8d3f5', '#82aaff', '#c099ff', '#ffc777']),
  npurple: onBlack('bcode', _t('Mov și aur'), 'Shades of Purple', ['#ffffff', '#fad000', '#a599e9', '#ff9d00']),
  niceberg: onBlack('bcode', _t('Ghețar'), 'Iceberg', ['#c6c8d1', '#84a0c6', '#89b8c2', '#e2a478']),
  noxocarbon: onBlack('bcode', _t('Carbon'), 'Oxocarbon', ['#f2f4f8', '#78a9ff', '#ee5396', '#08bdba']),
  nsnazzy: onBlack('bcode', _t('Pastel electric'), 'Snazzy', ['#eff0eb', '#57c7ff', '#ff6ac1', '#f3f99d']),
  nandromeda: onBlack('bcode', _t('Galaxie'), 'Andromeda', ['#d5ced9', '#00e8c6', '#c74ded', '#ffe66d']),
  npanda: onBlack('bcode', _t('Bambus'), 'Panda', ['#e6e6e6', '#19f9d8', '#ff75b5', '#ffb86c']),
  nflexoki: onBlack('bcode', _t('Hârtie și cerneală'), 'Flexoki', ['#cecdc3', '#da702c', '#3aa99f', '#d0a215']),
  nnightfox: onBlack('bcode', _t('Lac de munte'), 'Nightfox', ['#cdcecf', '#719cd6', '#63cdcf', '#dbc074']),
  nvesper: onBlack('bcode', _t('Ceas de seară'), 'Vesper', ['#ffffff', '#ffc799', '#99ffe4', '#ff8080']),
  nmelange: onBlack('bcode', _t('Cafenea'), 'Melange', ['#ece1d7', '#e49b5d', '#89b3b6', '#ebc06d']),
  nsonokai: onBlack('bcode', _t('Petrecere'), 'Sonokai', ['#e2e2e3', '#fc5d7c', '#76cce0', '#e7c664']),
  ngotham: onBlack('bcode', _t('Oraș întunecat'), 'Gotham', ['#99d1ce', '#33859e', '#2aa889', '#edb443']),
  njelly: onBlack('bcode', _t('Drajeuri'), 'Jellybeans', ['#e8e8d3', '#8197bf', '#99ad6a', '#fad07a']),
  ndarcula: onBlack('bcode', _t('Cafea neagră'), 'Darcula (JetBrains)', ['#a9b7c6', '#cc7832', '#6a8759', '#ffc66d']),
  nxcode: onBlack('bcode', _t('Atelier de aplicații'), 'Xcode', ['#ffffff', '#5dd8ff', '#fc5fa3', '#d0bf69']),
  neighties: onBlack('bcode', _t('Calculator vechi'), 'Base16 Eighties', ['#d3d0c8', '#6699cc', '#99cc99', '#ffcc66']),
  ntwilight: onBlack('bcode', _t('Înserare'), 'Twilight', ['#f8f8f8', '#cda869', '#8f9d6a', '#f9ee98']),
  nfleet: onBlack('bcode', _t('Port noaptea'), 'Fleet', ['#d6d6dd', '#87c3ff', '#82d2ce', '#ebc88d']),
  nblender: onBlack('bapps', _t('Atelier 3D'), 'Blender', ['#e6e6e6', '#e87d0d', '#6d9bd8', '#5a8ee0']),
  nfigma: onBlack('bapps', _t('Planșetă'), 'Figma', ['#ffffff', '#0d99ff', '#9747ff', '#ffc700']),
  nslack: onBlack('bapps', _t('Canal de echipă'), 'Slack', ['#d1d2d3', '#36c5f0', '#2eb67d', '#ecb22e']),
  nobsidian: onBlack('bapps', _t('Piatră vulcanică'), 'Obsidian', ['#dadada', '#8b6cef', '#a68af9', '#e0de71']),
  nyoutube: onBlack('bapps', _t('Canal video'), 'YouTube', ['#f1f1f1', '#ff0033', '#3ea6ff', '#ffffff']),
  ntwitch: onBlack('bapps', _t('Pe viu'), 'Twitch', ['#efeff1', '#9146ff', '#bf94ff', '#eb0400']),
  ntelegram: onBlack('bapps', _t('Avion de hârtie'), 'Telegram', ['#f5f5f5', '#5288c1', '#6ab3f3', '#f5c242']),
  nwhatsapp: onBlack('bapps', _t('Mesaje verzi'), 'WhatsApp', ['#e9edef', '#00a884', '#53bdeb', '#ffd279']),
  ntiktok: onBlack('bapps', _t('Clipuri scurte'), 'TikTok', ['#ffffff', '#fe2c55', '#25f4ee', '#ffffff']),
  nsoundcloud: onBlack('bapps', _t('Nor portocaliu'), 'SoundCloud', ['#ffffff', '#ff5500', '#ff7a1a', '#ffffff']),
  nnetflix: onBlack('bapps', _t('Seară de film'), 'Netflix', ['#e5e5e5', '#e50914', '#f40612', '#ffffff']),
  nxbox: onBlack('bapps', _t('Consolă verde'), 'Xbox', ['#ffffff', '#2ca243', '#9bf00b', '#ffffff']),
  nplaystation: onBlack('bapps', _t('Consolă albastră'), 'PlayStation', ['#ffffff', '#0070d1', '#4ea1ff', '#ffffff']),
  nwterm: onBlack('bapps', _t('Linie de comandă'), 'Windows Terminal', ['#cccccc', '#3b78ff', '#16c60c', '#f9f1a5']),
  nnotion: onBlack('bapps', _t('Caiet de notițe'), 'Notion', ['#d4d4d4', '#2383e2', '#529cca', '#dfab01']),
  napplemusic: onBlack('bapps', _t('Note roz'), 'Apple Music', ['#ffffff', '#fa2d48', '#fa586a', '#ffffff']),
  ndeezer: onBlack('bapps', _t('Ritm mov'), 'Deezer', ['#ffffff', '#a238ff', '#c77dff', '#ffffff']),
  nmono: onBlack('bstyle', _t('Doar alb'), _t('alb-negru, fără culori'), ['#ffffff', '#e0e0e0', '#d0d0d0', '#ffffff']),
  namber: onBlack('bstyle', _t('Monitor de chihlimbar'), _t('ecranele monocrome de altădată'), ['#ffb000', '#ffb000', '#ffb000', '#ffe08a']),
  nscope: onBlack('bstyle', _t('Osciloscop'), _t('aparat de laborator'), ['#b8ffcc', '#39ff14', '#4dff6a', '#ffffff']),
  ndj: onBlack('bstyle', _t('Cabină de DJ'), _t('programe de DJ'), ['#e6eaf2', '#ff8a00', '#1e9bff', '#ff3b30']),
  ndarkroom: onBlack('bstyle', _t('Lumină roșie'), _t('cameră obscură, pentru noapte'), ['#ff6b6b', '#ff3030', '#ff2020', '#ffb0b0']),
  ncyber: onBlack('bstyle', _t('Oraș de neon'), _t('cyberpunk'), ['#e0f7ff', '#ff00c8', '#00f0ff', '#f8f000']),
  ngold: onBlack('bstyle', _t('Sală de concert'), _t('auriu pe negru'), ['#f3e5c0', '#d4af37', '#e6c35c', '#ffffff']),
  nice: onBlack('bstyle', _t('Gheață'), _t('albastru rece'), ['#e0f4ff', '#7fd4ff', '#a8e6ff', '#ffffff']),
  ntracker: onBlack('bstyle', _t('Modul de muzică'), _t('trackerele din anii ’90'), ['#c8d0e8', '#ffd040', '#50e0a0', '#ff5050']),
};

/** Variabilele de accent pentru o culoare oarecare (la stiluri, accentul e al temei). */
function accentVars(acc, dark) {
  return {
    '--accent': acc,
    '--accent-hover': mix(acc, dark ? '#ffffff' : '#000000', dark ? 0.18 : 0.1),
    '--accent-ink': inkFor(acc) === 'dark' ? '#000000' : '#ffffff',
    '--accent-soft': rgba(acc, dark ? 0.18 : 0.13),
    '--accent-soft-2': rgba(acc, dark ? 0.28 : 0.22),
    '--accent-line': rgba(acc, dark ? 0.55 : 0.6),
    '--accent-text': dark ? mix(acc, '#ffffff', 0.35) : mix(acc, '#000000', 0.12),
    '--accent-glow': rgba(acc, 0.35),
    '--sage': acc,
  };
}

/** Variabilele CSS ale unui stil (vezi STYLE_THEMES). Funcție pură. */
export function styleVars(key) {
  return styleVarsOf(STYLE_THEMES[key] || STYLE_THEMES.s98);
}

/** Culorile unui stil dat prin descriere (un stil din listă sau o temă din Atelier, prin customDef). */
export function styleVarsOf(d) {
  const A = { dark: d.acc || d.v.acc, light: d.acc || d.v.acc, wave: d.wave };
  let vars;
  if (d.base === 'classic') vars = classicVars(d.v, A);
  else {
    const dark = d.base === 'dark';
    vars = Object.assign(baseVars(d.base, 'blue', d.glass ? 'waves' : 'plain', A), toneVars(d.tone, dark, !!d.glass), accentVars(d.acc, dark));
    vars['--wave'] = d.wave;
    vars['--wave-sel'] = mix(d.wave, dark ? '#ffffff' : '#000000', dark ? 0.75 : 0.35);
    vars['--wave-dim'] = rgba(d.wave, 0.35);
    vars['--grid'] = rgba(d.wave, dark ? 0.14 : 0.18);
    vars['--grid-soft'] = rgba(d.wave, dark ? 0.06 : 0.08);
  }
  vars['--style-head'] = d.head || 'var(--panel)';
  vars['--style-font'] = d.font || UI_FONT;
  vars['--mt-empty'] = 'transparent';
  // tema din Atelier își alege și linia de redare (1.46)
  if (d.playhead) {
    vars['--playhead'] = d.playhead;
    vars['--overview-box'] = d.playhead;
  }
  // 1.48: culorile alese una câte una în Atelier (câmpuri, linii, selecție, ceas…) trec peste cele calculate
  if (d.vars) Object.assign(vars, d.vars);
  return vars;
}

/** 1.48: mărimea interfeței (literele și butoanele), prin zoom-ul ferestrei; în browser nu face nimic. */
export function setUiSize(pct) {
  const f = Math.max(0.9, Math.min(1.2, (+pct || 100) / 100));
  try {
    if (typeof window !== 'undefined' && window.studio && typeof window.studio.setZoom === 'function') window.studio.setZoom(f);
  } catch {
    /* fără zoom: rămâne cum e */
  }
  return f;
}

/** 1.48: colțurile, marginile, butoanele și mărimea alese în Atelier (sau nimic, la celelalte teme). */
function applyTw(root, d) {
  if (d && d.tw) root.dataset.tw = '1';
  else delete root.dataset.tw;
  if (d && d.radius != null) {
    root.style.setProperty('--tw-r', d.radius >= 20 ? '999px' : `${d.radius}px`);
    root.style.setProperty('--tw-r2', `${Math.min(22, d.radius + 6)}px`);
    root.dataset.twR = '1';
  } else delete root.dataset.twR;
  if (d && d.border != null) {
    root.style.setProperty('--tw-bw', `${d.border}px`);
    root.dataset.twBw = '1';
  } else delete root.dataset.twBw;
  setUiSize(d && d.size);
}

/** Tonul modern pentru o alegere (cel implicit al modului, dacă alegerea lipsește sau e din celălalt mod). */
export function modernTone(mode, tone) {
  const t = MODERN_THEMES[tone];
  return t && t.mode === mode ? tone : mode === 'light' ? 'light' : 'dark';
}

/** Culorile unui ton modern peste cele de bază (doar pentru tonurile noi). */
function toneVars(T, dark, glassy) {
  const { base, panel } = T;
  const common = {
    '--base': base,
    '--text': T.text,
    '--text-muted': T.muted,
    '--text-dim': T.dim,
  };
  if (dark) {
    return {
      ...common,
      '--bg': glassy ? rgba(base, 0.4) : mix(base, panel, 0.3),
      '--glass': glassy ? rgba(mix(base, panel, 0.55), 0.62) : mix(panel, base, 0.25),
      '--glass-strong': glassy ? rgba(mix(base, panel, 0.45), 0.82) : mix(panel, base, 0.25),
      '--panel': glassy ? rgba(mix(base, panel, 0.7), 0.7) : panel,
      '--panel-2': glassy ? 'rgba(255, 255, 255, 0.05)' : mix(panel, '#ffffff', 0.035),
      '--panel-3': glassy ? 'rgba(255, 255, 255, 0.1)' : mix(panel, '#ffffff', 0.08),
      '--field': rgba(mix(base, '#000000', 0.5), 0.6),
      '--menu-bg': rgba(mix(panel, base, 0.2), 0.96),
      '--modal-bg': rgba(mix(panel, base, 0.2), 0.97),
      '--backdrop': rgba(mix(base, '#000000', 0.5), 0.55),
      '--lane-a': glassy ? rgba(mix(base, '#000000', 0.45), 0.6) : mix(base, '#000000', 0.35),
      '--lane-b': glassy ? rgba(mix(base, '#000000', 0.2), 0.6) : base,
      '--wave-bg': glassy ? rgba(mix(base, '#000000', 0.6), 0.7) : mix(base, '#000000', 0.6),
      '--meter-bg': glassy ? rgba(mix(base, '#000000', 0.6), 0.85) : mix(base, '#000000', 0.5),
      '--clock-bg': mix(base, '#000000', 0.7),
    };
  }
  return {
    ...common,
    '--bg': glassy ? rgba(mix(base, '#ffffff', 0.4), 0.55) : mix(base, '#ffffff', 0.3),
    '--glass': glassy ? rgba(panel, 0.66) : panel,
    '--glass-strong': glassy ? rgba(panel, 0.85) : panel,
    '--glass-border': rgba(T.text, 0.1),
    '--panel': glassy ? rgba(panel, 0.72) : mix(panel, base, 0.3),
    '--panel-2': glassy ? rgba(panel, 0.7) : panel,
    '--panel-3': glassy ? rgba(mix(base, panel, 0.4), 0.95) : mix(base, panel, 0.4),
    '--field': rgba(mix(panel, '#ffffff', 0.5), 0.9),
    '--menu-bg': rgba(panel, 0.97),
    '--modal-bg': rgba(mix(panel, '#ffffff', 0.3), 0.98),
    '--line': rgba(T.text, 0.1),
    '--line-strong': rgba(T.text, 0.2),
    '--lane-a': glassy ? rgba(mix(panel, '#ffffff', 0.5), 0.78) : mix(panel, '#ffffff', 0.5),
    '--lane-b': glassy ? rgba(panel, 0.78) : panel,
    '--wave-bg': glassy ? rgba(mix(panel, '#ffffff', 0.6), 0.86) : mix(panel, '#ffffff', 0.6),
    '--clip-bg': rgba(mix(panel, '#ffffff', 0.6), 0.82),
  };
}

/** Variabilele CSS pentru o combinație: mod ('dark' | 'light' | 'classic'), ton modern, accent, fundal. Funcție pură (testabilă). */
export function themeVars({ mode = 'dark', tone = null, accent = 'violet', bg = 'waves', classic = 'gray', style = 's98' } = {}) {
  if (mode === 'style') return styleVars(style);
  const A = ACCENTS[accent] || ACCENTS.green;
  if (mode === 'classic') return classicVars(CLASSIC_VARIANTS[classic] || CLASSIC_VARIANTS.gray, A);
  const T = MODERN_THEMES[modernTone(mode, tone)];
  const vars = baseVars(mode, accent, bg, A);
  return T.base ? Object.assign(vars, toneVars(T, mode !== 'light', bg !== 'plain')) : vars;
}

function baseVars(mode, accent, bg, A) {
  const dark = mode !== 'light';
  const acc = dark ? A.dark : A.light;
  const wave = dark ? A.wave : A.light;
  const glassy = bg !== 'plain';
  const playhead = dark ? '#ffd84a' : '#d97706';
  const env = accent === 'amber' || accent === 'orange' || accent === 'yellow' ? (dark ? '#5ad1ff' : '#0b7bc2') : dark ? '#ffb020' : '#c2410c';
  // ducking-ul automat: altă culoare decât automatizarea și decât accentul
  const duck = accent === 'rose' || accent === 'amber' || accent === 'orange' ? (dark ? '#8ee36b' : '#2f7d12') : dark ? '#ff8a65' : '#c2361b';
  if (dark) {
    return {
      '--base': '#0a0d0f',
      '--bg': glassy ? 'rgba(10, 13, 16, 0.4)' : '#0e1113',
      '--glass': glassy ? 'rgba(16, 20, 24, 0.62)' : '#14181b',
      '--glass-strong': glassy ? 'rgba(14, 18, 22, 0.82)' : '#14181b',
      '--glass-border': 'rgba(255, 255, 255, 0.08)',
      '--glass-blur': glassy ? '18px' : '0px',
      '--panel': glassy ? 'rgba(18, 22, 26, 0.7)' : '#161a1d',
      '--panel-2': glassy ? 'rgba(255, 255, 255, 0.05)' : '#1c2125',
      '--panel-3': glassy ? 'rgba(255, 255, 255, 0.1)' : '#252b30',
      '--field': 'rgba(4, 6, 8, 0.6)',
      '--menu-bg': 'rgba(20, 24, 29, 0.96)',
      '--modal-bg': 'rgba(20, 24, 29, 0.97)',
      '--backdrop': 'rgba(4, 6, 8, 0.55)',
      '--line': 'rgba(255, 255, 255, 0.08)',
      '--line-strong': 'rgba(255, 255, 255, 0.15)',
      '--text': '#e9eef1',
      '--text-muted': '#9ca8b0',
      '--text-dim': '#6d7880',
      '--accent': acc,
      '--accent-hover': mix(acc, '#ffffff', 0.18),
      '--accent-ink': mix(acc, '#000000', 0.82),
      '--accent-soft': rgba(acc, 0.14),
      '--accent-soft-2': rgba(acc, 0.24),
      '--accent-line': rgba(acc, 0.5),
      '--accent-text': mix(acc, '#ffffff', 0.45),
      '--accent-glow': rgba(acc, 0.35),
      '--sage': mix(acc, '#ffffff', 0.2),
      '--danger': '#f05d4f',
      '--ok': acc,
      '--warn': '#ffd60a',
      '--playhead': playhead,
      '--overview-box': playhead,
      '--env': env,
      '--duck': duck,
      '--clip-mark': '#ff3b3b',
      '--marker': '#ff7eb6',
      '--lane-a': glassy ? 'rgba(3, 6, 8, 0.6)' : '#070a0c',
      '--lane-b': glassy ? 'rgba(6, 9, 11, 0.6)' : '#0a0d0f',
      '--wave-bg': glassy ? 'rgba(2, 4, 5, 0.7)' : '#030506',
      '--wave': wave,
      '--wave-sel': mix(wave, '#ffffff', 0.82),
      '--wave-dim': rgba(wave, 0.35),
      '--grid': rgba(wave, 0.13),
      '--grid-soft': rgba(wave, 0.06),
      '--sel': rgba(mix(wave, '#ffffff', 0.4), 0.2),
      '--sel-mt': rgba(mix(wave, '#ffffff', 0.6), 0.1),
      '--sel-strong': rgba(mix(wave, '#ffffff', 0.4), 0.28),
      '--sel-edge': rgba(mix(wave, '#ffffff', 0.6), 0.55),
      '--clip-bg': rgba(mix(wave, '#000000', 0.8), 0.72),
      '--clip-bg-sel': rgba(mix(wave, '#000000', 0.68), 0.88),
      '--fade-shade': 'rgba(0, 0, 0, 0.5)',
      '--fade-line': 'rgba(255, 255, 255, 0.75)',
      '--beyond': 'rgba(0, 0, 0, 0.35)',
      '--ov-dim': 'rgba(0, 0, 0, 0.45)',
      '--meter-bg': glassy ? 'rgba(3, 5, 6, 0.85)' : '#050706',
      '--seg-on': mix(wave, '#ffffff', 0.15),
      '--seg-off': rgba(wave, 0.09),
      '--clock-bg': '#020403',
      '--clock-border': rgba(wave, 0.25),
      '--time-text': mix(wave, '#ffffff', 0.2),
      '--shadow': '0 10px 30px rgba(0, 0, 0, 0.55)',
      '--card-shadow': glassy ? '0 8px 28px rgba(0, 0, 0, 0.35)' : 'none',
    };
  }
  return {
    '--base': '#e9eef2',
    '--bg': glassy ? 'rgba(246, 248, 250, 0.55)' : '#eef2f5',
    '--glass': glassy ? 'rgba(255, 255, 255, 0.66)' : '#ffffff',
    '--glass-strong': glassy ? 'rgba(255, 255, 255, 0.85)' : '#ffffff',
    '--glass-border': 'rgba(20, 30, 40, 0.1)',
    '--glass-blur': glassy ? '18px' : '0px',
    '--panel': glassy ? 'rgba(255, 255, 255, 0.72)' : '#f7f9fb',
    '--panel-2': glassy ? 'rgba(255, 255, 255, 0.7)' : '#ffffff',
    '--panel-3': glassy ? 'rgba(235, 240, 245, 0.95)' : '#eaeff3',
    '--field': 'rgba(255, 255, 255, 0.9)',
    '--menu-bg': 'rgba(255, 255, 255, 0.97)',
    '--modal-bg': 'rgba(250, 252, 253, 0.98)',
    '--backdrop': 'rgba(30, 40, 50, 0.32)',
    '--line': 'rgba(20, 30, 40, 0.1)',
    '--line-strong': 'rgba(20, 30, 40, 0.2)',
    '--text': '#16212b',
    '--text-muted': '#56636e',
    '--text-dim': '#86919a',
    '--accent': acc,
    '--accent-hover': mix(acc, '#000000', 0.12),
    '--accent-ink': '#ffffff',
    '--accent-soft': rgba(acc, 0.12),
    '--accent-soft-2': rgba(acc, 0.2),
    '--accent-line': rgba(acc, 0.45),
    '--accent-text': mix(acc, '#000000', 0.15),
    '--accent-glow': rgba(acc, 0.25),
    '--sage': acc,
    '--danger': '#d93a2b',
    '--ok': acc,
    '--warn': '#b98900',
    '--playhead': playhead,
    '--overview-box': playhead,
    '--env': env,
    '--duck': duck,
    '--clip-mark': '#d4161b',
    '--marker': '#d6337a',
    '--lane-a': glassy ? 'rgba(255, 255, 255, 0.78)' : '#fbfcfd',
    '--lane-b': glassy ? 'rgba(246, 249, 251, 0.78)' : '#f5f8fa',
    '--wave-bg': glassy ? 'rgba(255, 255, 255, 0.86)' : '#ffffff',
    '--wave': wave,
    '--wave-sel': mix(wave, '#000000', 0.45),
    '--wave-dim': rgba(wave, 0.3),
    '--grid': rgba(wave, 0.14),
    '--grid-soft': rgba(wave, 0.07),
    '--sel': rgba(wave, 0.16),
    '--sel-mt': rgba(wave, 0.08),
    '--sel-strong': rgba(wave, 0.24),
    '--sel-edge': rgba(wave, 0.55),
    '--clip-bg': 'rgba(255, 255, 255, 0.82)',
    '--clip-bg-sel': rgba(mix(wave, '#ffffff', 0.82), 0.95),
    '--fade-shade': 'rgba(20, 30, 40, 0.14)',
    '--fade-line': 'rgba(20, 30, 40, 0.6)',
    '--beyond': 'rgba(20, 30, 40, 0.07)',
    '--ov-dim': 'rgba(255, 255, 255, 0.55)',
    '--meter-bg': '#0b0f12',
    '--seg-on': mix(A.wave, '#ffffff', 0.1),
    '--seg-off': rgba(A.wave, 0.1),
    '--clock-bg': '#0b0f12',
    '--clock-border': 'rgba(20, 30, 40, 0.35)',
    '--time-text': wave,
    '--shadow': '0 14px 34px rgba(20, 30, 40, 0.22)',
    '--card-shadow': glassy ? '0 8px 26px rgba(20, 30, 40, 0.12)' : 'none',
  };
}

// ---------------------------------------------------------------- previzualizarea din Setări (1.17)
/** O mică imagine a temei (SVG): bara de sus, bara din stânga, o pistă cu undă și un buton în culoarea temei. */
export function themeThumb(kind, key, accent = 'violet', ct = null, opts = {}) {
  const S = kind === 'style' ? STYLE_THEMES[key] : kind === 'custom' ? customDef(ct) : null;
  const classic = kind === 'classic' || (S && S.base === 'classic');
  const T = MODERN_THEMES[key];
  const v = S ? styleVarsOf(S) : classic ? themeVars({ mode: 'classic', classic: key, accent }) : themeVars({ mode: T ? T.mode : 'dark', tone: key, accent, bg: 'plain' });
  const solid = (c) => (/^#/.test(c) ? c : null);
  let base = v['--base'];
  const panel = solid(v['--panel']) || base;
  const p3 = solid(v['--panel-3']) || panel;
  const text = v['--text'];
  let wbg = solidOver(v['--wave-bg'], '#000000') || '#000000';
  // 1.49: varianta curată — fundalul și zona undei negre (sau albe, unde zona undei e deschisă)
  if (opts.clean) {
    wbg = luminance(wbg) > 0.4 ? '#ffffff' : '#000000';
    base = wbg;
  }
  let d = '';
  for (let x = 0; x <= 76; x += 2) {
    const env = Math.sin((Math.PI * x) / 76);
    const y = 38 + 11 * env * Math.sin(x * 0.55) * (0.6 + 0.4 * Math.sin(x * 0.13));
    d += `${x ? 'L' : 'M'}${(38 + x).toFixed(0)} ${y.toFixed(1)}`;
  }
  const top = classic
    ? `<defs><linearGradient id="g${key}" x1="0" x2="1"><stop offset="0" stop-color="${v['--title-a']}"/><stop offset="1" stop-color="${v['--title-b']}"/></linearGradient></defs><rect x="0" y="0" width="120" height="11" fill="url(#g${key})"/><rect x="5" y="4" width="26" height="3" fill="${v['--title-text']}" opacity=".9"/>`
    : `<rect x="0" y="0" width="120" height="11" fill="${(S && S.th) || panel}"/><rect x="5" y="4" width="22" height="3" rx="1.5" fill="${S && S.th && inkFor(S.th) === 'light' ? '#ffffff' : text}" opacity=".75"/><rect x="96" y="3" width="18" height="5" rx="2.5" fill="${v['--accent']}"/>`;
  const bevel = classic ? `<path d="M36 57V18h79" fill="none" stroke="${v['--bevel-shade']}"/><path d="M36 57h79V18" fill="none" stroke="${v['--bevel-hi']}"/>` : '';
  const btn = classic
    ? `<rect x="5" y="48" width="26" height="9" fill="${base}" stroke="${v['--bevel-dark']}"/><path d="M5 57V48h26" fill="none" stroke="${v['--bevel-hi']}"/>`
    : `<rect x="5" y="48" width="26" height="9" rx="4.5" fill="${v['--accent']}"/>`;
  return `<svg viewBox="0 0 120 62" width="120" height="62" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><rect width="120" height="62" fill="${base}"/>${top}<rect x="5" y="17" width="26" height="27" ${classic ? '' : 'rx="3"'} fill="${p3}"/><rect x="8" y="21" width="18" height="2.5" fill="${text}" opacity=".55"/><rect x="8" y="27" width="14" height="2.5" fill="${text}" opacity=".4"/><rect x="36" y="18" width="79" height="39" ${classic ? '' : 'rx="3"'} fill="${wbg}"/>${bevel}<path d="${d}" fill="none" stroke="${v['--wave']}" stroke-width="1.3"/>${S && S.black && S.playhead ? `<rect x="88" y="18" width="1.6" height="39" fill="${S.playhead}"/>` : ''}${btn}</svg>`;
}

// ---------------------------------------------------------------- fundaluri
/** Aurora: câteva pete de lumină în culoarea temei și în nuanțele vecine. */
function auroraCss(mode, accent, grad = null) {
  const A = ACCENTS[accent] || ACCENTS.green;
  const c1 = A.dark;
  const c2 = hueShift(c1, -45);
  const c3 = hueShift(c1, 55);
  if (mode === 'light') {
    return [
      `radial-gradient(ellipse 55% 60% at 8% 12%, ${rgba(c1, 0.32)}, transparent 70%)`,
      `radial-gradient(ellipse 50% 55% at 92% 8%, ${rgba(c2, 0.28)}, transparent 70%)`,
      `radial-gradient(ellipse 60% 55% at 75% 95%, ${rgba(c3, 0.24)}, transparent 70%)`,
      `radial-gradient(ellipse 45% 45% at 20% 90%, ${rgba(c2, 0.16)}, transparent 70%)`,
      grad ? `linear-gradient(160deg, ${grad[0]}, ${grad[1]} 55%, ${grad[2]})` : 'linear-gradient(160deg, #f4f7f9, #e7edf1 55%, #eef1f5)',
    ].join(', ');
  }
  return [
    `radial-gradient(ellipse 55% 60% at 8% 12%, ${rgba(c1, 0.4)}, transparent 70%)`,
    `radial-gradient(ellipse 50% 55% at 92% 6%, ${rgba(c2, 0.34)}, transparent 70%)`,
    `radial-gradient(ellipse 60% 55% at 78% 96%, ${rgba(c3, 0.3)}, transparent 70%)`,
    `radial-gradient(ellipse 45% 45% at 18% 92%, ${rgba(c2, 0.2)}, transparent 70%)`,
    grad ? `linear-gradient(160deg, ${grad[0]}, ${grad[1]} 55%, ${grad[2]})` : 'linear-gradient(160deg, #05080a, #0b1116 55%, #06090b)',
  ].join(', ');
}

/** Unde: un desen SVG cu linii sinusoidale fine, în culoarea temei. */
function wavesCss(mode, accent, grad = null) {
  const A = ACCENTS[accent] || ACCENTS.green;
  const col = mode === 'light' ? A.light : A.dark;
  const W = 1600;
  const H = 900;
  let paths = '';
  for (let k = 0; k < 14; k++) {
    const y0 = 120 + k * 50;
    const amp = 30 + 50 * Math.sin(k * 0.7 + 0.4) ** 2;
    const f = 1.6 + (k % 4) * 0.35;
    const ph = k * 0.9;
    let d = '';
    for (let x = 0; x <= W; x += 16) {
      const env = Math.sin((Math.PI * x) / W);
      const y = y0 + amp * env * Math.sin((2 * Math.PI * f * x) / W + ph);
      d += `${x === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)}`;
    }
    const op = (0.12 + 0.2 * Math.sin(k * 0.45) ** 2).toFixed(3);
    paths += `<path d='${d}' fill='none' stroke='${col}' stroke-opacity='${op}' stroke-width='${k % 3 === 0 ? 2.6 : 1.5}'/>`;
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}' preserveAspectRatio='none'>${paths}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  const g = grad || (mode === 'light' ? ['#f5f8fa', '#e6ecf0', '#e6ecf0'] : ['#070a0d', '#0c1218', '#06080a']);
  const base = mode === 'light' ? `linear-gradient(170deg, ${g[0]}, ${g[1]})` : `radial-gradient(ellipse 70% 60% at 50% 45%, ${rgba(col, 0.1)}, transparent 70%), linear-gradient(170deg, ${g[0]}, ${g[1]} 60%, ${g[2]})`;
  return `${url} center / 100% 100% no-repeat, ${base}`;
}

const lightsCache = new Map();
/** Lumini de studio: ca o fotografie neclară (bokeh), desenată de program în culorile temei. */
function lightsImage(mode, accent, grad = null) {
  const key = `${mode}|${accent}|${grad ? grad.join() : ''}`;
  if (lightsCache.has(key)) return lightsCache.get(key);
  const A = ACCENTS[accent] || ACCENTS.green;
  const W = 1280;
  const H = 800;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const bgGrad = g.createLinearGradient(0, 0, W, H);
  if (grad) {
    bgGrad.addColorStop(0, grad[0]);
    bgGrad.addColorStop(1, grad[1]);
  } else if (mode === 'light') {
    bgGrad.addColorStop(0, '#f3f1ee');
    bgGrad.addColorStop(1, '#e3e8ec');
  } else {
    bgGrad.addColorStop(0, '#0b0d12');
    bgGrad.addColorStop(1, '#141019');
  }
  g.fillStyle = bgGrad;
  g.fillRect(0, 0, W, H);
  // lumini: calde (ca becurile dintr-un studio) și în culoarea temei
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const warm = ['#ffb35c', '#ffd28a', '#ff8f6b'];
  const cool = [A.dark, hueShift(A.dark, -35), hueShift(A.dark, 30)];
  for (let i = 0; i < 70; i++) {
    const x = rnd() * W;
    const y = H * (0.15 + 0.75 * rnd());
    const r = 18 + rnd() * 70;
    const col = rnd() < 0.55 ? warm[Math.floor(rnd() * 3)] : cool[Math.floor(rnd() * 3)];
    const a = mode === 'light' ? 0.18 + 0.25 * rnd() : 0.12 + 0.35 * rnd();
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rgba(col, a));
    rg.addColorStop(0.7, rgba(col, a * 0.6));
    rg.addColorStop(1, rgba(col, 0));
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const url = c.toDataURL('image/jpeg', 0.85);
  lightsCache.set(key, url);
  return url;
}

// ---------------------------------------------------------------- fundalul simplu, în culoarea aleasă (1.15)
/** Culorile gata făcute pentru fundalul simplu: negru și griuri (ca în Cool Edit Pro), apoi culori închise și câteva deschise. */
export const PLAIN_COLORS = [
  '#000000', '#141414', '#1f1f1f', '#2b2b2b', '#3a3a3a', '#4a4a4a', '#5f5f5f', '#787878', '#909090', '#a8a8a8', '#c0c0c0', '#d4d0c8', '#e4e4e4', '#f4f4f4',
  '#0a246a', '#14365e', '#24384a', '#3a5a7c', '#4682b4', '#7ea6c8', '#0f3d3e', '#1d5c5a', '#0f2a17', '#1e5631', '#3f6b2a', '#3d3d1f',
  '#6b5b2a', '#c8b98a', '#3b2a1a', '#5a3a22', '#4a1515', '#7a2626', '#2d1b4e', '#4b3474', '#4a2545', '#c9a0a8',
];
const HEX = /^#[0-9a-f]{6}$/i;
/** Luminanța relativă (0 = negru, 1 = alb), ca la WCAG. */
export function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** Ce culoare de text se citește pe fundalul ales: 'dark' (text închis) sau 'light' (text deschis). */
export const inkFor = (hex) => (luminance(hex) > 0.18 ? 'dark' : 'light');

/**
 * Culoarea aleasă se pune și sub unde (Editor, pistele din Multitrack, banda de sus), ca în Cool Edit Pro.
 * Pe un fundal deschis unda, grila și selecția se închid la culoare, ca să se vadă.
 */
export function plainVars(hex, accent = 'violet') {
  const A = ACCENTS[accent] || ACCENTS.violet;
  const light = inkFor(hex) === 'dark';
  const out = {
    '--wave-bg': hex,
    '--lane-a': hex,
    '--lane-b': mix(hex, light ? '#000000' : '#ffffff', 0.04),
    '--mt-empty': hex, // spațiul de sub piste
    '--clip-bg': mix(hex, light ? '#000000' : '#ffffff', 0.07), // corpul clipurilor, puțin mai închis / deschis decât fundalul
    '--clip-bg-sel': mix(hex, light ? '#000000' : '#ffffff', 0.14),
  };
  if (light) {
    const wave = mix(A.light, '#000000', 0.18);
    Object.assign(out, { '--wave': wave, '--grid': 'rgba(0, 0, 0, 0.16)', '--sel': rgba(wave, 0.2), '--beyond': 'rgba(0, 0, 0, 0.12)' });
  }
  return out;
}

// ---------------------------------------------------------------- aplicare
let bgEl = null;

function ensureBg() {
  if (bgEl) return;
  bgEl = document.createElement('div');
  bgEl.className = 'app-bg';
  bgEl.setAttribute('aria-hidden', 'true');
  bgEl.innerHTML = '<div class="app-bg-img"></div><div class="app-bg-tint"></div>';
  document.body.prepend(bgEl);
}

/** Un stil (1.45): culorile lui, `data-style` pentru formele din CSS și fundalul lui. */
function applyStyle(key, s) {
  return applyStyleDef(STYLE_THEMES[key], key, s);
}

/**
 * Ceasul arătat de aspectul `s` (1.51). O temă cu ceasul ei („Studio clasic”) pornește cu el, dar poți alege altul
 * pentru ea; alegerea se ține minte doar pentru tema aceea (themeClock), celelalte teme au ceasul tău obișnuit.
 */
export function shownClock(s) {
  const d = s && s.mode === 'style' ? STYLE_THEMES[s.style] : null;
  if (d && d.clock) return clockType(((s.themeClock || {})[s.style]) || d.clock);
  return clockType(s && s.clock);
}

/** Alegi ceasul `k` în aspectul `s` (Setări sau Bun venit): la tema cu ceasul ei, doar pentru ea. */
export function pickClock(s, k) {
  const d = s && s.mode === 'style' ? STYLE_THEMES[s.style] : null;
  if (d && d.clock) s.themeClock = { ...(s.themeClock || {}), [s.style]: k };
  else s.clock = k;
}

/** Aplică un stil dat prin descriere; `key` ajunge în data-style ('custom' pentru tema din Atelier). */
function applyStyleDef(d, key, s) {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(styleVarsOf(d))) root.style.setProperty(k, v);
  root.dataset.mode = d.base;
  root.dataset.style = key;
  // 1.46: forma butoanelor și a ferestrelor (round, pill, soft, square); fără formă, atributul lipsește de tot
  if (d.shape) root.dataset.shape = d.shape;
  else delete root.dataset.shape;
  // 1.48: temele „pe negru” sunt fără strălucire (linia de redare, ceasul, butoanele apăsate)
  if (d.glow === false) root.dataset.glow = 'off';
  else delete root.dataset.glow;
  applyTw(root, d);
  if (d.waveStyle) root.dataset.wave = d.waveStyle; // 1.48: tema ta își are felul ei de undă
  // 1.51: așezarea temei (doar „Studio clasic”, în stilul Cool Edit Pro) și ceasul ei, dacă n-ai ales tu altul
  if (d.layout) root.dataset.layout = d.layout;
  else delete root.dataset.layout;
  // (ceasul ales de tine pentru tema asta, din Setări, rămâne al ei: themeClock[cheie])
  if (d.clock) root.dataset.clock = clockType(((s.themeClock || {})[key]) || d.clock);
  root.dataset.classic = d.base === 'classic' ? key : '';
  root.dataset.tone = '';
  root.dataset.clips = s.clipColors === 'accent' ? 'accent' : 'track';
  root.dataset.bg = 'style';
  root.dataset.accent = '';
  root.dataset.ink = '';
  ensureBg();
  const img = bgEl.firstChild;
  img.style.filter = '';
  img.style.inset = '0';
  img.style.background = d.bg || 'var(--base)';
  bgEl.lastChild.style.background = 'transparent';
  fireTheme({ mode: d.base, style: key });
}

/** Aplică aspectul din setări (sau `override`, pentru previzualizare în Setări). */
// 1.49: anunțul „themechange” se dă o singură dată, după ce tema e pusă de tot (și curățată, la categoria „Curate”)
let heldTheme = null;
let holding = false;
function fireTheme(detail) {
  if (holding) heldTheme = detail;
  else window.dispatchEvent(new CustomEvent('themechange', { detail }));
}

/** 1.49: cât de mult se văd undele în spate la temele curate (0 = deloc, implicit). */
export const cleanWavesOf = (s) => Math.max(0, Math.min(100, Math.round(+(s && s.cleanWaves) || 0)));

/**
 * 1.49 — categoria „Curate” (varianta B, aleasă de proprietar): orice temă, cu zona mare de lucru (Editor, Multitrack)
 * și fundalul programului negre curate — sau albe, unde tema are zona undei deschisă —, fără lumini (aurora, lumini,
 * poză) și fără unde în spate; panourile rămân în culoarea temei, dar pline (fără transparență). Cursorul „Unde în
 * fundal” (0–100 %, implicit 0) lasă undele să se vadă din nou, cât vrei, și prin zona mare goală.
 */
function applyClean(root, s) {
  if (!s.clean) {
    delete root.dataset.clean;
    for (const k of ['--clean', '--clean-zone']) root.style.removeProperty(k);
    return;
  }
  const cs = getComputedStyle(root);
  const wbg = solidOver(cs.getPropertyValue('--wave-bg').trim(), '#000000') || '#000000';
  const light = luminance(wbg) > 0.4;
  const Z = light ? '#ffffff' : '#000000';
  const k = cleanWavesOf(s) / 100;
  root.dataset.clean = light ? 'light' : 'dark';
  root.style.setProperty('--clean', Z);
  // zona mare goală: plină; cu unde în fundal, se lasă puțin văzută prin ea
  root.style.setProperty('--clean-zone', rgba(Z, 1 - 0.55 * k));
  root.style.setProperty('--wave-bg', Z);
  root.style.setProperty('--mt-empty', Z);
  // panourile pline: culoarea lor, pusă peste negru/alb (fără transparență)
  for (const n of ['--glass', '--panel', '--panel-2', '--panel-3', '--field']) {
    const v = cs.getPropertyValue(n).trim();
    const solid = solidOver(v, Z);
    if (solid) root.style.setProperty(n, solid);
  }
  const gb = solidOver(cs.getPropertyValue('--glass-border').trim(), Z);
  if (gb) root.style.setProperty('--glass-border', gb);
  // fundalul programului: negru/alb, cu undele temei peste, cât arată cursorul
  ensureBg();
  const img = bgEl.firstChild;
  const tint = bgEl.lastChild;
  img.style.filter = '';
  img.style.inset = '0';
  const acc = ACCENTS[s.accent] ? s.accent : 'violet';
  img.style.background = k > 0 ? wavesCss(light ? 'light' : 'dark', acc, light ? ['#ffffff', '#ffffff', '#ffffff'] : ['#000000', '#000000', '#000000']) : Z;
  img.style.opacity = k > 0 ? String(Math.min(1, 0.25 + k)) : '1';
  tint.style.background = 'transparent';
  root.dataset.ink = '';
}

export function applyTheme(override = null) {
  const s = { ...(getSettings().appearance || {}), ...(override || {}) };
  holding = true;
  heldTheme = null;
  // ce a pus o temă curată înainte se scoate, ca tema de acum să-și pună culorile ei
  for (const n of ['--wave-bg', '--mt-empty', '--glass', '--panel', '--panel-2', '--panel-3', '--field', '--glass-border']) document.documentElement.style.removeProperty(n);
  try {
    applyThemeInner(s);
  } finally {
    holding = false;
  }
  const root = document.documentElement;
  if (bgEl) bgEl.firstChild.style.opacity = '1';
  applyClean(root, s);
  window.dispatchEvent(new CustomEvent('themechange', { detail: { ...(heldTheme || {}), clean: !!s.clean } }));
}

function applyThemeInner(s) {
  applyBtnLook(s); // 1.53: pachetul de butoane, mărimea, culorile, textul
  // 1.54: meniul de sus: gol = doar în temele cu așezarea „ce” (Studio clasic); 'on' = mereu; 'off' = ascuns
  if (s.menuBar === 'on' || s.menuBar === 'off') document.documentElement.dataset.menubar = s.menuBar;
  else delete document.documentElement.dataset.menubar;
  // 1.48: ceasul (tipul și culoarea: implicit a lui), pentru orice temă; ceasul îl citește de pe <html>
  document.documentElement.dataset.clock = clockType(s.clock);
  document.documentElement.dataset.clockOwn = s.clockOwn === false ? 'theme' : 'own';
  // 1.52: „Fontul cifrelor” (gol = al fiecărui ceas)
  if (clockFontKey(s.clockFont)) document.documentElement.dataset.clockFont = s.clockFont;
  else delete document.documentElement.dataset.clockFont;
  // 1.48: felul undei pentru toate temele (o temă din Atelier poate avea felul ei, pus mai jos, în applyStyleDef)
  document.documentElement.dataset.wave = WAVE_STYLES.includes(s.waveStyle) ? s.waveStyle : 'filled';
  delete document.documentElement.dataset.layout; // pusă din nou doar de tema care o are
  if (s.mode === 'style') return applyStyle(STYLE_THEMES[s.style] ? s.style : 's98', s);
  if (s.mode === 'custom') {
    // 1.46: o temă din Atelier (din „Temele mele”, sau cea la care lucrezi, pentru previzualizare)
    const ct = s.customTheme || (getSettings().customThemes || []).find((t) => t.id === s.custom);
    if (ct) return applyStyleDef(customDef(ct), 'custom', s);
    // tema ta nu mai există (ștearsă): rămâne tema închisă implicită
  }
  const mode = s.mode === 'light' || s.mode === 'classic' ? s.mode : 'dark';
  const tone = mode === 'classic' ? '' : modernTone(mode, s.tone);
  const T = MODERN_THEMES[tone] || {};
  const accent = ACCENTS[s.accent] ? s.accent : 'violet';
  let bg = BACKGROUNDS[s.bg] ? s.bg : 'waves';
  if (bg === 'photo' && !s.photo) bg = 'waves';
  if (mode === 'classic') bg = 'plain'; // tema clasică nu are fundal (panourile sunt opace)
  const classic = CLASSIC_VARIANTS[s.classic] ? s.classic : 'gray';
  const strength = Math.max(0, Math.min(100, s.strength == null ? 85 : s.strength)) / 100;
  const root = document.documentElement;
  const plainColor = bg === 'plain' && HEX.test(s.plainColor || '') ? s.plainColor.toLowerCase() : null;
  const vars = themeVars({ mode, tone, accent, bg, classic });
  if (plainColor) Object.assign(vars, plainVars(plainColor, accent));
  else vars['--mt-empty'] = 'transparent';
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.mode = mode;
  root.dataset.style = '';
  delete root.dataset.shape;
  delete root.dataset.glow;
  applyTw(root, null);
  root.dataset.classic = mode === 'classic' ? classic : '';
  root.dataset.tone = tone;
  root.dataset.clips = s.clipColors === 'accent' ? 'accent' : 'track'; // undele din Multitrack: în culoarea pistei (implicit din 1.8) sau a temei
  root.dataset.bg = bg;
  root.dataset.accent = accent;
  ensureBg();
  const img = bgEl.firstChild;
  const tint = bgEl.lastChild;
  img.style.filter = '';
  img.style.inset = '0';
  if (bg === 'aurora') img.style.background = auroraCss(mode, accent, T.grad);
  else if (bg === 'waves') img.style.background = wavesCss(mode, accent, T.grad);
  else if (bg === 'lights' || bg === 'photo') {
    const url = bg === 'photo' ? s.photo : lightsImage(mode, accent, T.grad);
    img.style.background = `url("${url}") center / cover no-repeat`;
    // o poză se estompează, ca textul de deasupra să rămână ușor de citit
    img.style.filter = `blur(${bg === 'photo' ? 14 : 10}px) saturate(1.1)`;
    img.style.inset = '-40px';
  } else img.style.background = plainColor || 'var(--base)';
  // pe fundalul ales, textele care stau direct pe el (antetul, bara de jos) devin închise sau deschise, ca să se citească
  root.dataset.ink = plainColor ? inkFor(plainColor) : '';
  // cât de vizibil e fundalul: un strat de culoarea temei deasupra lui
  const veil = T.base ? hex2rgb(T.base).join(', ') : mode === 'light' ? '238, 242, 245' : '6, 8, 10';
  if (mode === 'classic') {
    tint.style.background = 'transparent';
    fireTheme({ mode, tone, classic, accent, bg });
    return;
  }
  const minVeil = bg === 'photo' ? 0.35 : 0.0;
  if (plainColor) tint.style.background = 'transparent';
  else tint.style.background = `rgba(${veil}, ${(minVeil + (1 - minVeil) * (1 - strength) * 0.9).toFixed(3)})`;
  fireTheme({ mode, tone, classic, accent, bg });
}

/** Micșorează o poză aleasă (max. 1920 px, JPEG) ca să încapă în setări. */
export function shrinkPhoto(file, max = 1920) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * k);
      c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(_t('Imaginea nu poate fi citită.')));
    };
    im.src = url;
  });
}

// ---------------------------------------------------------------- Atelierul de teme (1.46)
// Tema ta: pornești de la o temă, îi schimbi culorile, colțurile și literele, iei părți din alte teme.
// Se ține în setări (`customThemes`) ca { id, name, parts: { bg, panel, text, accent, wave, playhead, head, shape, font } }.

/** Literele din Atelier. */
export const THEME_FONTS = {
  ui: { name: _t('Ale programului'), css: UI_FONT },
  inter: { name: 'Inter', css: "'Inter', 'Noto Sans', system-ui, sans-serif" },
  tahoma: { name: 'Tahoma', css: "Tahoma, Verdana, 'DejaVu Sans', sans-serif" },
  classic: { name: 'MS Sans Serif', css: "'MS Sans Serif', Tahoma, Verdana, 'DejaVu Sans', sans-serif" },
  mono: { name: _t('Monospațiate'), css: "'DejaVu Sans Mono', 'Noto Sans Mono', monospace" },
  serif: { name: _t('Cu serife'), css: "Georgia, 'DejaVu Serif', 'Noto Serif', serif" },
};
/** Colțurile: drepte, mici, rotunjite, pastilă. */
export const THEME_SHAPES = ['square', 'soft', 'round', 'pill'];
/** Culorile pe care le alegi, în ordinea din Atelier. */
export const THEME_COLORS = ['bg', 'panel', 'text', 'accent', 'wave', 'playhead', 'head'];
/**
 * 1.48 (Atelierul pe file, varianta A): toate culorile, pe file. Primele 7 (THEME_COLORS) sunt cele de la 1.46;
 * celelalte sunt nou-venite și pot lipsi dintr-o temă mai veche (atunci se iau din tema de bază, ca până acum).
 */
export const TW_COLORS = {
  base: ['bg', 'panel', 'field', 'line', 'text', 'muted'],
  btn: ['btn', 'btnText', 'btnLine', 'btnHover', 'btnOn', 'accent', 'accentText', 'rec'],
  wave: ['waveBg', 'wave', 'waveSel', 'sel', 'grid', 'playhead', 'marker'],
  clock: ['clock', 'clockBg', 'meterLo', 'meterMid', 'meterHi', 'head', 'headText'],
};
export const TW_KEYS = Object.values(TW_COLORS).flat();
/** Culorile noi (1.48), fără cele 7 vechi. */
export const TW_NEW = TW_KEYS.filter((k) => !THEME_COLORS.includes(k));
/** Colțurile în pixeli pentru formele de la 1.46 (20 = pastilă: butoane complet rotunde). */
export const SHAPE_RADIUS = { square: 2, soft: 4, round: 8, pill: 20 };
/** Limitele: colțuri 0–20 px, margini 0–3 px, mărimea 90–120 %. */
export const TW_LIMITS = { radius: [0, 20], border: [0, 3], size: [90, 120] };
const clampInt = (v, [lo, hi]) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Math.round(+v))) : null);

/** O culoare (și rgba) pusă peste alta, ca #rrggbb: așa se vede pe ecran. */
export function solidOver(c, under = '#000000') {
  const t = String(c || '').trim();
  const m = t.match(/rgba\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)[ ,/]+([\d.]+)\s*\)/i);
  if (!m) return toHex(t);
  const a = Math.max(0, Math.min(1, +m[4]));
  const u = hex2rgb(toHex(under) || '#000000');
  return rgb2hex(...[m[1], m[2], m[3]].map((x, i) => Math.round(+x * a + u[i] * (1 - a))));
}

/** 1.48: culorile simple din Atelier — un clic și ai o temă întreagă dintr-o singură culoare. */
export const SIMPLE_COLORS = [
  ['black', _t('Negru'), '#000000'],
  ['graphite', _t('Grafit'), '#2b2f33'],
  ['navy', _t('Bleumarin'), '#14233f'],
  ['blue', _t('Albastru'), '#1e5fd6'],
  ['teal', _t('Turcoaz'), '#0f8f8a'],
  ['green', _t('Verde'), '#1f7a3a'],
  ['olive', _t('Măsliniu'), '#5d6a2a'],
  ['brown', _t('Maro'), '#5b3a22'],
  ['wine', _t('Vișiniu'), '#6b1630'],
  ['red', _t('Roșu'), '#c62828'],
  ['orange', _t('Portocaliu'), '#e8730c'],
  ['yellow', _t('Galben'), '#e9c21a'],
  ['pink', _t('Roz'), '#d6408f'],
  ['purple', _t('Mov'), '#6a3fd1'],
  ['silver', _t('Gri deschis'), '#d9dde1'],
  ['white', _t('Alb'), '#ffffff'],
];

/** O temă întreagă (toate părțile Atelierului) dintr-o singură culoare: închisă sau deschisă, după culoare. */
export function simpleTheme(c) {
  const col = toHex(c) || '#000000';
  const common = { shape: 'round', radius: 8, border: 1, size: 100, font: UI_FONT, rec: '#ff4a3d', meterLo: '#30e05a', meterMid: '#ffd60a', meterHi: '#ff3b30', marker: '#ff66cc' };
  if (col === '#000000') {
    return { ...common, bg: '#000000', panel: '#111111', field: '#0a0a0a', line: '#2a2a2a', text: '#f2f2f2', muted: '#a8a8a8', btn: '#161616', btnText: '#f2f2f2', btnLine: '#2e2e2e', btnHover: '#222222', btnOn: '#e6e6e6', accent: '#e6e6e6', accentText: '#000000', waveBg: '#000000', wave: '#d8d8d8', waveSel: '#ffffff', sel: '#2a2a2a', grid: '#161616', playhead: '#ffd84a', clock: '#ffffff', clockBg: '#000000', head: '#000000', headText: '#f2f2f2', glow: false };
  }
  if (luminance(col) > 0.3) {
    const acc = col === '#ffffff' || luminance(col) > 0.6 ? '#2563eb' : mix(col, '#000000', 0.55);
    return { ...common, bg: mix(col, '#ffffff', 0.35), panel: mix(col, '#ffffff', 0.7), field: '#ffffff', line: mix(col, '#000000', 0.2), text: '#15181b', muted: '#4c535a', btn: mix(col, '#ffffff', 0.55), btnText: '#15181b', btnLine: mix(col, '#000000', 0.22), btnHover: mix(col, '#ffffff', 0.4), btnOn: acc, accent: acc, accentText: inkFor(acc) === 'dark' ? '#000000' : '#ffffff', waveBg: '#ffffff', wave: acc, waveSel: '#000000', sel: mix(acc, '#ffffff', 0.78), grid: mix(col, '#ffffff', 0.45), playhead: '#d97706', clock: mix(acc, '#000000', 0.15), clockBg: mix(col, '#ffffff', 0.85), head: mix(col, '#ffffff', 0.5), headText: '#15181b' };
  }
  const acc = mix(col, '#ffffff', 0.45);
  return { ...common, bg: mix(col, '#000000', 0.78), panel: mix(col, '#000000', 0.62), field: mix(col, '#000000', 0.72), line: mix(col, '#000000', 0.3), text: '#eef1f3', muted: mix('#eef1f3', mix(col, '#000000', 0.62), 0.32), btn: mix(col, '#000000', 0.5), btnText: '#eef1f3', btnLine: mix(col, '#000000', 0.28), btnHover: mix(col, '#000000', 0.38), btnOn: acc, accent: acc, accentText: inkFor(acc) === 'dark' ? '#000000' : '#ffffff', waveBg: mix(col, '#000000', 0.88), wave: mix(col, '#ffffff', 0.55), waveSel: '#ffffff', sel: mix(col, '#000000', 0.35), grid: mix(col, '#000000', 0.7), playhead: '#ffd84a', clock: mix(col, '#ffffff', 0.6), clockBg: mix(col, '#000000', 0.9), head: mix(col, '#000000', 0.55), headText: '#eef1f3' };
}

/** Culorile noi (1.48) ale unei teme, din variabilele ei: ce vezi acum în program. */
function derivedParts(v, d = null) {
  const panel = solidOver(v['--panel'], '#000000') || toHex(v['--base']) || '#202020';
  const base = toHex(v['--base']) || panel;
  const waveBg = solidOver(v['--wave-bg'], base) || '#000000';
  const text = toHex(v['--text']) || '#ffffff';
  const head = d && d.head ? toHex(d.head) || panel : panel;
  return {
    field: solidOver(v['--field'], panel) || panel,
    line: solidOver(v['--glass-border'] || v['--line'], panel) || mix(text, panel, 0.8),
    muted: toHex(v['--text-muted']) || mix(text, panel, 0.3),
    btn: solidOver(v['--panel-2'], panel) || panel,
    btnText: text,
    btnLine: solidOver(v['--glass-border'] || v['--line'], panel) || mix(text, panel, 0.8),
    btnHover: solidOver(v['--panel-3'], panel) || panel,
    btnOn: toHex(v['--accent']) || '#3b82f6',
    accentText: toHex(v['--accent-ink']) || '#ffffff',
    rec: '#ff4a3d',
    waveBg,
    waveSel: toHex(v['--wave-sel']) || '#ffffff',
    sel: solidOver(v['--sel'], waveBg) || mix(text, waveBg, 0.75),
    grid: solidOver(v['--grid'], waveBg) || mix(text, waveBg, 0.85),
    marker: toHex(v['--marker']) || '#ff66cc',
    clock: toHex(v['--seg-on']) || '#3dff6e',
    clockBg: solidOver(v['--clock-bg'], '#000000') || '#020403',
    meterLo: '#30e05a',
    meterMid: '#ffd60a',
    meterHi: '#ff3b30',
    headText: inkFor(head) === 'dark' ? '#15181b' : '#f2f5f7',
  };
}

/** O culoare CSS (#rgb, #rrggbb, rgb(), rgba(), sau prima culoare dintr-un degradeu) → #rrggbb, ori null. */
export function toHex(c) {
  const t = String(c || '').trim();
  let m = t.match(/#([0-9a-f]{6})\b/i);
  if (m) return `#${m[1].toLowerCase()}`;
  m = t.match(/#([0-9a-f])([0-9a-f])([0-9a-f])\b/i);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
  m = t.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (m) return rgb2hex(Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3]));
  return null;
}

/** Contrastul dintre două culori (1…21; textul obișnuit vrea cel puțin 4,5). */
export function contrastRatio(a, b) {
  const x = luminance(toHex(a) || '#000000');
  const y = luminance(toHex(b) || '#000000');
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Un fundal sau o bară acceptată: o culoare #rrggbb ori un degradeu, fără adrese sau altceva din afară. */
export function safeBackground(v) {
  const t = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (t.length > 700 || !/^(repeating-)?(linear|radial)-gradient\(/i.test(t)) return null;
  if (!/^[a-z0-9#%(),.\s-]+$/i.test(t) || /url|image|var\(|expression/i.test(t)) return null;
  // degradeuri legate prin virgulă: fiecare începe cu (repeating-)linear/radial-gradient
  return t;
}

/** Literele acceptate: una din listă sau o listă simplă de nume de fonturi. */
export function safeFont(v) {
  const t = String(v || '').trim();
  if (Object.values(THEME_FONTS).some((f) => f.css === t)) return t;
  return t && t.length <= 160 && /^[a-z0-9 ,'"-]+$/i.test(t) ? t : null;
}

/** Cheia din THEME_FONTS pentru niște litere (sau null, dacă nu sunt din listă). */
export function fontKey(css) {
  const e = Object.entries(THEME_FONTS).find(([, f]) => f.css === css);
  return e ? e[0] : null;
}

/**
 * Părțile unei teme existente, pentru Atelier: 'modern:dark', 'classic:gray', 'style:sxp' sau 'custom:<id>'.
 * Culorile ca #rrggbb; fundalul și bara de sus pot fi degradeuri (ale stilurilor).
 */
export function themeParts(ref, customs = []) {
  const r = String(ref || '');
  const i = r.indexOf(':');
  const kind = r.slice(0, i);
  const key = r.slice(i + 1);
  if (kind === 'custom') {
    const t = customs.find((x) => x.id === key);
    return t ? fillParts({ ...t.parts }, styleVarsOf(customDef(t)), customDef(t)) : null;
  }
  let v;
  let d = null;
  if (kind === 'style' && STYLE_THEMES[key]) {
    d = STYLE_THEMES[key];
    v = styleVars(key);
  } else if (kind === 'classic' && CLASSIC_VARIANTS[key]) v = themeVars({ mode: 'classic', classic: key, accent: 'violet' });
  else if (kind === 'modern' && MODERN_THEMES[key]) v = themeVars({ mode: MODERN_THEMES[key].mode, tone: key, accent: 'violet', bg: 'plain' });
  else return null;
  const classic = kind === 'classic' || (d && d.base === 'classic');
  const panel = toHex(v['--panel']) || toHex(v['--base']) || '#202020';
  let head = panel;
  if (d && d.head) head = safeBackground(d.head) || toHex(d.head) || panel;
  else if (classic) head = safeBackground(`linear-gradient(90deg, ${toHex(v['--title-a'])}, ${toHex(v['--title-b'])})`) || panel;
  const out = {
    bg: d ? safeBackground(d.bg) || toHex(d.bg) || panel : toHex(v['--base']) || panel,
    panel,
    text: toHex(v['--text']) || '#ffffff',
    accent: toHex(v['--accent']) || '#3b82f6',
    wave: toHex(v['--wave']) || '#3b82f6',
    playhead: toHex(v['--playhead']) || '#ffd84a',
    head,
    shape: d && d.shape ? d.shape : classic ? 'square' : 'round',
    font: d && d.font ? safeFont(d.font) || UI_FONT : classic ? THEME_FONTS.tahoma.css : UI_FONT,
    ...(d && d.glow === false ? { glow: false } : {}),
  };
  return fillParts(out, v, d);
}

/** 1.48: părțile care lipsesc (o temă mai veche sau una din listă) se iau din ce se vede acum. */
function fillParts(p, v, d) {
  const der = derivedParts(v, d);
  for (const k of TW_NEW) if (!p[k]) p[k] = der[k];
  if (p.radius == null) p.radius = SHAPE_RADIUS[p.shape] ?? 8;
  if (p.border == null) p.border = 1;
  if (p.size == null) p.size = 100;
  return p;
}

/** Tema din Atelier → descrierea ei, ca a unui stil (pe o bază închisă sau deschisă, după panouri). */
export function customDef(ct) {
  const c = (ct && ct.parts) || {};
  const panel = toHex(c.panel) || '#202020';
  const dark = inkFor(panel) === 'light';
  const text = toHex(c.text) || (dark ? '#ffffff' : '#000000');
  const head = safeBackground(c.head) || panel;
  // 1.48: culorile noi din Atelier ajung în variabilele programului (doar cele pe care tema le are)
  const X = {};
  const hx = (k) => (HEX.test(c[k] || '') ? c[k].toLowerCase() : null);
  const set = (k, ...pairs) => {
    const v = hx(k);
    if (!v) return false;
    for (let i = 0; i < pairs.length; i += 2) X[pairs[i]] = typeof pairs[i + 1] === 'function' ? pairs[i + 1](v) : v;
    return true;
  };
  set('field', '--field', null);
  set('line', '--line', null, '--glass-border', null, '--line-strong', (v) => mix(v, text, 0.3), '--clock-border', null);
  set('muted', '--text-muted', null, '--text-dim', (v) => mix(v, panel, 0.35));
  const tw = [
    set('btn', '--tw-btn', null),
    set('btnText', '--tw-btn-text', null),
    set('btnLine', '--tw-btn-line', null),
    set('btnHover', '--tw-btn-hover', null),
    set('btnOn', '--tw-btn-on', null, '--tw-btn-on-text', (v) => (inkFor(v) === 'dark' ? '#000000' : '#ffffff')),
    set('rec', '--tw-rec', null),
    set('headText', '--tw-head-text', null, '--tw-head-muted', (v) => mix(v, toHex(head) || panel, 0.3)),
  ].some(Boolean);
  set('accentText', '--accent-ink', null);
  set('waveBg', '--wave-bg', null);
  set('waveSel', '--wave-sel', null);
  set('sel', '--sel', null, '--sel-mt', (v) => rgba(v, 0.55), '--sel-strong', (v) => mix(v, text, 0.15), '--sel-edge', (v) => mix(v, text, 0.6));
  set('grid', '--grid', null, '--grid-soft', (v) => rgba(v, 0.5));
  set('marker', '--marker', null);
  set('clock', '--seg-on', null, '--seg-off', (v) => rgba(v, 0.1));
  set('clockBg', '--clock-bg', null);
  set('meterLo', '--meter-lo', null);
  set('meterMid', '--meter-mid', null);
  set('meterHi', '--meter-hi', null);
  for (const k of Object.keys(X)) if (X[k] === null) delete X[k];
  return {
    vars: X,
    tw,
    waveStyle: WAVE_STYLES.includes(c.waveStyle) && c.waveStyle !== 'inherit' ? c.waveStyle : null,
    radius: clampInt(c.radius, TW_LIMITS.radius),
    border: clampInt(c.border, TW_LIMITS.border),
    size: clampInt(c.size, TW_LIMITS.size),
    name: ct && ct.name,
    base: dark ? 'dark' : 'light',
    tone: { base: toHex(c.bg) || panel, panel, text, muted: mix(text, panel, 0.3), dim: mix(text, panel, 0.5) },
    acc: toHex(c.accent) || '#3b82f6',
    wave: toHex(c.wave) || '#3b82f6',
    head,
    th: toHex(head) || panel,
    bg: safeBackground(c.bg) || panel,
    font: safeFont(c.font) || UI_FONT,
    shape: THEME_SHAPES.includes(c.shape) ? c.shape : 'round',
    playhead: toHex(c.playhead) || null,
    ...(c.glow === false ? { glow: false } : {}),
  };
}

/** Un id nou pentru o temă din Atelier. */
export const newThemeId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * O temă citită dintr-un fișier (sau din setări): doar ce e sigur și cunoscut; null dacă nu e o temă.
 * Fișierul: { app: 'Studio Master', kind: 'theme', version: 1, name, parts }.
 */
export function sanitizeCustomTheme(obj) {
  if (!obj || typeof obj !== 'object' || !obj.parts || typeof obj.parts !== 'object') return null;
  if (obj.kind != null && obj.kind !== 'theme') return null;
  const p = obj.parts;
  const hex = (k) => (/^#[0-9a-f]{6}$/i.test(String(p[k] || '')) ? String(p[k]).toLowerCase() : null);
  // în aceeași ordine ca themeParts
  const parts = {
    bg: safeBackground(p.bg),
    panel: hex('panel'),
    text: hex('text'),
    accent: hex('accent'),
    wave: hex('wave'),
    playhead: hex('playhead'),
    head: safeBackground(p.head),
    shape: THEME_SHAPES.includes(p.shape) ? p.shape : 'round',
    font: safeFont(p.font) || UI_FONT,
  };
  if (Object.values(parts).some((v) => !v)) return null;
  if (p.glow === false) parts.glow = false; // 1.48: fără strălucire (doar „false” contează; lipsa = cu strălucire)
  // 1.48: culorile noi sunt de ales (o temă veche nu le are); se păstrează doar cele bune
  for (const k of TW_NEW) {
    const v = hex(k);
    if (v) parts[k] = v;
  }
  for (const k of ['radius', 'border', 'size']) {
    const v = clampInt(p[k], TW_LIMITS[k]);
    if (v != null) parts[k] = v;
  }
  if (WAVE_STYLES.includes(p.waveStyle)) parts.waveStyle = p.waveStyle;
  const name = String(obj.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || _t('Tema mea');
  const id = typeof obj.id === 'string' && /^c[a-z0-9]{4,24}$/.test(obj.id) ? obj.id : null;
  return { id, name, parts };
}

/** Textul fișierului `.smtheme` pentru o temă. */
export function themeFileText(ct) {
  return JSON.stringify({ app: 'Studio Master', kind: 'theme', version: 1, name: ct.name, parts: ct.parts }, null, 2);
}
