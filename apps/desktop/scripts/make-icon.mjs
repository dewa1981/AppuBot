#!/usr/bin/env node
/**
 * The app icon, "Appu": the whole tile is the bot's body, drawn as the bots' avatars are (chat-core botAvatar.ts): the
 * orange in three tones down the tile (the lit top, the colour, the deeper foot), a soft light on its upper part, and two
 * tall white pill eyes (the system's glass on macOS 26+, which also lights the tile's own edge). On the Mac it is an Icon Composer bundle
 * (`resources/AppuBot.icon`: the body is a picture layer over a fill of its own tones, one picture for Default and a
 * deeper one for Dark; the eyes are a layer of their own), which macOS 26+ draws in every appearance: Default, Dark, and
 * Clear and Tinted (light/dark), where the body's picture is hidden and the eyes stay on the system's own tile. The
 * flat `resources/icon.svg` (the installers' art) is the same drawing without the blur. Run it again after changing the
 * drawing: `node scripts/make-icon.mjs` (`--preview <dir>` renders each appearance with ictool). Needs Xcode 26+
 * (Icon Composer). The menu bar glyph (src/main/electron/trayGlyph.ts) shares this geometry: change them together.
 * It also draws the other picks in Settings › Appearance (resources/app-icons, electron/appIcon.ts) from the same tile
 * and eyes: Dark (a graphite body), Christmas (a Santa hat, snow) and New Year (a party hat, confetti, the year).
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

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

// Geometry in tile units: 1024 = the tile edge to edge (Icon Composer's canvas; the flat SVG puts it on macOS's 824px
// grid). The eyes are the avatars' (chat-core BOT_FACE: tall pills, close together), sized for a body the tile's width.
const EYE = { w: 108, h: 248, dx: 118, cy: 503 };
const WHITE = '#FFFFFF';
// the body's tones (chat-core botTones of the palette's orange, #F28327): top, the colour 42% of the way down, foot
const BODY = ['#F6AD70', '#F28327', '#ED5507'];
// Dark: the same body a step deeper, so it doesn't glare among dark icons
const BODY_DARK = ['#EE8A3C', '#DC6A12', '#A84404'];
const MID = 0.42;
// the light on the body's upper part: where it is (of the tile), how far it reaches, how strong at its middle
const GLOSS = { cx: 0.46, cy: 0.2, rx: 0.4, ry: 0.26, opacity: 0.34 };

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const svg = (body, defs = '', box = `0 0 ${S} ${S}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="${box}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>\n`;
const eyesEl = (ink) => [-1, 1].map((side) => `<rect x="${f(S / 2 + side * EYE.dx - EYE.w / 2)}" y="${f(EYE.cy - EYE.h / 2)}" width="${EYE.w}" height="${EYE.h}" rx="${EYE.w / 2}" fill="${ink}"/>`).join('');
const srgb = (h) => `srgb:${hex(h).map((v) => v.toFixed(5)).join(',')},1.00000`;

/** macOS's tile as a superellipse (n = 5) `half` px from its middle to its edge, centred on the 1024 grid */
function tilePath(half) {
  const sp = (c) => Math.sign(c) * Math.abs(c) ** (2 / 5);
  const pts = [];
  for (let i = 0; i < 360; i++) {
    const t = (i / 360) * 2 * Math.PI;
    pts.push(`${i ? 'L' : 'M'}${f(512 + half * sp(Math.cos(t)))} ${f(512 + half * sp(Math.sin(t)))}`);
  }
  return `${pts.join('')}Z`;
}

/* ---------- the body as a picture: its tones and the light on it ---------- */
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/** An 8-bit RGB PNG from `size`×`size` pixels (3 bytes each). */
function png(size, rgb) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** The body filling the canvas, in `tones`; `lit`: how much of the light it takes (Dark takes less). */
function bodyPicture(tones, lit) {
  const [top, mid, foot] = tones.map(hex);
  const rgb = Buffer.alloc(S * S * 3);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const x = (px + 0.5) / S;
    const y = (py + 0.5) / S;
    const t = y < MID ? y / MID : (y - MID) / (1 - MID);
    const [a, b] = y < MID ? [top, mid] : [mid, foot];
    const gloss = Math.exp(-(((x - GLOSS.cx) / GLOSS.rx) ** 2 + ((y - GLOSS.cy) / GLOSS.ry) ** 2) * 1.6) * GLOSS.opacity * lit.gloss;
    const dither = (bayer[(py & 3) * 4 + (px & 3)] + 0.5) / 16 - 0.5;
    for (let c = 0; c < 3; c++) {
      let v = a[c] + (b[c] - a[c]) * t;
      v += (1 - v) * gloss;
      rgb[(py * S + px) * 3 + c] = Math.max(0, Math.min(255, Math.round(v * 255 + dither)));
    }
  }
  return png(S, rgb);
}

/* ---------- Icon Composer bundle ---------- */
const bundle = join(root, 'AppuBot.icon');
rmSync(bundle, { recursive: true, force: true });
mkdirSync(join(bundle, 'Assets'), { recursive: true });
writeFileSync(join(bundle, 'Assets', 'body.png'), bodyPicture(BODY, { gloss: 1 }));
writeFileSync(join(bundle, 'Assets', 'body-dark.png'), bodyPicture(BODY_DARK, { gloss: 0.8 }));
writeFileSync(join(bundle, 'Assets', 'eyes.svg'), svg(eyesEl(WHITE)));
const fillOf = ([top, , foot]) => ({ 'linear-gradient': [srgb(top), srgb(foot)], orientation: { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } } });
const flat = { shadow: { kind: 'none', opacity: 0 }, translucency: { enabled: false, value: 0.5 }, specular: false };
// the eyes are the system's glass, lit along their edges and lifted off the body by a soft shadow
const EYES = { name: 'Eyes', layers: [{ name: 'eyes', 'image-name': 'eyes.svg', glass: true }], shadow: { kind: 'neutral', opacity: 0.5 }, translucency: { enabled: true, value: 0.1 }, specular: true };
const icon = {
  // under the body's picture, its own tones; Clear and Tinted take the fill away and draw the system's tile
  'fill-specializations': [
    { value: fillOf(BODY) },
    { appearance: 'dark', value: fillOf(BODY_DARK) },
  ],
  // front to back: the eyes; the body, one picture per appearance, out of the way where the Mac tints the icon itself
  groups: [
    EYES,
    {
      name: 'Body',
      layers: [
        { name: 'body', 'image-name': 'body.png', glass: false, 'hidden-specializations': [{ appearance: 'dark', value: true }, { appearance: 'tinted', value: true }] },
        { name: 'body-dark', 'image-name': 'body-dark.png', glass: false, 'hidden-specializations': [{ value: true }, { appearance: 'dark', value: false }, { appearance: 'tinted', value: true }] },
      ],
      ...flat,
    },
  ],
  'supported-platforms': { squares: ['macOS'] },
};
writeFileSync(join(bundle, 'icon.json'), `${JSON.stringify(icon, null, 2)}\n`);

/* ---------- flat SVG (the installers' art): the same drawing on the 824px macOS tile ---------- */
const k = 824 / S;
const stop = (at, color, opacity) => `<stop offset="${at}" stop-color="${color}"${opacity === undefined ? '' : ` stop-opacity="${opacity}"`}/>`;
writeFileSync(join(root, 'icon.svg'), svg(
  `<use href="#edge" transform="translate(100 100) scale(${k})" fill="url(#tile)"/>`
  + `<g transform="translate(100 100) scale(${k})">`
  + `<g clip-path="url(#body)">`
  + `<ellipse cx="${f(GLOSS.cx * S)}" cy="${f(GLOSS.cy * S)}" rx="${f(GLOSS.rx * S * 1.5)}" ry="${f(GLOSS.ry * S * 1.5)}" fill="url(#light)"/></g>`
  + `${eyesEl(WHITE)}</g>`,
  `<linearGradient id="tile" x1="0" y1="0" x2="0" y2="1">${stop(0, BODY[0])}${stop(MID, BODY[1])}${stop(1, BODY[2])}</linearGradient>`
  + `<radialGradient id="light">${[0, 0.2, 0.4, 0.6, 0.8, 1].map((r) => stop(r, '#fff', +(GLOSS.opacity * Math.exp(-1.6 * (1.5 * r) ** 2)).toFixed(3))).join('')}</radialGradient>`
  + `<path id="edge" d="${tilePath(512)}"/><clipPath id="body"><use href="#edge"/></clipPath>`,
));

/* ---------- previews: every appearance, through Icon Composer's renderer ---------- */
const at = process.argv.indexOf('--preview');
if (at > 0) {
  const out = process.argv[at + 1];
  mkdirSync(out, { recursive: true });
  for (const r of ['Default', 'Dark', 'ClearLight', 'ClearDark', 'TintedLight', 'TintedDark']) {
    for (const size of [1024, 128, 32, 16]) exportRendition(bundle, r, size, join(out, `${r}-${size}.png`));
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
for (const file of ['Assets.car', 'Icon.icns']) cpSync(join(work, 'out', file), join(compiled, file));
// dock-icon.png and dock-icon-dark.png: the dev build's Dock icon under the Default and the Dark icon style, the
// renditions on macOS's icon grid (the 824px tile centred in 1024px with a transparent margin, like every app in the
// Dock; icon.png fills the whole canvas).
execFileSync('swift', [join(here, 'pad-icon.swift'), join(root, 'icon.png'), join(root, 'dock-icon.png')], { stdio: 'inherit' });
const darkFull = join(work, 'dark.png');
exportRendition(bundle, 'Dark', 1024, darkFull);
execFileSync('swift', [join(here, 'pad-icon.swift'), darkFull, join(root, 'dock-icon-dark.png')], { stdio: 'inherit' });
// An .ico of PNGs, each size drawn at that size (`bundleAt(size)`), so the title bar, the taskbar and Alt-Tab each get a
// sharp one
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
function writeIco(file, bundleAt) {
  const images = ICO_SIZES.map((size) => {
    const png = join(work, `ico-${size}.png`);
    exportRendition(bundleAt(size), 'Default', size, png);
    return readFileSync(png);
  });
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((image, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(ICO_SIZES[i] % 256, o);
    head.writeUInt8(ICO_SIZES[i] % 256, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(image.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += image.length;
  });
  writeFileSync(file, Buffer.concat([head, ...images]));
}
// Windows' default window icon (Settings › Appearance, electron/appIcon.ts)
writeIco(join(root, 'app-icons', 'default.ico'), () => bundle);

/* ---------- the other picks in Settings › Appearance: the same tile and glass eyes ---------- */
// Each pick is a bundle of its own (made here, not kept), drawn by the same renderer: Dark is the body in graphite, so it
// reads as a dark icon; Christmas and New Year are the Default body with a hat above the eyes and a scene behind them.
// At 48px and below (the .ico's small sizes) a pick is its hat alone, so the outline stays clean.
const BODY_GRAPHITE = ['#5B5F69', '#3A3D45', '#1F2127'];
const stops = (list) => list.map(([at, color, opacity]) => stop(at, color, opacity)).join('');
const linear = (id, list, [x1, y1, x2, y2] = [0, 0, 0, 1]) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(list)}</linearGradient>`;
const radial = (id, list, cx = 0.5, cy = 0.5, r = 0.5) => `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${stops(list)}</radialGradient>`;
const dots = (list) => list.map(([x, y, r, opacity = 1]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${WHITE}"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`).join('');
// Each drawing is `{ defs, body }` on the 1024 canvas; the eyes span x 340–684, y 379–627, which the hats stay above.
const santaHat = () => ({
  defs: linear('red', [[0, '#F4474C'], [0.55, '#D81E2A'], [1, '#A8101C']], [0, 0, 1, 1])
    + linear('fur', [[0, WHITE], [1, '#DCE4EC']])
    + radial('pom', [[0, WHITE], [0.6, '#F4F7FA'], [1, '#D3DCE6']], 0.4, 0.35, 0.65)
    + radial('shine', [[0, WHITE, 0.35], [1, WHITE, 0]]),
  body: '<g transform="rotate(-5 512 280)">'
    + '<path d="M232 272C224 150 360 54 524 48C664 42 786 86 856 168C872 188 882 208 886 232L842 240C822 206 794 188 764 186C776 214 786 244 792 272Z" fill="url(#red)"/>'
    + '<path d="M764 186C794 188 822 206 842 240L886 232C878 214 866 196 852 180C824 176 790 178 764 186Z" fill="#8E0C17" opacity="0.45"/>'
    + '<ellipse cx="430" cy="120" rx="150" ry="62" fill="url(#shine)" transform="rotate(-18 430 120)"/>'
    + '<rect x="196" y="230" width="632" height="100" rx="50" fill="url(#fur)"/>'
    + '<circle cx="888" cy="244" r="56" fill="url(#pom)"/></g>',
});
const snow = () => ({
  defs: linear('snow', [[0, WHITE], [1, '#D9E3EC']]),
  body: '<path d="M0 1024L0 902C70 884 140 922 222 908C312 892 380 930 470 914C560 898 628 928 716 912C808 896 884 928 964 908C990 902 1010 902 1024 906L1024 1024Z" fill="url(#snow)"/>'
    + dots([[112, 168, 9, 0.9], [960, 390, 8, 0.85], [146, 440, 10, 0.9], [214, 600, 7, 0.8], [112, 760, 11, 0.9], [270, 820, 7, 0.8], [880, 450, 9, 0.9], [930, 600, 7, 0.8], [862, 744, 11, 0.9], [760, 830, 7, 0.8], [512, 772, 9, 0.85], [396, 700, 6, 0.7], [636, 704, 6, 0.7], [960, 120, 7, 0.8]]),
});
function partyHat() {
  const base = 316, tip = 46, l = 340, r = 684, cx = (l + r) / 2;
  const left = (t) => `${f(l + (cx - l) * t)} ${f(base - (base - tip) * t)}`;
  const right = (t) => `${f(r - (r - cx) * t)} ${f(base - (base - tip) * t)}`;
  // stripes running up the cone at a slant, each a four-sided band between its two sides
  const stripes = [[0.1, 0.24], [0.4, 0.54], [0.7, 0.84]].map(([a, b]) => `<path d="M${left(a)}L${left(b)}L${right(Math.min(b + 0.12, 1))}L${right(a + 0.12)}Z" fill="#FFCB45"/>`).join('');
  return {
    defs: linear('cone', [[0, '#8C6CFF'], [1, '#4E2FC2']], [0, 0, 1, 0.3]) + radial('ball', [[0, '#FFF3B8'], [0.5, '#FFD24D'], [1, '#E8A21C']], 0.38, 0.35, 0.7),
    body: `<g transform="rotate(6 ${cx} ${base})"><path d="M${left(0)}L${cx} ${tip}L${right(0)}Z" fill="url(#cone)"/>${stripes}`
      + `<rect x="${l - 14}" y="${base - 21}" width="${r - l + 28}" height="42" rx="21" fill="#FFCB45"/>`
      + `<circle cx="${cx}" cy="${tip}" r="44" fill="url(#ball)"/></g>`,
  };
}
// the year in round strokes, each digit 40×66
const DIGITS = { 0: 'M20 0C31 0 38 14 38 33C38 52 31 66 20 66C9 66 2 52 2 33C2 14 9 0 20 0Z', 2: 'M3 17C3 7 11 0 20 0C30 0 37 7 37 16C37 28 27 37 3 66L38 66', 7: 'M2 0L38 0L14 66' };
function confetti() {
  const bits = [[150, 196, '#FFD24D', 30], [262, 112, '#3ED6C5', -24], [812, 156, '#FF6FA8', 40], [902, 312, '#8E6CFF', -30], [118, 478, '#FF6FA8', 62], [186, 650, '#FFD24D', -16], [890, 522, '#3ED6C5', 22], [924, 704, '#FFD24D', 70], [132, 826, '#8E6CFF', 34], [878, 860, '#FF6FA8', -40], [748, 84, '#FFD24D', -60]];
  const w = 40, gap = 18, x0 = 512 - (4 * w + 3 * gap) / 2;
  const year = [...'2027'].map((d, i) => `<path d="${DIGITS[d]}" transform="translate(${x0 + i * (w + gap)} 832)"/>`).join('');
  return {
    defs: '',
    body: bits.map(([x, y, color, deg]) => `<rect x="${x - 22}" y="${y - 8}" width="44" height="16" rx="8" fill="${color}" transform="rotate(${deg} ${x} ${y})"/>`).join('')
      + dots([[310, 236, 9], [92, 330, 8], [962, 450, 9], [232, 770, 8], [800, 770, 9]])
      + `<g fill="none" stroke="${WHITE}" stroke-opacity="0.92" stroke-width="15" stroke-linecap="round" stroke-linejoin="round">${year}</g>`,
  };
}
const PICKS = {
  dark: { tones: BODY_GRAPHITE, gloss: 0.6, hat: null, scene: null },
  christmas: { tones: BODY, gloss: 1, hat: santaHat, scene: snow },
  newYear: { tones: BODY, gloss: 1, hat: partyHat, scene: confetti },
};
/** A pick's bundle; `small`: the hat alone */
function pickBundle(id, pick, small) {
  const dir = join(work, `${id}${small ? '-small' : ''}.icon`);
  mkdirSync(join(dir, 'Assets'), { recursive: true });
  writeFileSync(join(dir, 'Assets', 'body.png'), bodyPicture(pick.tones, { gloss: pick.gloss }));
  writeFileSync(join(dir, 'Assets', 'eyes.svg'), svg(eyesEl(WHITE)));
  const groups = [EYES];
  const drawing = (name, draw, look) => {
    const { defs, body } = draw();
    writeFileSync(join(dir, 'Assets', `${name}.svg`), svg(body, defs));
    groups.push({ name, layers: [{ name, 'image-name': `${name}.svg`, glass: false }], ...look });
  };
  // the hat sits on the body with a soft shadow; the scene is flat on it
  if (pick.hat) drawing('hat', pick.hat, { ...flat, shadow: { kind: 'neutral', opacity: 0.35 } });
  if (pick.scene && !small) drawing('scene', pick.scene, flat);
  groups.push({ name: 'Body', layers: [{ name: 'body', 'image-name': 'body.png', glass: false }], ...flat });
  writeFileSync(join(dir, 'icon.json'), `${JSON.stringify({ 'fill-specializations': [{ value: fillOf(pick.tones) }], groups, 'supported-platforms': icon['supported-platforms'] }, null, 2)}\n`);
  return dir;
}
const picksDir = join(root, 'app-icons');
const thumbs = join(root, '..', 'src', 'renderer', 'src', 'assets', 'app-icons');
mkdirSync(thumbs, { recursive: true });
for (const [id, pick] of Object.entries(PICKS)) {
  const full = pickBundle(id, pick, false);
  const small = pick.hat ? pickBundle(id, pick, true) : full;
  // macOS: the Dock's picture (app.dock.setIcon shows a picture as it is), on the icon grid with the Dock's shadow
  const big = join(work, `${id}-1024.png`);
  exportRendition(full, 'Default', 1024, big);
  execFileSync('swift', [join(here, 'pad-icon.swift'), big, join(picksDir, `${id}-mac.png`), '--shadow'], { stdio: 'inherit' });
  // Linux: the windows' icon; Windows: the .ico
  exportRendition(full, 'Default', 512, join(picksDir, `${id}.png`));
  writeIco(join(picksDir, `${id}.ico`), (size) => (size <= 48 ? small : full));
  // the pick's tile in Settings: 256px, like the app's copy of the default
  exportRendition(full, 'Default', 128, join(thumbs, `${id}.png`), 2);
  if (at > 0) for (const size of [1024, 128, 32, 16]) exportRendition(size <= 48 ? small : full, 'Default', size, join(process.argv[at + 1], `${id}-${size}.png`));
}
rmSync(work, { recursive: true, force: true });
console.log('wrote', bundle, 'icon.svg, icon.png, dock-icon.png, dock-icon-dark.png, the app copy, app-icons/ (every pick) and compiled-icon/');
