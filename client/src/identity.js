// A stable per-browser player id so a refresh or a dropped connection reclaims
// the same seat instead of creating a ghost player.

const ID_KEY = 'bigtwo.playerId';
const NAME_KEY = 'bigtwo.playerName';

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing or blocked storage: the id simply lasts for this tab.
  }
}

function randomId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `p-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

let cachedId = null;

export function getPlayerId() {
  if (cachedId) return cachedId;
  cachedId = readStorage(ID_KEY) || randomId();
  writeStorage(ID_KEY, cachedId);
  return cachedId;
}

export const getPlayerName = () => readStorage(NAME_KEY) || '';
export const setPlayerName = (name) => writeStorage(NAME_KEY, name);
