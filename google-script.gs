/**
 * Card game scoreboard: keeps every player's phone in step.
 * Deploy as a web app: Execute as "Me", Who has access "Anyone".
 * It stores games in this script's own properties and touches nothing else in the Google account.
 */
const MAX_SIZE = 60000;
const MAX_GAMES = 60;
const PIECE = 2500;

function doGet(e) {
  const code = cleanCode(e.parameter.code);
  if (!code) return reply({ status: 404 });
  const cached = CacheService.getScriptCache().get(code);
  const game = cached ? JSON.parse(cached) : readGame(code);
  if (!game) return reply({ status: 404 });
  if (String(game.v) === e.parameter.v) return reply({ status: 200, v: game.v });
  return reply({ status: 200, v: game.v, state: game.state });
}

function doPost(e) {
  let body;
  try {
    if (e.postData.contents.length > MAX_SIZE) return reply({ status: 400 });
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ status: 400 });
  }
  const removing = body && body.remove === true;
  if (!removing && (!body || !body.state || typeof body.state !== 'object' || !Array.isArray(body.state.hands))) return reply({ status: 400 });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return reply({ status: 503 });
  try {
    if (removing) {
      const gone = cleanCode(body.code);
      if (gone) removeGame(gone);
      return reply({ status: 200 });
    }
    if (!body.code) {
      tidy();
      const code = newCode();
      writeGame(code, { v: 1, state: body.state });
      return reply({ status: 200, code: code, v: 1 });
    }
    const code = cleanCode(body.code);
    const game = code && readGame(code);
    if (!game) return reply({ status: 404 });
    // Somebody else saved first: send back the current game rather than overwrite it.
    if (body.v !== game.v) return reply({ status: 409, v: game.v, state: game.state });
    writeGame(code, { v: game.v + 1, state: body.state });
    return reply({ status: 200, v: game.v + 1 });
  } finally {
    lock.releaseLock();
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function cleanCode(code) {
  return /^[a-z0-9]{6}$/.test(code || '') ? code : null;
}

function newCode() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const props = PropertiesService.getScriptProperties();
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += letters[Math.floor(Math.random() * letters.length)];
    if (!props.getProperty('game_' + code)) return code;
  }
}

// One property holds about 9 KB, so each game is stored in pieces.
function readGame(code) {
  const props = PropertiesService.getScriptProperties();
  const info = JSON.parse(props.getProperty('game_' + code) || 'null');
  if (!info) return null;
  let text = '';
  for (let i = 0; i < info.n; i++) text += props.getProperty('part_' + code + '_' + i);
  return { v: info.v, state: JSON.parse(text) };
}

function writeGame(code, game) {
  const props = PropertiesService.getScriptProperties();
  const old = JSON.parse(props.getProperty('game_' + code) || 'null');
  const text = JSON.stringify(game.state);
  const n = Math.ceil(text.length / PIECE);
  const all = {};
  for (let i = 0; i < n; i++) all['part_' + code + '_' + i] = text.substr(i * PIECE, PIECE);
  all['game_' + code] = JSON.stringify({ v: game.v, n: n, t: Date.now() });
  props.setProperties(all);
  for (let i = n; old && i < old.n; i++) props.deleteProperty('part_' + code + '_' + i);
  CacheService.getScriptCache().put(code, JSON.stringify(game), 21600);
}

// Makes room by removing the games that have gone longest without being played.
function tidy() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const games = Object.keys(all).filter(k => k.indexOf('game_') === 0)
    .map(k => ({ code: k.slice(5), info: JSON.parse(all[k]) }))
    .sort((a, b) => b.info.t - a.info.t);
  games.slice(MAX_GAMES - 1).forEach(g => removeGame(g.code));
}

function removeGame(code) {
  const props = PropertiesService.getScriptProperties();
  const info = JSON.parse(props.getProperty('game_' + code) || 'null');
  props.deleteProperty('game_' + code);
  for (let i = 0; info && i < info.n; i++) props.deleteProperty('part_' + code + '_' + i);
  CacheService.getScriptCache().remove(code);
}
