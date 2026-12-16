/**
 * The models Hey Appu can plan and check with, by the ids chat's model picker saves: the API model id each one is
 * called by, and which ones are marked Slow in the picker (a planner turn well past a second).
 */
import { APPUBOT_AI_DEFAULT_MODEL, modelDisplayName, type HeyAppuCoordinateSpace } from '@appubot/protocol';

/** Claude Code's aliases, as a picker may save them, and the model each runs */
const CLAUDE_ALIASES: Record<string, string> = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
  fable: 'claude-fable-5-1',
  default: APPUBOT_AI_DEFAULT_MODEL,
};

/** A Claude model's API id: an alias resolved, a context suffix (`[1m]`) and a cloud prefix taken off. Absent: Haiku. */
export function claudeApiModel(id: string | undefined): string {
  if (!id) return APPUBOT_AI_DEFAULT_MODEL;
  const bare = id.trim().toLowerCase().replace(/\[[^\]]*\]$/, '').replace(/^(?:[a-z]{2,4}\.)?anthropic\./, '');
  return CLAUDE_ALIASES[bare] ?? bare;
}

/**
 * An OpenCode model id (`openrouter/google/gemini-3.1-flash-lite`, `ollama/qwen3`) split into the provider it goes
 * through and the model's own id there.
 */
export function openCodeModel(id: string): { provider: string; model: string } | undefined {
  const at = id.indexOf('/');
  if (at <= 0 || at === id.length - 1) return undefined;
  return { provider: id.slice(0, at), model: id.slice(at + 1) };
}

/** Claude's bigger models take well over a second a turn: Slow. Haiku isn't. */
export function claudeSlow(apiModel: string): boolean {
  return !/^claude-haiku-/.test(apiModel);
}

/** Models that write coordinates on a 0–1000 grid over the picture rather than in its pixels. */
export function coordinateSpaceOf(model: string): HeyAppuCoordinateSpace {
  return /gemini/i.test(model) ? 'grid1000' : 'pixels';
}

/** a label for the island and the history: the model's own words, short */
export function modelLabel(model: string): string {
  if (/^claude-/.test(model)) return modelDisplayName(model);
  return model.split('/').pop()!.slice(0, 40);
}
