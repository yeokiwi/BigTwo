// The games this server can host. Adding another means writing one adapter
// module with the same shape and listing it here.

import * as bigtwo from './bigtwo.js';
import * as holdem from './holdem.js';
import { GameError } from '../errors.js';

export const GAMES = { [bigtwo.meta.id]: bigtwo, [holdem.meta.id]: holdem };
export const GAME_IDS = Object.keys(GAMES);
export const DEFAULT_GAME = bigtwo.meta.id;

export function gameModule(id) {
  const game = GAMES[id];
  if (!game) throw new GameError('That game is not available.');
  return game;
}

/** What the home screen offers, straight from each adapter's own metadata. */
export const gameCatalogue = () =>
  GAME_IDS.map((id) => ({ ...GAMES[id].meta, options: GAMES[id].configOptions() }));
