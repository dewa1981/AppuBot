import { describe, expect, it } from 'vitest';
import type { ComputerAction } from '@appubot/protocol';
import type { ElementRow } from './computerBackend';
import type { HeldWindow, WindowSeen } from './computer';
import { parseDetail } from './computerHelpers';
import { JEV_MODEL, JEV_URL, JevError, askJev, buildOptions, fastDo, goalOf, matchStep, parseStep, phraseIn, refusal, stepsInGoal, roleWords, shortlist, valuesOf, type FastOption } from './fastComputer';

let n = 0;
const row = (role: string, label: string, value = ''): ElementRow => ({ index: n, token: `s1:${n++}`, role, label, value });
const texts = (o: FastOption[]): string[] => o.map((x) => x.text);

describe('the options Jev chooses among', () => {
  const rows = [row('frame', 'Bench Tasks'), row('panel', ''), row('heading', 'Tasks'), row('entry', 'New task'), row('push button', 'Add'), row('label', '\ufffc\ufffc')];

  it('types each value into a field in one step, with no click on it first', () => {
    expect(texts(buildOptions(rows, ['milk'], 'linux'))).toEqual([
      'click the "Tasks" heading',
      'type "milk" into the "New task" field',
      'click the "Add" button',
      'press Enter (submits or confirms what was typed)',
      'press Tab',
      'press Escape',
      'stop: every part of the goal is already done',
    ]);
  });

  it('clicks a field when there is nothing to type', () => {
    expect(texts(buildOptions(rows, [], 'linux'))).toContain('click the "New task" field');
  });

  it('tells elements with the same label apart, and says what a field shows', () => {
    const o = texts(buildOptions([row('push button', 'Edit'), row('push button', 'edit'), row('entry', 'Name', 'Ada')], [], 'linux'));
    expect(o.slice(0, 3)).toEqual(['click the "Edit" button (1st of 2)', 'click the "edit" button (2nd of 2)', 'click the "Name" field (now shows "Ada")']);
  });

  it('reads macOS and Windows roles', () => {
    expect(roleWords('AXPopUpButton')).toBe('pop up button');
    expect(roleWords('MenuItem')).toBe('menu item');
    const mac = texts(buildOptions([row('AXGroup', 'Form'), row('AXTextField', 'Email'), row('AXButton', 'Save'), row('AXStaticText', 'Welcome')], ['a@b.co'], 'darwin'));
    expect(mac.slice(0, 3)).toEqual(['type "a@b.co" into the "Email" field', 'click the "Save" button', 'click the "Welcome" label']);
    const win = texts(buildOptions([row('Pane', 'Main'), row('Edit', 'Search'), row('Hyperlink', 'Help')], ['cats'], 'win32'));
    expect(win.slice(0, 2)).toEqual(['type "cats" into the "Search" field', 'click the "Help" link']);
  });

  it('leaves out what a test browser says about itself', () => {
    expect(texts(buildOptions([row('label', 'Chrome for Testing v140'), row('push button', 'OK')], [], 'linux'))[0]).toBe('click the "OK" button');
  });

  it('keeps the options whose labels the goal names, in the window\'s order, and the keys and stop always', () => {
    const many = [...Array.from({ length: 60 }, (_, i) => row('push button', `Row ${i}`)), row('push button', 'Save')];
    const short = texts(shortlist(buildOptions(many, [], 'linux'), 'In the window, click "Save".', 5));
    expect(short).toEqual(['click the "Save" button', 'press Enter (submits or confirms what was typed)', 'press Tab', 'press Escape', 'stop: every part of the goal is already done']);
  });

  it('takes the text to type from the steps too, and makes the steps one goal', () => {
    expect(valuesOf({ steps: ['type "milk" into New task', 'click "Add"'], values: ['eggs'] })).toEqual(['eggs', 'milk']);
    expect(goalOf({ steps: ['type "milk" into New task.', 'press Enter'] })).toBe('In the window, type "milk" into New task, then press Enter.');
    expect(goalOf({ goal: ' Add milk ' })).toBe('Add milk');
  });
});

describe('the guard', () => {
  const click = (label: string): FastOption => ({ text: `click the "${label}" button`, do: 'click', label, token: 't' });

  it('stops before what sends, deletes or pays unless the steps name it', () => {
    expect(refusal(click('Send'), 'In the window, type "hi" into Message.')).toMatch(/don't name it/);
    expect(refusal(click('Delete draft'), 'clear the form')).toMatch(/don't name it/);
    expect(refusal(click('Send'), 'In the window, type "hi" into Message, then click Send.')).toBeUndefined();
    expect(refusal(click('Delete'), 'delete the second task')).toBeUndefined();
    expect(refusal(click('Save'), 'anything')).toBeUndefined();
    expect(refusal({ text: 'press Enter', do: 'key', key: 'enter' }, '')).toBeUndefined();
  });

  it('never presses a purchase, even one the steps name', () => {
    expect(refusal(click('Place order'), 'click Place order')).toMatch(/purchase/);
  });
});

/** Jev's answer: `pick` gets the option texts and says which, and how sure */
function jev(pick: (options: string[], state: Record<string, unknown>) => [string, number]) {
  const bodies: { url: string; auth: string; body: { model: string; state: Record<string, unknown>; questions: { next: { criteria: Record<string, string> } } } }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    bodies.push({ url, auth: (init.headers as Record<string, string>).Authorization!, body });
    const options = Object.keys(body.questions.next.criteria);
    const [choice, p] = pick(options, body.state);
    const probabilities = Object.fromEntries(options.map((o) => [o, o === choice ? p : (1 - p) / (options.length - 1)]));
    return new Response(JSON.stringify({ model: JEV_MODEL, answers: { next: { type: 'choice', choice, confidence: p, probabilities } }, usage: { input_tokens: 100 } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, bodies };
}
const status = (code: number) => (async () => new Response('{}', { status: code })) as unknown as typeof fetch;

describe('asking Jev', () => {
  const state = { goal: 'x' };
  it('sends the options as one choice and reads its pick', async () => {
    const { f, bodies } = jev((o) => [o[1]!, 0.97]);
    const pick = await askJev({ key: 'k-123', state, options: ['a', 'b'], fetch: f });
    expect(pick).toMatchObject({ choice: 'b', p: 0.97, next: { choice: 'a' } });
    expect(pick.next!.p).toBeCloseTo(0.03);
    expect(bodies[0]!.url).toBe(JEV_URL);
    expect(bodies[0]!.auth).toBe('Bearer k-123');
    expect(bodies[0]!.body.model).toBe(JEV_MODEL);
    expect(Object.keys(bodies[0]!.body.questions.next.criteria)).toEqual(['a', 'b']);
  });

  it.each([[401, 'key'], [403, 'key'], [429, 'limit'], [402, 'limit'], [500, 'answer']] as const)('turns HTTP %i into %s', async (code, kind) => {
    const e = await askJev({ key: 'secret-key', state, options: ['a'], fetch: status(code) }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(JevError);
    expect((e as JevError).kind).toBe(kind);
    expect((e as JevError).message).not.toContain('secret-key');
  });

  it('gives up on a slow answer, and on no network', async () => {
    const slow = ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))) as unknown as typeof fetch;
    expect(await askJev({ key: 'k', state, options: ['a'], fetch: slow, timeoutMs: 30 }).catch((x: JevError) => x.kind)).toBe('timeout');
    const down = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await askJev({ key: 'k', state, options: ['a'], fetch: down }).catch((x: JevError) => x.kind)).toBe('network');
  });

  it('refuses an answer that names no option', async () => {
    const { f } = jev(() => ['something else', 0.99]);
    expect(await askJev({ key: 'k', state, options: ['a', 'b'], fetch: f }).catch((x: JevError) => x.kind)).toBe('answer');
  });
});

/** A window that shows `rows`; each step can change what it shows (`after`), and nothing changes unless it does. */
function held(rows: ElementRow[], after: (a: ComputerAction, seen: WindowSeen) => ElementRow[] | null = () => null): HeldWindow & { acts: ComputerAction[] } {
  let seen: WindowSeen = { pid: 7, windowId: 9, app: 'Chrome', title: 'Bench Tasks', rows, shown: 'Tasks · 0 open' };
  let next: ElementRow[] | null = null;
  const acts: ComputerAction[] = [];
  return {
    acts,
    get seen() { return seen; },
    act: async (a) => { acts.push(a); next = after(a, seen); return { ok: true }; },
    settle: async () => {
      const changed = !!next;
      if (next) seen = { ...seen, rows: next };
      next = null;
      return { seen, changed };
    },
    look: async () => { if (next) { seen = { ...seen, rows: next }; next = null; } return seen; },
    rest: async () => seen,
    stopped: () => undefined,
    time: (_hop, run) => run(),
  };
}

describe('computer_do', () => {
  const base = [row('entry', 'New task'), row('push button', 'Add'), row('push button', 'Send')];
  const changes = (a: ComputerAction, s: WindowSeen) => s.rows.map((r) => (a.type === 'type' && a.element === r.token ? { ...r, value: a.text ?? '' } : r)).concat(a.type === 'key' ? [row('list item', 'milk')] : []);
  const o = (f: typeof fetch) => ({ key: 'k', os: 'linux', fetch: f });

  it('does each step Jev is sure of, until it says the goal is done', async () => {
    const w = held(base, changes);
    const { f, bodies } = jev((opts, st) => {
      const done = st.number_of_steps_done as number;
      const want = done === 0 ? 'type "milk" into the "New task" field' : done === 1 ? 'press Enter' : 'stop:';
      return [opts.find((x) => x.startsWith(want))!, 0.99];
    });
    const r = await fastDo(w, { goal: 'add the task "milk" to the list', values: ['milk'] }, o(f));
    expect(w.acts).toEqual([{ type: 'type', element: base[0]!.token, text: 'milk' }, { type: 'key', key: 'enter' }]);
    expect(r).toMatchObject({ ok: true, done: 2, finished: true, handBack: false });
    expect(r.text).toMatch(/did 2 steps/);
    expect(r.text).toMatch(/Done/);
    // what the window shows comes back, so the bot needn't look again; typing costs no wait for the window
    expect(r.text).toMatch(/It shows: Tasks · 0 open/);
    expect(r.steps[0]!.settleMs).toBeLessThan(20);
    expect(r.steps.map((s) => s.did)).toEqual(['type "milk" into the "New task" field', 'press Enter (submits or confirms what was typed)']);
    expect(r.steps.every((s) => s.pickMs >= 0 && s.actMs >= 0 && s.settleMs >= 0)).toBe(true);
    // what Jev reads: the goal, what was done so far, the window's text; never a picture
    expect(bodies[1]!.body.state).toEqual({ goal: 'add the task "milk" to the list', window: 'Bench Tasks', steps_already_done_in_order: ['typed "milk" into "New task"'], number_of_steps_done: 1, screen_text: 'Tasks · 0 open' });
  });

  it('hands back without acting when Jev isn\'t sure', async () => {
    const w = held(base, changes);
    const { f } = jev((opts) => [opts.find((x) => x.includes('"Add"'))!, 0.45]);
    const r = await fastDo(w, { goal: 'add milk' }, o(f));
    expect(w.acts).toEqual([]);
    expect(r).toMatchObject({ ok: true, done: 0, finished: false, handBack: true });
    expect(r.text).toMatch(/Not sure of the next step \(best guess: click the "Add" button, 45%\)/);
    expect(r.text).toMatch(/computer_batch/);
  });

  it('does written steps that name one element or key as written, with no question to Jev', async () => {
    const w = held(base, changes);
    const { f, bodies } = jev((opts) => [opts[0]!, 0.99]);
    const lines: string[] = [];
    const r = await fastDo(w, { steps: ['type "milk" into New task', 'press Enter'] }, { ...o(f), log: (l: string) => lines.push(l) });
    expect(bodies).toHaveLength(0);
    expect(w.acts).toEqual([{ type: 'type', element: base[0]!.token, text: 'milk' }, { type: 'key', key: 'enter' }]);
    expect(r).toMatchObject({ ok: true, done: 2, finished: true, handBack: false });
    expect(r.text).toMatch(/1\. type "milk" into the "New task" field \(as written\)/);
    expect(r.steps.every((x) => x.pickMs === 0)).toBe(true);
    expect(lines[0]).toMatch(/^computer_do step 1: as written, act \d+ ms, settle \d+ ms: type "milk" into the "New task" field$/);
  });

  it('clicks a link whose name is its title and its description, as the step names its title', async () => {
    const links = [row('heading', 'Privacy and safety'), row('link', 'Data sharing and personalization Control how we personalize content and collects and shares certain data.'), row('link', 'Ads preferences Manage your ads experience.')];
    const w = held(links, (_a, st) => [...st.rows, row('heading', 'Personalization')]);
    const { f, bodies } = jev((opts) => [opts[0]!, 0.99]);
    const r = await fastDo(w, { steps: ['Click Data sharing and personalization'] }, o(f));
    expect(bodies).toHaveLength(0);
    expect(w.acts).toEqual([{ type: 'click', element: links[1]!.token }]);
    expect(r).toMatchObject({ done: 1, finished: true });
  });

  it('asks Jev when a step names more than one element, and takes its pick at 0.6 when the label holds the step\'s words', async () => {
    const rows = [row('link', 'Data sharing and personalization Control how we personalize content.'), row('link', 'Data sharing with business partners'), row('push button', 'Add')];
    const pickFirst = jev((opts) => [opts.find((x) => x.includes('personalization'))!, 0.62]);
    const w = held(rows, (_a, st) => [...st.rows, row('heading', 'Next')]);
    const r = await fastDo(w, { steps: ['click Data sharing'] }, o(pickFirst.f));
    expect(pickFirst.bodies).toHaveLength(1);
    expect(w.acts).toEqual([{ type: 'click', element: rows[0]!.token }]);
    expect(r).toMatchObject({ done: 1, finished: true });
    expect(r.text).toMatch(/\(62%\)/);
    // a pick that isn't what the step names, or a pick for a goal, still needs 0.95; the hand-back is logged with Jev's top two
    const lines: string[] = [];
    const elsewhere = held(rows, (_a, st) => [...st.rows, row('heading', 'Next')]);
    const wrong = await fastDo(elsewhere, { steps: ['click Data sharing'] }, { ...o(jev((opts) => [opts.find((x) => x.includes('"Add"'))!, 0.9]).f), log: (l: string) => lines.push(l) });
    expect(elsewhere.acts).toEqual([]);
    expect(wrong.text).toMatch(/Not sure of the next step \(best guess: click the "Add" button, 90%\)/);
    expect(lines.at(-1)).toMatch(/^computer_do handed back after 0 of 1 steps: Not sure .* Step: "click Data sharing"\. Jev's top picks: click the "Add" button 90%, .+ \d+%\.$/);
    // a goal handed over whole is Jev's to drive: its pick is done at 0.5
    const goal = held(rows, (_a, st) => [...st.rows, row('heading', 'Next')]);
    await fastDo(goal, { goal: 'look at data sharing' }, o(pickFirst.f));
    expect(goal.acts).toEqual([{ type: 'click', element: rows[0]!.token }]);
  });

  it('waits for what an earlier step brings up before asking Jev about a step that names it', async () => {
    const search = [row('entry', 'Search')];
    const result = row('push button', 'Result 2 for quarterly 3');
    const w = held(search);
    let settles = 0;
    let rows = search;
    w.settle = async () => {
      // after Enter the window changes ("Searching…"), and the results show only after that
      if (++settles === 2) rows = [...search, result];
      return { seen: w.seen, changed: true };
    };
    Object.defineProperty(w, 'seen', { get: () => ({ pid: 7, windowId: 9, app: 'Chrome', title: 'Bench Tasks', rows, shown: '' }) });
    const { f, bodies } = jev((opts) => [opts[0]!, 0.99]);
    const lines: string[] = [];
    const r = await fastDo(w, { steps: ['type "quarterly 3" into Search', 'press Enter', 'click "Result 2 for quarterly 3"'] }, { ...o(f), log: (l: string) => lines.push(l) });
    expect(bodies).toHaveLength(0);
    expect(w.acts.at(-1)).toEqual({ type: 'click', element: result.token });
    expect(r).toMatchObject({ done: 3, finished: true });
    expect(lines.some((l) => /^computer_do: waited \d+ ms for "result 2 for quarterly 3" to show$/.test(l))).toBe(true);
  });

  it('waits for "Saving…" to go before it answers', async () => {
    let shown = 'Saving…';
    const w = held([row('push button', 'Submit')], () => [row('push button', 'Submit'), row('label', 'x')]);
    const seen = () => ({ pid: 7, windowId: 9, app: 'Chrome', title: 'Bench Tasks', rows: w.seen.rows, shown });
    w.rest = async () => seen();
    // a quick read keeps the old words; a full one has the new
    let looks = 0;
    w.look = async () => { if (++looks === 2) shown = 'Saved Asha'; return seen(); };
    const r = await fastDo(w, { steps: ['click Submit'] }, o(jev((opts) => [opts[0]!, 0.99]).f));
    expect(r.text).toMatch(/It shows: Saved Asha/);
  });

  it('drives a goal handed over whole for up to 25 steps, stopping when it goes in circles or nothing changes twice', async () => {
    const tabs = [row('page tab', 'One'), row('page tab', 'Two'), row('push button', 'Add')];
    let k = 0;
    const moving = held(tabs, (_a, st) => [...st.rows, row('label', `n${k++}`)]);
    const flip = jev((opts, st) => [opts.find((x) => x.includes((st.number_of_steps_done as number) % 2 ? '"Two"' : '"One"'))!, 0.55]);
    const r = await fastDo(moving, { goal: 'look through the tabs' }, o(flip.f));
    expect(moving.acts).toHaveLength(4);
    expect(r.text).toMatch(/Going in circles: "click the "One" tab" was done twice already/);
    const still = held(tabs);
    const lines: string[] = [];
    const quiet = await fastDo(still, { goal: 'look at each tab' }, { ...o(jev((opts, st) => [opts.find((x) => x.includes((st.number_of_steps_done as number) ? '"Two"' : '"One"'))!, 0.9]).f), log: (l: string) => lines.push(l) });
    expect(still.acts).toHaveLength(2);
    expect(quiet.text).toMatch(/Nothing in the window changed after the last two steps/);
    expect(lines.filter((l) => l.startsWith('computer_do step '))).toEqual([expect.stringMatching(/: click the "One" tab$/), expect.stringMatching(/: click the "Two" tab$/)]);
    expect(lines.at(-1)).toMatch(/^computer_do handed back after 2 of its steps: .* Jev's top picks: click the "Two" tab 90%, /);
  });

  it('does a goal written as steps as written', async () => {
    expect(stepsInGoal('click Privacy and safety, then click Data sharing and personalization')).toEqual(['click Privacy and safety', 'click Data sharing and personalization']);
    expect(stepsInGoal('turn off personalized ads')).toBeUndefined();
    const nav = [row('link', 'Privacy and safety'), row('link', 'Data sharing and personalization Control how we personalize content.')];
    const w = held(nav, (_a, st) => [...st.rows, row('heading', 'Next')]);
    const { f, bodies } = jev((opts) => [opts[0]!, 0.99]);
    const r = await fastDo(w, { goal: 'click Privacy and safety, then click Data sharing and personalization' }, o(f));
    expect(bodies).toHaveLength(0);
    expect(w.acts).toEqual([{ type: 'click', element: nav[0]!.token }, { type: 'click', element: nav[1]!.token }]);
    expect(r).toMatchObject({ done: 2, finished: true });
  });

  it('pastes long text on macOS and Windows, puts the clipboard back, and types into a field that took no paste', async () => {
    const long = 'A long note that would take seconds to type one key at a time.';
    const step = { steps: [`type "${long}" into Note`] };
    const kinds = (acts: ComputerAction[]) => acts.map((x) => (x.type === 'clipboard' ? `clipboard ${parseDetail(x.detail).op} ${x.text ?? ''}`.trim() : x.type === 'hotkey' ? `hotkey ${x.key}` : x.type));
    const mac = row('text field', 'Note');
    let pasted = false;
    const takes = held([mac], (x, st) => { if (x.type === 'hotkey') pasted = true; return pasted ? st.rows.map((r) => ({ ...r, value: long })) : null; });
    const act = takes.act;
    takes.act = async (x) => (x.type === 'clipboard' && parseDetail(x.detail).op === 'read' ? (await act(x), { ok: true, text: 'what the person copied' }) : act(x));
    await fastDo(takes, step, { ...o(jev((opts) => [opts[0]!, 0.99]).f), os: 'darwin' });
    expect(kinds(takes.acts)).toEqual(['clipboard read', `clipboard write ${long}`, 'click', 'hotkey cmd+v', 'clipboard write what the person copied']);
    const win = row('edit', 'Note');
    const refuses = held([win]);
    await fastDo(refuses, step, { ...o(jev((opts) => [opts[0]!, 0.99]).f), os: 'win32' });
    expect(kinds(refuses.acts)).toEqual(['clipboard read', `clipboard write ${long}`, 'click', 'hotkey ctrl+v', 'clipboard write', 'type']);
    expect(refuses.acts.at(-1)).toEqual({ type: 'type', element: win.token, text: long });
    const linux = row('entry', 'Note');
    const typed = held([linux]);
    await fastDo(typed, step, o(jev((opts) => [opts[0]!, 0.99]).f));
    expect(typed.acts).toEqual([{ type: 'type', element: linux.token, text: long }]);
  });

  it('reads the steps the bot writes', () => {
    expect(parseStep('Click Data sharing and personalization')).toEqual({ do: 'click', target: 'data sharing and personalization' });
    expect(parseStep('click the "Save" button.')).toEqual({ do: 'click', target: 'save' });
    expect(parseStep('click the Save button')).toEqual({ do: 'click', target: 'save' });
    expect(parseStep('type "ada@example.com" into the Email field')).toEqual({ do: 'type', value: 'ada@example.com', target: 'email' });
    expect(parseStep('press Enter')).toEqual({ do: 'key', key: 'enter' });
    expect(parseStep('hit the Escape key')).toEqual({ do: 'key', key: 'escape' });
    expect(parseStep('log in with the saved account')).toBeUndefined();
    expect(parseStep(undefined)).toBeUndefined();
  });

  it('finds the one element a step names: the same label, else one that starts with it, else holds it as words', () => {
    expect(phraseIn('Data sharing and personalization Control how X…', 'data sharing and personalization')).toBe('start');
    expect(phraseIn('Your Privacy settings', 'privacy')).toBe('contains');
    expect(phraseIn('Start', 'art')).toBeUndefined();
    const opts = buildOptions([
      row('push button', 'Save'), row('push button', 'Save as draft'), row('push button', 'Open'), row('push button', 'Open'),
      row('heading', 'Notifications'), row('link', 'Notifications Choose what you hear about'), row('entry', 'Email'), row('link', 'Your Privacy settings'),
    ], ['ada@example.com'], 'linux');
    const label = (s: string) => matchStep(parseStep(s)!, opts)?.text;
    expect(label('click Save')).toBe('click the "Save" button');
    expect(label('click Save as')).toBe('click the "Save as draft" button');
    expect(label('click Privacy')).toBe('click the "Your Privacy settings" link');
    expect(label('click Notifications')).toBe('click the "Notifications Choose what you hear about" link');
    expect(label('type "ada@example.com" into Email')).toBe('type "ada@example.com" into the "Email" field');
    expect(label('press Tab')).toBe('press Tab');
    // more than one, or none: Jev chooses
    expect(label('click Open')).toBeUndefined();
    expect(label('click Sa')).toBeUndefined();
    expect(label('click Delete')).toBeUndefined();
    expect(label('type "bob@example.com" into Email')).toBeUndefined();
  });

  it.each([[401, /Settings › Computer use/], [429, /rate limit/], [503, /couldn't be read/]])('falls back to the computer tools when Jev answers %i', async (code, says) => {
    const w = held(base, changes);
    const r = await fastDo(w, { goal: 'add milk' }, o(status(code)));
    expect(w.acts).toEqual([]);
    expect(r).toMatchObject({ ok: false, handBack: true, finished: false });
    expect(r.text).toMatch(says);
    expect(r.text).toMatch(/computer_batch/);
  });

  it('stops before Send when the steps don\'t name it, and presses it when they do', async () => {
    const { f } = jev((opts) => [opts.find((x) => x.includes('"Send"'))!, 0.99]);
    const w = held(base, changes);
    const r = await fastDo(w, { goal: 'add "hi" as a task', values: ['hi'] }, o(f));
    expect(w.acts).toEqual([]);
    expect(r.text).toMatch(/Stopped before "click the "Send" button"/);
    const w2 = held(base, () => [...base, row('label', 'Sent')]);
    await fastDo(w2, { steps: ['click Send'], maxSteps: 1 }, o(f));
    expect(w2.acts).toEqual([{ type: 'click', element: base[2]!.token }]);
    // a purchase goes back to the bot even when its step names it
    const shop = held([row('push button', 'Buy now')], () => [row('label', 'Bought')]);
    const buy = await fastDo(shop, { steps: ['click Buy now'] }, o(f));
    expect(shop.acts).toEqual([]);
    expect(buy.text).toMatch(/is a purchase/);
  });

  it('stops when a step changes nothing, or Jev picks the step it just did', async () => {
    const add = jev((opts) => [opts.find((x) => x.includes('"Add"'))!, 0.99]).f;
    const still = held(base);
    const r = await fastDo(still, { steps: ['click Add'] }, o(add));
    expect(still.acts).toHaveLength(1);
    expect(r.text).toMatch(/Nothing in the window changed after "click the "Add" button"/);
    let k = 0;
    const moving = held(base, (_a, s) => [...s.rows, row('label', `added ${k++}`)]);
    const again = await fastDo(moving, { goal: 'add a few tasks' }, o(add));
    expect(moving.acts).toHaveLength(1);
    expect(again.text).toMatch(/Stuck/);
  });

  it('does no more than the steps asked for at most', async () => {
    let k = 0;
    const w = held(base, (_a, s) => [...s.rows, row('push button', `Next ${k++}`)]);
    const { f } = jev((opts) => [opts.filter((x) => x.includes('"Next')).pop() ?? opts.find((x) => x.includes('"Add"'))!, 0.99]);
    const r = await fastDo(w, { goal: 'keep going', maxSteps: 3 }, o(f));
    expect(w.acts).toHaveLength(3);
    expect(r).toMatchObject({ done: 3, handBack: true });
    expect(r.text).toMatch(/most steps one call does \(3\)/);
  });

  it('stops when the person pauses or takes control', async () => {
    const w = held(base, changes);
    w.stopped = () => 'the user paused computer use';
    const { f, bodies } = jev((opts) => [opts[0]!, 0.99]);
    const r = await fastDo(w, { goal: 'add milk' }, o(f));
    expect(bodies).toHaveLength(0);
    expect(r.text).toMatch(/The user paused computer use\./);
  });
});
