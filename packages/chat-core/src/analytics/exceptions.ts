/**
 * Errors as PostHog's error tracking reads them (`$exception`), with nothing personal left in: no emails, no URLs,
 * no file paths outside our own code, no message text. A stack keeps only the frames' function, our own file
 * (relative to the app) and the line.
 */

export interface ExceptionFrame { filename: string; function: string; lineno?: number; colno?: number; in_app: boolean; platform: string }

export interface ExceptionEntry {
  type: string;
  value: string;
  mechanism: { handled: boolean; type: 'generic' };
  stacktrace?: { type: 'raw'; frames: ExceptionFrame[] };
}

const MAX_VALUE = 300;
const MAX_FRAMES = 30;
/** where our own code starts in a frame's file, whatever folder the app sits in */
const CODE_ROOTS = ['app.asar/', 'node_modules/', '/out/', '/src/', '/_next/', '/assets/', '/static/', '/dist/'];

/** an error's message with emails, URLs, paths, tokens, long numbers and quoted text taken out */
export function scrubMessage(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`)]+/gi, '<url>')
    .replace(/(^|[\s('"`=:])(~|[A-Za-z]:)?[\\/][^\s'"`):,]*[\\/][^\s'"`):,]*/g, '$1<path>')
    .replace(/[A-Za-z0-9_\-+/=]{32,}/g, '<token>')
    .replace(/\d{6,}/g, '<n>')
    .replace(/(["'`])(?:(?!\1).){41,}?\1|(["'`])[^"'`]*\s[^"'`]*\2/g, '"<text>"')
    .slice(0, MAX_VALUE);
}

/** a frame's file as our code names it: from the app's own root, else only its name */
export function scrubFilename(file: string): string {
  if (/^node:[\w/]+$/.test(file)) return file;
  let path = file.replace(/^file:\/\//, '').replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '').split(/[?#]/)[0]!.replace(/\\/g, '/');
  for (const root of CODE_ROOTS) {
    const at = path.lastIndexOf(root);
    if (at >= 0) return (root.startsWith('/') ? root.slice(1) : root) + path.slice(at + root.length);
  }
  path = path.split('/').pop() ?? '';
  return path || '<anonymous>';
}

const V8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
const JSC = /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/;

/** a stack's frames, the innermost first as PostHog wants them last (it reads bottom-up like Sentry) */
export function parseStack(stack: string | undefined, platform = 'web:javascript'): ExceptionFrame[] {
  if (!stack) return [];
  const frames: ExceptionFrame[] = [];
  for (const line of stack.split('\n')) {
    const m = V8.exec(line) ?? JSC.exec(line);
    if (!m) continue;
    const filename = scrubFilename(m[2]!);
    const fn = (m[1] ?? '').trim().replace(/^async /, '').slice(0, 80) || '?';
    frames.push({ filename, function: /^[\w$.<>[\] ]+$/.test(fn) ? fn : '?', lineno: Number(m[3]), colno: Number(m[4]), in_app: !filename.startsWith('node_modules/') && !filename.startsWith('node:'), platform });
    if (frames.length >= MAX_FRAMES) break;
  }
  return frames.reverse();
}

/** one error (and its causes) as `$exception_list` */
export function exceptionList(error: unknown, handled: boolean, platform?: string): ExceptionEntry[] {
  const list: ExceptionEntry[] = [];
  let e: unknown = error;
  for (let depth = 0; e !== undefined && e !== null && depth < 3; depth++) {
    const err = e instanceof Error ? e : null;
    const name = err?.name && /^[A-Za-z_$][\w$]{0,60}$/.test(err.name) ? err.name : 'Error';
    const value = scrubMessage(err ? err.message : typeof e === 'string' ? e : 'Non-error thrown');
    const frames = parseStack(err?.stack, platform);
    list.push({ type: name, value, mechanism: { handled, type: 'generic' }, ...(frames.length ? { stacktrace: { type: 'raw' as const, frames } } : {}) });
    e = err ? (err as { cause?: unknown }).cause : undefined;
  }
  return list;
}
