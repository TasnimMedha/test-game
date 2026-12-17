(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PrismEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BOARD_SIZE = 9;
  // Directions: 0 = North, 1 = East, 2 = South, 3 = West
  const DR = [-1, 0, 1, 0];
  const DC = [0, 1, 0, -1];
  const DIR_NAMES = ['N', 'E', 'S', 'W'];

  const PRESETS = {
    classic: {
      name: 'Classic',
      stones: [
        [2, 4], [6, 4],
        [4, 2], [4, 6]
      ]
    },
    crossroads: {
      name: 'Crossroads',
      stones: [
        [3, 3], [3, 5],
        [5, 3], [5, 5]
      ]
    },
    fortress: {
      name: 'Fortress',
      stones: [
        [2, 1], [6, 1],
        [2, 7], [6, 7],
        [4, 4]
      ]
    }
  };

  function createEmptyBoard() {
    const board = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      board.push(new Array(BOARD_SIZE).fill(null));
    }
    return board;
  }

  function cloneBoard(board) {
    return board.map(row => row.map(cell => (cell ? { ...cell } : null)));
  }

  function inBounds(r, c) {
    return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
  }

  /**
   * Reflect a laser traveling in `dir` off a diagonal mirror/splitter.
   * orientation 0 = '/'  (N<->E, S<->W)
   * orientation 1 = '\'  (N<->W, E<->S)
   */
  function reflectDir(dir, orientation) {
    if (orientation === 0) {
      return dir ^ 1;
    }
    return 3 - dir;
  }

  function createGameState(options = {}) {
    const mode = options.mode === '2v2' ? '2v2' : '1v1';
    const presetKey = PRESETS[options.preset] ? options.preset : 'classic';
    const turnTimerSeconds = Number(options.turnTimerSeconds) || 0;
    const previewMode = ['off', '1bounce', 'full'].includes(options.previewMode)
      ? options.previewMode
      : 'off';

    const board = createEmptyBoard();

    // Place neutral stone pillars
    for (const [r, c] of PRESETS[presetKey].stones) {
      board[r][c] = { type: 'stone', team: 'neutral', owner: null };
    }

    let players;
    if (mode === '1v1') {
      players = [
        {
          id: 'C1',
          name: 'Cyan',
          short: 'C1',
          team: 'cyan',
          emitterPos: { r: 1, c: 0 },
          reserve: { mirror: 4, splitter: 2, shield: 2 }
        },
        {
          id: 'R1',
          name: 'Crimson',
          short: 'R1',
          team: 'crimson',
          emitterPos: { r: 7, c: 8 },
          reserve: { mirror: 4, splitter: 2, shield: 2 }
        }
      ];

      board[1][0] = { type: 'emitter', team: 'cyan', owner: 'C1', dir: 1 };
      board[4][0] = { type: 'core', team: 'cyan', owner: 'C1', label: 'Cyan Core', hp: 3, maxHp: 3 };

      board[7][8] = { type: 'emitter', team: 'crimson', owner: 'R1', dir: 3 };
      board[4][8] = { type: 'core', team: 'crimson', owner: 'R1', label: 'Crimson Core', hp: 3, maxHp: 3 };
    } else {
      // 2v2 turn rotation: C1 -> R1 -> C2 -> R2
      players = [
        {
          id: 'C1',
          name: 'Cyan 1',
          short: 'C1',
          team: 'cyan',
          emitterPos: { r: 1, c: 0 },
          reserve: { mirror: 3, splitter: 1, shield: 2 }
        },
        {
          id: 'R1',
          name: 'Crimson 1',
          short: 'R1',
          team: 'crimson',
          emitterPos: { r: 7, c: 8 },
          reserve: { mirror: 3, splitter: 1, shield: 2 }
        },
        {
          id: 'C2',
          name: 'Cyan 2',
          short: 'C2',
          team: 'cyan',
          emitterPos: { r: 7, c: 0 },
          reserve: { mirror: 3, splitter: 1, shield: 2 }
        },
        {
          id: 'R2',
          name: 'Crimson 2',
          short: 'R2',
          team: 'crimson',
          emitterPos: { r: 1, c: 8 },
          reserve: { mirror: 3, splitter: 1, shield: 2 }
        }
      ];

      board[1][0] = { type: 'emitter', team: 'cyan', owner: 'C1', dir: 1 };
      board[7][0] = { type: 'emitter', team: 'cyan', owner: 'C2', dir: 1 };
      board[3][0] = { type: 'core', team: 'cyan', owner: 'C1', label: 'Alpha Core', hp: 2, maxHp: 2 };
      board[5][0] = { type: 'core', team: 'cyan', owner: 'C2', label: 'Beta Core', hp: 2, maxHp: 2 };

      board[7][8] = { type: 'emitter', team: 'crimson', owner: 'R1', dir: 3 };
      board[1][8] = { type: 'emitter', team: 'crimson', owner: 'R2', dir: 3 };
      board[5][8] = { type: 'core', team: 'crimson', owner: 'R1', label: 'Alpha Core', hp: 2, maxHp: 2 };
      board[3][8] = { type: 'core', team: 'crimson', owner: 'R2', label: 'Beta Core', hp: 2, maxHp: 2 };
    }

    return {
      mode,
      preset: presetKey,
      turnTimerSeconds,
      previewMode,
      board,
      players,
      turnIndex: 0,
      turnNumber: 1,
      winner: null, // null | 'cyan' | 'crimson' | 'draw'
      winReason: '',
      log: []
    };
  }

  function getActivePlayer(state) {
    return state.players[state.turnIndex];
  }

  function getAdjacentEmptyCells(board, r, c) {
    const cells = [];
    for (let d = 0; d < 4; d++) {
      const nr = r + DR[d];
      const nc = c + DC[d];
      if (inBounds(nr, nc) && !board[nr][nc]) {
        cells.push({ r: nr, c: nc });
      }
    }
    return cells;
  }

  function isMovablePiece(cell, playerId) {
    if (!cell || cell.owner !== playerId) return false;
    return cell.type === 'mirror' || cell.type === 'splitter' || cell.type === 'shield';
  }

  function isRotatablePiece(cell, playerId) {
    if (!cell || cell.owner !== playerId) return false;
    return (
      cell.type === 'mirror' ||
      cell.type === 'splitter' ||
      cell.type === 'shield' ||
      cell.type === 'emitter'
    );
  }

  /**
   * Trace laser beam(s) from the specified emitter on `board`.
   * Pure function: does not mutate `board`.
   */
  function traceLaser(board, emitterR, emitterC, options = {}) {
    const emitter = inBounds(emitterR, emitterC) ? board[emitterR][emitterC] : null;
    if (!emitter || emitter.type !== 'emitter') {
      return { segments: [], coreHits: [], shatteredShields: [], impacts: [] };
    }

    const maxDepth = options.maxDepth !== undefined ? options.maxDepth : Infinity;
    const segments = [];
    const impacts = [];
    const coreHitKeys = new Set();
    const coreHits = [];
    const shatteredKeys = new Set();
    const shatteredShields = [];
    const visitedRays = new Set();

    const queue = [{ r: emitterR, c: emitterC, dir: emitter.dir, depth: 0 }];
    const MAX_SEGMENTS = 160;

    while (queue.length > 0 && segments.length < MAX_SEGMENTS) {
      const ray = queue.shift();
      let r = ray.r;
      let c = ray.c;
      let dir = ray.dir;
      let depth = ray.depth;

      for (let step = 0; step < MAX_SEGMENTS; step++) {
        const nr = r + DR[dir];
        const nc = c + DC[dir];

        if (!inBounds(nr, nc)) {
          segments.push({
            fromR: r,
            fromC: c,
            toR: r + DR[dir] * 0.5,
            toC: c + DC[dir] * 0.5,
            dir,
            depth,
            impact: 'edge'
          });
          break;
        }

        const stateKey = `${nr},${nc},${dir}`;
        if (visitedRays.has(stateKey)) {
          break;
        }
        visitedRays.add(stateKey);

        const cell = board[nr][nc];

        if (!cell) {
          segments.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            dir,
            depth,
            impact: null
          });
          r = nr;
          c = nc;
          continue;
        }

        if (cell.type === 'stone' || cell.type === 'emitter' || cell.type === 'ruined-core') {
          segments.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            dir,
            depth,
            impact: 'block'
          });
          impacts.push({ r: nr, c: nc, kind: 'block' });
          break;
        }

        if (cell.type === 'core') {
          segments.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            dir,
            depth,
            impact: 'core'
          });
          const key = `${nr},${nc}`;
          if (!coreHitKeys.has(key)) {
            coreHitKeys.add(key);
            coreHits.push({ r: nr, c: nc, team: cell.team, label: cell.label });
          }
          impacts.push({ r: nr, c: nc, kind: 'core', team: cell.team });
          break;
        }

        if (cell.type === 'shield') {
          const frontHit = dir === ((cell.dir + 2) % 4);
          if (frontHit) {
            segments.push({
              fromR: r,
              fromC: c,
              toR: nr,
              toC: nc,
              dir,
              depth,
              impact: 'shield-block'
            });
            impacts.push({ r: nr, c: nc, kind: 'shield-block' });
          } else {
            segments.push({
              fromR: r,
              fromC: c,
              toR: nr,
              toC: nc,
              dir,
              depth,
              impact: 'shield-shatter'
            });
            const key = `${nr},${nc}`;
            if (!shatteredKeys.has(key)) {
              shatteredKeys.add(key);
              shatteredShields.push({ r: nr, c: nc, team: cell.team, owner: cell.owner });
            }
            impacts.push({ r: nr, c: nc, kind: 'shield-shatter' });
          }
          break;
        }

        if (cell.type === 'mirror') {
          segments.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            dir,
            depth,
            impact: 'reflect'
          });
          impacts.push({ r: nr, c: nc, kind: 'reflect' });
          if (depth + 1 > maxDepth) {
            break;
          }
          dir = reflectDir(dir, cell.orientation);
          r = nr;
          c = nc;
          depth += 1;
          continue;
        }

        if (cell.type === 'splitter') {
          segments.push({
            fromR: r,
            fromC: c,
            toR: nr,
            toC: nc,
            dir,
            depth,
            impact: 'split'
          });
          impacts.push({ r: nr, c: nc, kind: 'split' });
          if (depth + 1 > maxDepth) {
            break;
          }
          // Reflected branch
          queue.push({
            r: nr,
            c: nc,
            dir: reflectDir(dir, cell.orientation),
            depth: depth + 1
          });
          // Straight-through branch
          r = nr;
          c = nc;
          depth += 1;
          continue;
        }

        break;
      }
    }

    return { segments, coreHits, shatteredShields, impacts };
  }

  /**
   * Apply a player's turn action, fire their Emitter, update state, and advance turn.
   * action:
   *   - { type: 'place', pieceType: 'mirror'|'splitter'|'shield', r, c, orientation?, dir? }
   *   - { type: 'move', fromR, fromC, toR, toC }
   *   - { type: 'rotate', r, c, delta: 1 | -1 }
   *   - { type: 'fire' }
   */
  function executeAction(state, action) {
    if (state.winner) {
      return { ok: false, error: 'Match has already ended.' };
    }

    const player = getActivePlayer(state);
    const board = state.board;
    let actionSummary = '';

    if (action.type === 'place') {
      const { pieceType, r, c } = action;
      if (!inBounds(r, c) || board[r][c]) {
        return { ok: false, error: 'Target square is not empty.' };
      }
      if (!['mirror', 'splitter', 'shield'].includes(pieceType)) {
        return { ok: false, error: 'Invalid piece type.' };
      }
      if (!player.reserve[pieceType] || player.reserve[pieceType] <= 0) {
        return { ok: false, error: 'No pieces of that type remaining.' };
      }

      player.reserve[pieceType] -= 1;
      if (pieceType === 'shield') {
        const defaultDir = player.team === 'cyan' ? 1 : 3;
        const dir = action.dir !== undefined ? ((action.dir % 4) + 4) % 4 : defaultDir;
        board[r][c] = { type: 'shield', team: player.team, owner: player.id, dir };
      } else {
        const orientation = action.orientation ? 1 : 0;
        board[r][c] = { type: pieceType, team: player.team, owner: player.id, orientation };
      }
      actionSummary = `${player.name} placed ${pieceType} at (${r + 1},${c + 1})`;
    } else if (action.type === 'move') {
      const { fromR, fromC, toR, toC } = action;
      if (!inBounds(fromR, fromC) || !inBounds(toR, toC)) {
        return { ok: false, error: 'Coordinates out of bounds.' };
      }
      const piece = board[fromR][fromC];
      if (!isMovablePiece(piece, player.id)) {
        return { ok: false, error: 'You can only move your own pieces.' };
      }
      const dist = Math.abs(fromR - toR) + Math.abs(fromC - toC);
      if (dist !== 1 || board[toR][toC]) {
        return { ok: false, error: 'Piece must move 1 square orthogonally onto an empty square.' };
      }
      board[toR][toC] = piece;
      board[fromR][fromC] = null;
      actionSummary = `${player.name} moved ${piece.type} to (${toR + 1},${toC + 1})`;
    } else if (action.type === 'rotate') {
      const { r, c, delta } = action;
      if (!inBounds(r, c)) {
        return { ok: false, error: 'Coordinates out of bounds.' };
      }
      const piece = board[r][c];
      if (!isRotatablePiece(piece, player.id)) {
        return { ok: false, error: 'You cannot rotate that piece.' };
      }
      const step = delta === -1 ? -1 : 1;
      if (piece.type === 'mirror' || piece.type === 'splitter') {
        piece.orientation = piece.orientation === 0 ? 1 : 0;
      } else {
        piece.dir = (piece.dir + step + 4) % 4;
      }
      actionSummary = `${player.name} rotated ${piece.type} at (${r + 1},${c + 1})`;
    } else if (action.type === 'fire') {
      actionSummary = `${player.name} fired directly`;
    } else {
      return { ok: false, error: 'Unknown action.' };
    }

    // Fire the active player's emitter
    const { r: er, c: ec } = player.emitterPos;
    const laserResult = traceLaser(board, er, ec);

    // Apply shattered shields
    for (const sh of laserResult.shatteredShields) {
      board[sh.r][sh.c] = null;
    }

    // Apply Core damage
    for (const hit of laserResult.coreHits) {
      const core = board[hit.r][hit.c];
      if (core && core.type === 'core') {
        core.hp = Math.max(0, core.hp - 1);
        if (core.hp === 0) {
          core.type = 'ruined-core';
        }
      }
    }

    // Build log entry
    const events = [];
    if (laserResult.shatteredShields.length > 0) {
      events.push(`${laserResult.shatteredShields.length} shield shattered`);
    }
    if (laserResult.coreHits.length > 0) {
      events.push(laserResult.coreHits.map(h => `${h.team.toUpperCase()} Core hit!`).join(', '));
    }
    const logText = events.length > 0 ? `${actionSummary} — ${events.join('; ')}` : actionSummary;
    state.log.unshift({
      turn: state.turnNumber,
      team: player.team,
      text: logText,
      isHit: laserResult.coreHits.length > 0 || laserResult.shatteredShields.length > 0
    });
    if (state.log.length > 40) state.log.pop();

    // Check victory
    const cyanAlive = countAliveCores(board, 'cyan');
    const crimsonAlive = countAliveCores(board, 'crimson');

    if (cyanAlive === 0 && crimsonAlive === 0) {
      state.winner = 'draw';
      state.winReason = `Mutual core collapse on Turn ${state.turnNumber}!`;
    } else if (crimsonAlive === 0) {
      state.winner = 'cyan';
      state.winReason = `All Crimson Cores destroyed in ${state.turnNumber} turns.`;
    } else if (cyanAlive === 0) {
      state.winner = 'crimson';
      state.winReason = `All Cyan Cores destroyed in ${state.turnNumber} turns.`;
    } else {
      state.turnIndex = (state.turnIndex + 1) % state.players.length;
      state.turnNumber += 1;
    }

    return {
      ok: true,
      laserResult,
      firingTeam: player.team,
      actionSummary,
      winner: state.winner
    };
  }

  function countAliveCores(board, team) {
    let count = 0;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = board[r][c];
        if (cell && cell.type === 'core' && cell.team === team && cell.hp > 0) {
          count++;
        }
      }
    }
    return count;
  }

  function getTeamCores(board, team) {
    const cores = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = board[r][c];
        if (cell && (cell.type === 'core' || cell.type === 'ruined-core') && cell.team === team) {
          cores.push({ r, c, ...cell });
        }
      }
    }
    return cores;
  }

  return {
    BOARD_SIZE,
    DR,
    DC,
    DIR_NAMES,
    PRESETS,
    createGameState,
    cloneBoard,
    inBounds,
    reflectDir,
    getActivePlayer,
    getAdjacentEmptyCells,
    isMovablePiece,
    isRotatablePiece,
    traceLaser,
    executeAction,
    countAliveCores,
    getTeamCores
  };
});
