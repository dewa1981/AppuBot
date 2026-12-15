import { describe, expect, it } from 'vitest';
import { batchWithFast, computerTools, fastComputerTools } from './tools';

describe('computer_batch while computer_do is offered', () => {
  it('sends work in one window to computer_do and stops calling itself the default', () => {
    const d = batchWithFast(computerTools.computer_batch.description);
    expect(d.startsWith('computer_do is on: work in one app window goes to computer_do instead, the user\'s whole goal in one call')).toBe(true);
    expect(d).not.toMatch(/the default for every action/);
    expect(d).toMatch(/Several steps in ONE call/);
    expect(computerTools.computer_batch.description).toMatch(/the default for every action/);
  });

  it('computer_do asks for the user\'s whole goal for the window, in one call, with no look first', () => {
    expect(fastComputerTools.computer_do.description).toMatch(/Hands the work in ONE app window over whole/);
    expect(fastComputerTools.computer_do.description).toMatch(/Call it once per window, straight away, instead of planning clicks or calling computer_batch/);
    expect(fastComputerTools.computer_do.description).toMatch(/no look first/);
  });
});
