import { describe, expect, it } from 'vitest';
import { batchWithFast, computerTools, fastComputerTools } from './tools';

describe('computer_batch while computer_do is offered', () => {
  it('sends clicks, typing and keys to computer_do and stops calling itself the default', () => {
    const d = batchWithFast(computerTools.computer_batch.description);
    expect(d.startsWith('computer_do is on: clicks, typing and keys in one window go to computer_do instead')).toBe(true);
    expect(d).not.toMatch(/the default for every action/);
    expect(d).toMatch(/Several steps in ONE call/);
    expect(computerTools.computer_batch.description).toMatch(/the default for every action/);
  });

  it('computer_do asks for the whole task\'s steps, the ones after a search included', () => {
    expect(fastComputerTools.computer_do.description).toMatch(/use it instead of computer_batch/);
    expect(fastComputerTools.computer_do.description).toMatch(/what only shows up after an earlier one/);
  });
});
