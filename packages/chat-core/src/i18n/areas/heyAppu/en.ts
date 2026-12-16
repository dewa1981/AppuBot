/**
 * Hey Appu, the notch's voice and screen mode: the island's session (its steps, the confirm pill, the answer), the ask
 * box and its modes, and where the voice and the screen go. The English source: every other language in this folder
 * translates it, and i18n.test.ts checks each has every key with the same {parameters}.
 */
export const en = {
  'heyAppu.ask': 'Ask Appu',
  'heyAppu.talk': 'Talk',
  'heyAppu.stop': 'Stop',
  'heyAppu.insert': 'Insert',
  'heyAppu.answer': 'Answer',
  'heyAppu.listening': 'Listening',
  'heyAppu.thinking': 'Thinking',
  'heyAppu.mode': 'Mode',
  'heyAppu.mode.background': 'Background',
  'heyAppu.mode.drive': 'Drive',
  'heyAppu.mode.guide': 'Guide',
  'heyAppu.mode.dryRun': 'Dry run',
  'heyAppu.paused.tookOver': 'You took over',
  'heyAppu.paused.framesHeld': 'Password field on screen',
  'heyAppu.paused.busy': 'Computer in use',
  'heyAppu.paused.busyBy': '{name} is using the computer',
  'heyAppu.handedOff': 'Sent to {name}',
  'heyAppu.voiceLocal': 'On this device',
  'heyAppu.screenTo': 'Screen → {company}',
  'heyAppu.result.done': 'Done',
  'heyAppu.result.handedOff': 'Sent to a bot',
  'heyAppu.result.stopped': 'Stopped',
  'heyAppu.result.denied': 'Not allowed',
  'heyAppu.result.stuck': 'Stuck',
  'heyAppu.result.turnLimit': 'Ran out of steps',
  'heyAppu.result.timeLimit': 'Ran out of time',
  'heyAppu.result.unverified': 'Couldn’t confirm it worked',
  'heyAppu.result.unreadable': 'Try another model',
  'heyAppu.result.held': 'Screen stayed hidden',
  'heyAppu.result.busy': 'Computer in use',
  'heyAppu.result.modelFailed': 'The model didn’t answer',
  'heyAppu.result.failed': 'Something went wrong',
} as const;
