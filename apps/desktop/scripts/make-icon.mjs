#!/usr/bin/env node
/**
 * The app icon, "Orange tile": the whole tile is the bot's head. An orange tile (lighter at the top), a dark rounded
 * visor bar across it tilted a touch, and two cream happy eyes in it (both closed in a smile). On the Mac it is Liquid
 * Glass (the owner's call, 2026-11-11, after seeing it flat beside the Dock's other icons): the Icon Composer bundle
 * (`resources/AppuBot.icon`: the tile is the fill; the visor is a group of its own, dark glass with a lit rim, a
 * shadow and a little of the orange showing through it; the eyes sit on it as a second glass group), which macOS 26+
 * draws in every appearance (Default, Dark, Clear light/dark, Tinted light/dark). In Dark the tile takes the app's dark
 * surfaces, the visor a lifted graphite and the eyes the orange; the Dark rendition is also the Dark pick in Settings ›
 * Appearance (app-icons/dark*) and a dev run's Dock under the Dark style (dock-icon-dark.png). The flat
 * `resources/icon.svg` (the site, the installers' art) keeps the plain drawing. Run it again after changing the drawing:
 * `node scripts/make-icon.mjs` (`--preview <dir>` renders each appearance with ictool). Needs Xcode 26+ (Icon
 * Composer). The menu bar glyph (src/main/electron/trayGlyph.ts) and the phone's icons share this geometry: change
 * them together.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// /usr/bin/ictool is only actool's shim; the renderer is Icon Composer's own
const ICTOOL = ['/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool'].find(existsSync) ?? 'ictool';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', 'resources');
const S = 1024;
const f = (n) => Math.round(n * 10) / 10;
// ictool writes Display P3 PNGs; Windows, Linux and the web may ignore the profile, so the PNGs we ship are sRGB
const SRGB = '/System/Library/ColorSync/Profiles/sRGB Profile.icc';
const toSrgb = (file) => execFileSync('sips', ['--matchTo', SRGB, file, '--out', file], { stdio: 'ignore' });
/** one appearance of the bundle, drawn by Icon Composer's renderer at `size` px, edge to edge, in sRGB */
const exportRendition = (bundle, rendition, size, file, scale = 1) => {
  execFileSync(ICTOOL, [bundle, '--export-image', '--output-file', file, '--platform', 'macOS', '--rendition', rendition, '--width', String(size), '--height', String(size), '--scale', String(scale), ...(rendition.startsWith('Tinted') ? ['--tint-color', '0.08', '--tint-strength', '0.8'] : [])], { stdio: 'inherit' });
  toSrgb(file);
};
/** an .ico of PNG images, one per size (Windows picks the nearest for the title bar, taskbar and Alt-Tab) */
function writeIco(file, images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size % 256, o);
    head.writeUInt8(size % 256, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  writeFileSync(file, Buffer.concat([head, ...images.map((im) => im.png)]));
}

// Geometry in tile units: 1024 = the tile edge to edge (Icon Composer's canvas; the flat SVG puts it on macOS's 824px
// grid). The visor is a full pill, tilted a touch (the bot leans its head).
const VISOR = { cx: 512, cy: 519, w: 733, h: 326, rot: -5 };
// happy eyes, in the visor's own (untilted) frame: the upper half of a circle, stroked with round caps
const EYES = [{ x: -149, y: 37, r: 72 }, { x: 149, y: 37, r: 72 }];
const EYE_W = 52;
const ORANGE = ['#F98C2A', '#EE7414']; // top, bottom (the flat drawing)
// the glass icon's tile: a wider run of the same orange, so the tile has depth under the system's own rim light
const GLASS_ORANGE = ['#FFA245', '#EA680A'];
// the glass visor: graphite, lighter at its top edge
const VISOR_GLASS = ['#34363E', '#0B0C0E'];
// Dark: the tile runs from the app's raised dark surface to its sidebar (packages/theme tokens.css .dark), the visor is
// a graphite a step above the tile so it still parts from it, and the eyes carry the light tile's orange
const DARK_TILE = ['#1F1F1F', '#0E0E0E'];
const VISOR_DARK = '#34353B';
const EYES_DARK = GLASS_ORANGE[0];
const VISOR_INK = '#151515';
const CREAM = '#FFF2E2';

const svg = (body, defs = '', box = `0 0 ${S} ${S}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="${box}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>\n`;
const visorEl = (fill) => `<rect x="${VISOR.cx - VISOR.w / 2}" y="${VISOR.cy - VISOR.h / 2}" width="${VISOR.w}" height="${VISOR.h}" rx="${VISOR.h / 2}" fill="${fill}" transform="rotate(${VISOR.rot} ${VISOR.cx} ${VISOR.cy})"/>`;
const eyesEl = (ink, w = EYE_W) => `<g transform="translate(${VISOR.cx} ${VISOR.cy}) rotate(${VISOR.rot})">`
  + EYES.map((e) => `<path d="M${e.x - e.r} ${e.y}A${e.r} ${e.r} 0 0 1 ${e.x + e.r} ${e.y}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round"/>`).join('') + '</g>';
// the same eyes as filled outlines (the arc's outer edge, a round cap, the inner edge back, a round cap), for the
// Icon Composer layer: a fill set for an appearance paints a shape's inside, which for a stroked arc is the half disc
const eyesShape = (ink, w = EYE_W) => `<g transform="translate(${VISOR.cx} ${VISOR.cy}) rotate(${VISOR.rot})">`
  + EYES.map(({ x, y, r }) => {
    const [o, i, c] = [r + w / 2, r - w / 2, w / 2];
    return `<path d="M${x - o} ${y}A${o} ${o} 0 0 1 ${x + o} ${y}A${c} ${c} 0 0 1 ${x + i} ${y}A${i} ${i} 0 0 0 ${x - i} ${y}A${c} ${c} 0 0 1 ${x - o} ${y}Z" fill="${ink}"/>`;
  }).join('') + '</g>';
const tileGrad = `<linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ORANGE[0]}"/><stop offset="1" stop-color="${ORANGE[1]}"/></linearGradient>`;
const srgb = (hex) => `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(',')},1.00000`;

/** macOS's tile on its 1024 grid: a superellipse (n = 5) 824px across, centred */
function tilePath() {
  const sp = (c) => Math.sign(c) * Math.abs(c) ** (2 / 5);
  const pts = [];
  for (let i = 0; i < 360; i++) {
    const t = (i / 360) * 2 * Math.PI;
    pts.push(`${i ? 'L' : 'M'}${f(512 + 412 * sp(Math.cos(t)))} ${f(512 + 412 * sp(Math.sin(t)))}`);
  }
  return `${pts.join('')}Z`;
}

/* ---------- Icon Composer bundle ---------- */
const bundle = join(root, 'AppuBot.icon');
rmSync(bundle, { recursive: true, force: true });
mkdirSync(join(bundle, 'Assets'), { recursive: true });
writeFileSync(join(bundle, 'Assets', 'visor.svg'), svg(visorEl('url(#visor)'), `<linearGradient id="visor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${VISOR_GLASS[0]}"/><stop offset="1" stop-color="${VISOR_GLASS[1]}"/></linearGradient>`));
writeFileSync(join(bundle, 'Assets', 'eyes.svg'), svg(eyesShape(CREAM)));
const fillOf = ([top, bottom]) => ({ 'linear-gradient': [srgb(top), srgb(bottom)], orientation: { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } } });
const icon = {
  // the tile is the head: the orange, lighter at the top. Dark turns it to the app's dark surfaces like the Dock's
  // other dark icons, and the orange moves to the eyes; Tinted/Clear take the fill away and keep the face.
  'fill-specializations': [
    { value: fillOf(GLASS_ORANGE) },
    { appearance: 'dark', value: fillOf(DARK_TILE) },
  ],
  // front to back: the eyes, raised a little on the visor; the visor, dark glass on the tile
  groups: [
    {
      name: 'Eyes',
      layers: [{ name: 'eyes', 'image-name': 'eyes.svg', glass: true, 'fill-specializations': [{ appearance: 'dark', value: { solid: srgb(EYES_DARK) } }] }],
      shadow: { kind: 'neutral', opacity: 0.5 },
      translucency: { enabled: false, value: 0.5 },
      specular: true,
    },
    {
      name: 'Visor',
      layers: [{ name: 'visor', 'image-name': 'visor.svg', glass: true, 'fill-specializations': [{ appearance: 'dark', value: { solid: srgb(VISOR_DARK) } }] }],
      shadow: { kind: 'neutral', opacity: 0.8 },
      translucency: { enabled: true, value: 0.3 },
      'blur-material': 0.6,
      specular: true,
    },
  ],
  'supported-platforms': { squares: ['macOS'] },
};
writeFileSync(join(bundle, 'icon.json'), `${JSON.stringify(icon, null, 2)}\n`);

/* ---------- flat SVG (older macOS, Windows/Linux, docs): the same drawing on the 824px macOS tile ---------- */
const k = 824 / S;
writeFileSync(join(root, 'icon.svg'), svg(
  `<path d="${tilePath()}" fill="url(#tile)"/>`
  + `<g transform="translate(100 100) scale(${k})">${visorEl(VISOR_INK)}${eyesEl(CREAM)}</g>`,
  tileGrad,
));

/* ---------- previews: every appearance, through Icon Composer's renderer ---------- */
const at = process.argv.indexOf('--preview');
if (at > 0) {
  const out = process.argv[at + 1];
  mkdirSync(out, { recursive: true });
  for (const r of ['Default', 'Dark', 'ClearLight', 'ClearDark', 'TintedLight', 'TintedDark']) {
    for (const size of [1024, 128, 32]) exportRendition(bundle, r, size, join(out, `${r}-${size}.png`));
  }
}
// icon.png: the Default rendition at full size, edge to edge (Windows/Linux window icon, the fallback icns)
exportRendition(bundle, 'Default', 1024, join(root, 'icon.png'));
// the app's own copy (About, onboarding, the connection screen): small, at 2x for a 128px mark
const appCopy = join(root, '..', 'src', 'renderer', 'src', 'assets', 'app-icon.png');
mkdirSync(dirname(appCopy), { recursive: true });
exportRendition(bundle, 'Default', 128, appCopy, 2);
// The Mac app's icon, compiled as electron-builder would (its macosIconComposer), so packaging needs no actool: the
// asset catalog (Assets.car, app icon "Icon") and the icns older macOS shows. actool needs Xcode 26+ on macOS 26+.
const compiled = join(root, 'compiled-icon');
const work = join(tmpdir(), `appubot-icon-${process.pid}`);
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, 'out'), { recursive: true });
cpSync(bundle, join(work, 'Icon.icon'), { recursive: true });
execFileSync('xcrun', [
  'actool', join(work, 'Icon.icon'), '--compile', join(work, 'out'), '--output-format', 'human-readable-text', '--notices', '--warnings',
  '--output-partial-info-plist', join(work, 'out', 'info.plist'), '--app-icon', 'Icon', '--include-all-app-icons',
  '--accent-color', 'AccentColor', '--enable-on-demand-resources', 'NO', '--development-region', 'en', '--target-device', 'mac',
  '--minimum-deployment-target', '26.0', '--platform', 'macosx',
], { stdio: 'ignore' });
mkdirSync(compiled, { recursive: true });
for (const f of ['Assets.car', 'Icon.icns']) cpSync(join(work, 'out', f), join(compiled, f));
// dock-icon.png: the dev build's Dock icon, icon.png's glass rendition on macOS's icon grid (the 824px tile centred in
// 1024px with a transparent margin, like every app in the Dock; icon.png fills the whole canvas).
execFileSync('swift', [join(here, 'pad-icon.swift'), join(root, 'icon.png'), join(root, 'dock-icon.png')], { stdio: 'inherit' });
// The Dark rendition is the Dark pick in Settings › Appearance (electron/appIcon.ts): the Dock's picture on macOS (on
// the icon grid, as dock-icon.png; a dev run's Dock under the Dark style too), Linux's window PNG, Windows' .ico with
// each size drawn at that size, and the settings tile's own copy
const picks = join(root, 'app-icons');
const darkFull = join(work, 'dark.png');
exportRendition(bundle, 'Dark', 1024, darkFull);
execFileSync('swift', [join(here, 'pad-icon.swift'), darkFull, join(picks, 'dark-mac.png')], { stdio: 'inherit' });
exportRendition(bundle, 'Dark', 512, join(picks, 'dark.png'));
exportRendition(bundle, 'Dark', 256, join(root, '..', 'src', 'renderer', 'src', 'assets', 'app-icons', 'dark.png'));
writeIco(join(picks, 'dark.ico'), [16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) => {
  const file = join(work, `dark-${size}.png`);
  exportRendition(bundle, 'Dark', size, file);
  return { size, png: readFileSync(file) };
}));
rmSync(work, { recursive: true, force: true });
console.log('wrote', bundle, 'icon.svg, icon.png, dock-icon.png, the app copy, the Dark pick (app-icons/dark*) and compiled-icon/');
