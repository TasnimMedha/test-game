const assert = require('node:assert/strict');
const E = require('../engine.js');

function testMirrorReflections() {
  assert.equal(E.reflectDir(1, 0), 0); // E -> '/' -> N
  assert.equal(E.reflectDir(0, 0), 1); // N -> '/' -> E
  assert.equal(E.reflectDir(3, 0), 2); // W -> '/' -> S
  assert.equal(E.reflectDir(2, 0), 3); // S -> '/' -> W

  assert.equal(E.reflectDir(1, 1), 2); // E -> '\' -> S
  assert.equal(E.reflectDir(2, 1), 1); // S -> '\' -> E
  assert.equal(E.reflectDir(3, 1), 0); // W -> '\' -> N
  assert.equal(E.reflectDir(0, 1), 3); // N -> '\' -> W
}

function testShieldBlockAndFlankShatter() {
  const state = E.createGameState({ mode: '1v1', preset: 'classic' });
  // Cyan emitter is at (1, 0) facing E (dir=1).
  // Place a shield facing W (dir=3) at (1, 3): beam moving E hits armored front -> blocked!
  state.board[1][3] = { type: 'shield', team: 'crimson', owner: 'R1', dir: 3 };
  const blocked = E.traceLaser(state.board, 1, 0);
  assert.equal(blocked.shatteredShields.length, 0);
  assert.equal(blocked.impacts.some(i => i.kind === 'shield-block'), true);

  // Rotate shield to face N (dir=0): beam moving E hits unarmored side -> shatters!
  state.board[1][3].dir = 0;
  const flanked = E.traceLaser(state.board, 1, 0);
  assert.equal(flanked.shatteredShields.length, 1);
  assert.deepEqual(flanked.shatteredShields[0], { r: 1, c: 3, team: 'crimson', owner: 'R1' });
}

function testSplitterAndInfiniteLoopSafety() {
  const state = E.createGameState({ mode: '1v1', preset: 'classic' });
  // Clear neutral stones for loop test
  for (let r = 0; r < E.BOARD_SIZE; r++) {
    for (let c = 0; c < E.BOARD_SIZE; c++) {
      if (state.board[r][c]?.type === 'stone') state.board[r][c] = null;
    }
  }
  // Cyan emitter at (1,0) shoots E -> splitter '\' (1) at (1,5) splits E and S ->
  // mirrors create a loop (1,5)->(3,5)->(3,2)->(1,2)->(1,5)
  state.board[1][5] = { type: 'splitter', team: 'cyan', owner: 'C1', orientation: 1 };
  state.board[3][5] = { type: 'mirror', team: 'cyan', owner: 'C1', orientation: 0 }; // S -> W
  state.board[3][2] = { type: 'mirror', team: 'cyan', owner: 'C1', orientation: 1 }; // W -> N
  state.board[1][2] = { type: 'mirror', team: 'cyan', owner: 'C1', orientation: 0 }; // N -> E

  const res = E.traceLaser(state.board, 1, 0);
  assert.ok(res.segments.length > 0 && res.segments.length <= 160);
}

function test1v1TurnAndWinCondition() {
  const state = E.createGameState({ mode: '1v1', preset: 'classic' });
  // Set Crimson core at (4,8) to 1 HP and line up a bounce from Cyan emitter (1,0) -> (1,7) '\' -> (4,7) '\' -> (4,8)
  state.board[4][8].hp = 1;
  state.board[1][7] = { type: 'mirror', team: 'cyan', owner: 'C1', orientation: 1 };
  const result = E.executeAction(state, {
    type: 'place',
    pieceType: 'mirror',
    r: 4,
    c: 7,
    orientation: 1
  });
  assert.equal(result.ok, true);
  assert.equal(result.winner, 'cyan');
  assert.equal(state.board[4][8].type, 'ruined-core');
}

function test2v2TurnRotation() {
  const state = E.createGameState({ mode: '2v2', preset: 'crossroads' });
  assert.equal(E.getActivePlayer(state).id, 'C1');
  E.executeAction(state, { type: 'fire' });
  assert.equal(E.getActivePlayer(state).id, 'R1');
  E.executeAction(state, { type: 'fire' });
  assert.equal(E.getActivePlayer(state).id, 'C2');
  E.executeAction(state, { type: 'fire' });
  assert.equal(E.getActivePlayer(state).id, 'R2');
  E.executeAction(state, { type: 'fire' });
  assert.equal(E.getActivePlayer(state).id, 'C1');
}

testMirrorReflections();
testShieldBlockAndFlankShatter();
testSplitterAndInfiniteLoopSafety();
test1v1TurnAndWinCondition();
test2v2TurnRotation();
console.log('All PrismEngine tests passed.');
