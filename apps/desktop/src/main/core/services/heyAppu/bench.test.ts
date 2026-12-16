import net from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface Scenario { scenario: string; first: { p50: number }; done: { p50: number }; budgetMs: number; lines: string[] }
type RunBench = (label: string, options: Record<string, number>) => Promise<{ scenarios: Scenario[]; parts: Record<string, string> }>;

const bench = join(__dirname, '../../../../../bench/heyappu/run.mts');

describe('the Hey Appu bench', () => {
  afterEach(() => vi.restoreAllMocks());

  it('runs offline: no network, and every request ends where it should', async () => {
    const reached: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => { reached.push(String(url)); throw new Error('offline'); });
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket) { reached.push('socket'); throw new Error('offline'); });
    const { runBench } = (await import(pathToFileURL(bench).href)) as { runBench: RunBench };
    const result = await runBench('test', { runs: 2, scale: 0.05 });
    expect(reached).toEqual([]);
    const by = Object.fromEntries(result.scenarios.map((s) => [s.scenario, s]));
    expect(by.scroll!.lines).toEqual(['scroll']);
    expect(by.search!.lines).toEqual(['elPress', 'elType', 'press']);
    expect(by.answer!.lines).toEqual(['say']);
    for (const s of result.scenarios) {
      expect(Number.isFinite(s.first.p50)).toBe(true);
      expect(s.done.p50).toBeGreaterThanOrEqual(s.first.p50);
    }
    // the planned requests wait for the model's first line; the instant one doesn't
    expect(by.search!.first.p50).toBeGreaterThan(by.scroll!.first.p50);
  });
});
