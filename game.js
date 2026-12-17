(function () {
  'use strict';

  const E = window.PrismEngine;
  const CELL = 70;
  const LOGICAL_SIZE = E.BOARD_SIZE * CELL; // 630

  // --- Web Audio Synth ---
  const SoundFX = {
    enabled: true,
    ctx: null,
    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    tone(freq, duration, type = 'sine', gainVal = 0.08, endFreq = null) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    },
    place() {
      this.tone(420, 0.08, 'triangle', 0.07, 560);
    },
    rotate() {
      this.tone(540, 0.06, 'sine', 0.05, 660);
    },
    laser() {
      this.tone(720, 0.18, 'sawtooth', 0.05, 220);
    },
    shieldBlock() {
      this.tone(280, 0.12, 'square', 0.05, 190);
    },
    shatter() {
      this.tone(360, 0.22, 'sawtooth', 0.09, 90);
    },
    coreHit() {
      this.tone(180, 0.28, 'sawtooth', 0.12, 65);
      setTimeout(() => this.tone(120, 0.25, 'triangle', 0.1, 55), 50);
    },
    victory() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        setTimeout(() => this.tone(f, 0.28, 'triangle', 0.08), idx * 90);
      });
    }
  };

  // --- Match Config & UI State ---
  const setupConfig = {
    mode: '1v1',
    preset: 'classic',
    timer: 0,
    preview: 'off'
  };

  let gameState = E.createGameState({
    mode: setupConfig.mode,
    preset: setupConfig.preset,
    turnTimerSeconds: setupConfig.timer,
    previewMode: setupConfig.preview
  });

  // Selection state
  let selectedReserveType = null; // 'mirror' | 'splitter' | 'shield' | null
  let placeOrientation = 0; // 0 or 1 for mirror/splitter
  let placeShieldDir = 1; // 0..3 for shield
  let selectedBoardPos = null; // { r, c }
  let hoverCell = null; // { r, c } | null

  // Animation & timer state
  let isAnimating = false;
  let laserAnim = null; // { segments, impacts, coreHits, shatteredShields, team, startTime, duration }
  let timerInterval = null;
  let timeRemaining = 0;

  // --- DOM Elements ---
  const canvas = document.getElementById('boardCanvas');
  const ctx = canvas.getContext('2d');

  const setupScreen = document.getElementById('setupScreen');
  const rulesModal = document.getElementById('rulesModal');
  const victoryModal = document.getElementById('victoryModal');

  const modeBadge = document.getElementById('modeBadge');
  const previewLabel = document.getElementById('previewLabel');
  const soundLabel = document.getElementById('soundLabel');

  const cyanCoresStatus = document.getElementById('cyanCoresStatus');
  const crimsonCoresStatus = document.getElementById('crimsonCoresStatus');
  const cyanPlayersEl = document.getElementById('cyanPlayers');
  const crimsonPlayersEl = document.getElementById('crimsonPlayers');
  const turnLogEl = document.getElementById('turnLog');

  const turnIndicator = document.getElementById('turnIndicator');
  const turnPlayerName = document.getElementById('turnPlayerName');
  const turnSubText = document.getElementById('turnSubText');
  const roundPill = document.getElementById('roundPill');
  const timerPill = document.getElementById('timerPill');

  const actionHint = document.getElementById('actionHint');
  const btnRotateCCW = document.getElementById('btnRotateCCW');
  const btnRotateCW = document.getElementById('btnRotateCW');
  const btnCancelSelection = document.getElementById('btnCancelSelection');
  const btnFireOnly = document.getElementById('btnFireOnly');

  const victoryBadge = document.getElementById('victoryBadge');
  const victoryTitle = document.getElementById('victoryTitle');
  const victoryReason = document.getElementById('victoryReason');

  // --- Setup & Canvas Scaling ---
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_SIZE * dpr;
    canvas.height = LOGICAL_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function getCellFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * LOGICAL_SIZE;
    const y = ((ev.clientY - rect.top) / rect.height) * LOGICAL_SIZE;
    const c = Math.floor(x / CELL);
    const r = Math.floor(y / CELL);
    if (!E.inBounds(r, c)) return null;
    return { r, c };
  }

  // --- Match Lifecycle ---
  function startNewMatch() {
    clearSelection();
    stopTimer();
    isAnimating = false;
    laserAnim = null;

    gameState = E.createGameState({
      mode: setupConfig.mode,
      preset: setupConfig.preset,
      turnTimerSeconds: setupConfig.timer,
      previewMode: setupConfig.preview
    });

    placeShieldDir = 1;
    placeOrientation = 0;

    setupScreen.classList.add('hidden');
    victoryModal.classList.add('hidden');
    updateAllUI();
    startTurnTimer();
    requestRender();
  }

  function clearSelection() {
    selectedReserveType = null;
    selectedBoardPos = null;
    updateActionBar();
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTurnTimer() {
    stopTimer();
    if (!gameState.turnTimerSeconds || gameState.winner) {
      timerPill.classList.add('hidden');
      return;
    }
    timeRemaining = gameState.turnTimerSeconds;
    renderTimerPill();
    timerPill.classList.remove('hidden');

    timerInterval = setInterval(() => {
      if (
        isAnimating ||
        gameState.winner ||
        !setupScreen.classList.contains('hidden') ||
        !rulesModal.classList.contains('hidden')
      ) {
        return;
      }
      timeRemaining -= 1;
      renderTimerPill();
      if (timeRemaining <= 0) {
        stopTimer();
        clearSelection();
        performAction({ type: 'fire' });
      }
    }, 1000);
  }

  function renderTimerPill() {
    timerPill.textContent = `${Math.max(0, timeRemaining)}s`;
    if (timeRemaining <= 5) {
      timerPill.classList.add('urgent');
    } else {
      timerPill.classList.remove('urgent');
    }
  }

  function performAction(action) {
    if (isAnimating || gameState.winner) return;

    const result = E.executeAction(gameState, action);
    if (!result.ok) return;

    clearSelection();
    stopTimer();

    if (action.type === 'place' || action.type === 'move') SoundFX.place();
    if (action.type === 'rotate') SoundFX.rotate();

    // Play laser animation
    isAnimating = true;
    SoundFX.laser();

    const { laserResult } = result;
    if (laserResult.coreHits.length > 0) {
      setTimeout(() => SoundFX.coreHit(), 180);
    } else if (laserResult.shatteredShields.length > 0) {
      setTimeout(() => SoundFX.shatter(), 150);
    } else if (laserResult.impacts.some(i => i.kind === 'shield-block')) {
      setTimeout(() => SoundFX.shieldBlock(), 140);
    }

    laserAnim = {
      segments: laserResult.segments,
      impacts: laserResult.impacts,
      coreHits: laserResult.coreHits,
      shatteredShields: laserResult.shatteredShields,
      team: result.firingTeam,
      startTime: performance.now(),
      duration: 540
    };

    updateAllUI();
    requestAnimationLoop();
  }

  function finishLaserAnimation() {
    isAnimating = false;
    laserAnim = null;

    if (gameState.winner) {
      stopTimer();
      SoundFX.victory();
      showVictoryModal();
    } else {
      const active = E.getActivePlayer(gameState);
      placeShieldDir = active.team === 'cyan' ? 1 : 3;
      startTurnTimer();
    }
    updateAllUI();
    requestRender();
  }

  function showVictoryModal() {
    victoryBadge.className = 'victory-badge';
    if (gameState.winner === 'crimson') {
      victoryBadge.classList.add('crimson');
      victoryTitle.textContent = 'Team Crimson Wins!';
      victoryBadge.textContent = 'CRIMSON VICTORY';
    } else if (gameState.winner === 'cyan') {
      victoryTitle.textContent = 'Team Cyan Wins!';
      victoryBadge.textContent = 'CYAN VICTORY';
    } else {
      victoryTitle.textContent = 'Mutual Destruction!';
      victoryBadge.textContent = 'DRAW';
    }
    victoryReason.textContent = gameState.winReason;
    victoryModal.classList.remove('hidden');
  }

  // --- UI Rendering ---
  function updateAllUI() {
    const active = E.getActivePlayer(gameState);

    modeBadge.textContent = gameState.mode.toUpperCase();
    previewLabel.textContent =
      gameState.previewMode === 'off'
        ? 'Off'
        : gameState.previewMode === '1bounce'
        ? '1-Bounce'
        : 'Full';

    // Turn banner
    turnPlayerName.textContent = gameState.winner
      ? 'Match Complete'
      : `${active.name}'s Turn`;
    turnIndicator.className = 'turn-indicator' + (active.team === 'crimson' ? ' crimson' : '');
    roundPill.textContent = `Turn ${gameState.turnNumber}`;

    if (gameState.mode === '2v2' && !gameState.winner) {
      turnSubText.textContent = 'Team Mode: Coordinate angles on the board, then your Emitter fires.';
    } else if (!gameState.winner) {
      turnSubText.textContent = 'Place, move, or rotate a piece — then your Emitter fires!';
    }

    renderTeamCores(cyanCoresStatus, 'cyan');
    renderTeamCores(crimsonCoresStatus, 'crimson');
    renderPlayers('cyan', cyanPlayersEl);
    renderPlayers('crimson', crimsonPlayersEl);
    renderTurnLog();
    updateActionBar();
  }

  function renderTeamCores(container, team) {
    const cores = E.getTeamCores(gameState.board, team);
    container.innerHTML = '';
    for (const core of cores) {
      const chip = document.createElement('div');
      chip.className = 'core-chip';

      const name = document.createElement('span');
      name.textContent = core.label || 'Core';
      chip.appendChild(name);

      const pips = document.createElement('div');
      pips.className = 'core-pips';
      for (let i = 0; i < core.maxHp; i++) {
        const pip = document.createElement('span');
        pip.className = 'pip';
        if (i < core.hp) {
          pip.classList.add(team === 'cyan' ? 'alive-cyan' : 'alive-crimson');
        }
        pips.appendChild(pip);
      }
      chip.appendChild(pips);
      container.appendChild(chip);
    }
  }

  function renderPlayers(team, container) {
    const active = E.getActivePlayer(gameState);
    const teamPlayers = gameState.players.filter(p => p.team === team);
    container.innerHTML = '';

    for (const p of teamPlayers) {
      const isActive = !gameState.winner && p.id === active.id && !isAnimating;
      const card = document.createElement('div');
      card.className = 'player-card';
      if (p.id === active.id && !gameState.winner) {
        card.classList.add(team === 'cyan' ? 'active-cyan' : 'active-crimson');
      }

      const head = document.createElement('div');
      head.className = 'player-card-head';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'player-name';
      nameWrap.innerHTML = `<span class="player-tag">${p.short}</span><span>${p.name}</span>`;
      head.appendChild(nameWrap);

      if (p.id === active.id && !gameState.winner) {
        const badge = document.createElement('span');
        badge.className = 'turn-badge';
        badge.textContent = 'Active';
        head.appendChild(badge);
      }
      card.appendChild(head);

      const reserveGrid = document.createElement('div');
      reserveGrid.className = 'reserve-grid';

      const items = [
        { type: 'mirror', label: 'Mirror', glyph: placeOrientation === 0 ? '/' : '\\' },
        { type: 'splitter', label: 'Splitter', glyph: placeOrientation === 0 ? '⟋' : '⟍' },
        { type: 'shield', label: 'Shield', glyph: ['▲', '▶', '▼', '◀'][placeShieldDir] }
      ];

      for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'reserve-btn';
        const count = p.reserve[item.type] || 0;
        const canSelect = isActive && count > 0;
        btn.disabled = !canSelect;

        if (isActive && selectedReserveType === item.type) {
          btn.classList.add('selected');
        }

        btn.innerHTML = `
          <span class="reserve-icon">${item.glyph}</span>
          <span>${item.label}</span>
          <span class="reserve-count">&times;${count}</span>
        `;

        btn.addEventListener('click', () => {
          if (!canSelect) return;
          if (selectedReserveType === item.type) {
            // Clicking selected reserve button rotates placement orientation
            rotatePlacementPreview(1);
          } else {
            selectedBoardPos = null;
            selectedReserveType = item.type;
          }
          updateAllUI();
          requestRender();
        });

        reserveGrid.appendChild(btn);
      }

      card.appendChild(reserveGrid);
      container.appendChild(card);
    }
  }

  function renderTurnLog() {
    turnLogEl.innerHTML = '';
    if (gameState.log.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'Match started. Plan your first bounce!';
      turnLogEl.appendChild(li);
      return;
    }
    for (const entry of gameState.log.slice(0, 14)) {
      const li = document.createElement('li');
      if (entry.isHit) li.className = 'log-hit';
      li.textContent = `T${entry.turn}: ${entry.text}`;
      turnLogEl.appendChild(li);
    }
  }

  function updateActionBar() {
    const active = E.getActivePlayer(gameState);
    const busy = isAnimating || Boolean(gameState.winner);

    btnRotateCCW.classList.add('hidden');
    btnRotateCW.classList.add('hidden');
    btnCancelSelection.classList.add('hidden');
    btnFireOnly.disabled = busy;

    if (busy) {
      actionHint.textContent = gameState.winner
        ? 'Match complete.'
        : 'Firing laser beam...';
      return;
    }

    if (selectedReserveType) {
      actionHint.textContent = `Placing ${selectedReserveType}: click any empty square (press R to rotate angle).`;
      btnRotateCCW.classList.remove('hidden');
      btnRotateCW.classList.remove('hidden');
      btnCancelSelection.classList.remove('hidden');
      return;
    }

    if (selectedBoardPos) {
      const cell = gameState.board[selectedBoardPos.r][selectedBoardPos.c];
      if (cell && cell.owner === active.id) {
        const canMove = E.isMovablePiece(cell, active.id);
        actionHint.textContent = canMove
          ? `Selected ${cell.type}: click a highlighted neighbor to move, or rotate 90°.`
          : `Selected Emitter: rotate 90° to re-aim before firing.`;
        btnRotateCCW.classList.remove('hidden');
        btnRotateCW.classList.remove('hidden');
        btnCancelSelection.classList.remove('hidden');
        return;
      }
    }

    actionHint.textContent =
      'Select a reserve piece to place, or click one of your pieces on the board.';
  }

  function rotatePlacementPreview(delta) {
    if (selectedReserveType === 'shield') {
      placeShieldDir = (placeShieldDir + delta + 4) % 4;
    } else {
      placeOrientation = placeOrientation === 0 ? 1 : 0;
    }
    SoundFX.rotate();
  }

  // --- Board Interactions ---
  canvas.addEventListener('mousemove', ev => {
    const cell = getCellFromEvent(ev);
    const changed =
      (cell === null) !== (hoverCell === null) ||
      (cell && hoverCell && (cell.r !== hoverCell.r || cell.c !== hoverCell.c));
    hoverCell = cell;
    if (changed && !isAnimating) {
      requestRender();
    }
  });

  canvas.addEventListener('mouseleave', () => {
    hoverCell = null;
    if (!isAnimating) requestRender();
  });

  canvas.addEventListener('contextmenu', ev => {
    ev.preventDefault();
    if (isAnimating || gameState.winner) return;

    if (selectedReserveType) {
      rotatePlacementPreview(1);
      updateAllUI();
      requestRender();
      return;
    }

    const pos = getCellFromEvent(ev);
    if (!pos) return;
    const active = E.getActivePlayer(gameState);
    const cell = gameState.board[pos.r][pos.c];
    if (E.isRotatablePiece(cell, active.id)) {
      performAction({ type: 'rotate', r: pos.r, c: pos.c, delta: 1 });
    }
  });

  canvas.addEventListener('click', ev => {
    if (isAnimating || gameState.winner) return;
    const pos = getCellFromEvent(ev);
    if (!pos) return;

    const active = E.getActivePlayer(gameState);
    const clickedCell = gameState.board[pos.r][pos.c];

    // 1. Placing from reserve
    if (selectedReserveType) {
      if (!clickedCell) {
        performAction({
          type: 'place',
          pieceType: selectedReserveType,
          r: pos.r,
          c: pos.c,
          orientation: placeOrientation,
          dir: placeShieldDir
        });
        return;
      }
      // Clicking own piece switches to board selection
      if (clickedCell.owner === active.id && E.isRotatablePiece(clickedCell, active.id)) {
        selectedReserveType = null;
        selectedBoardPos = pos;
        updateAllUI();
        requestRender();
        return;
      }
      clearSelection();
      requestRender();
      return;
    }

    // 2. Moving a selected piece onto adjacent empty square
    if (selectedBoardPos) {
      if (pos.r === selectedBoardPos.r && pos.c === selectedBoardPos.c) {
        clearSelection();
        requestRender();
        return;
      }
      const selectedPiece = gameState.board[selectedBoardPos.r][selectedBoardPos.c];
      if (
        E.isMovablePiece(selectedPiece, active.id) &&
        !clickedCell &&
        Math.abs(pos.r - selectedBoardPos.r) + Math.abs(pos.c - selectedBoardPos.c) === 1
      ) {
        performAction({
          type: 'move',
          fromR: selectedBoardPos.r,
          fromC: selectedBoardPos.c,
          toR: pos.r,
          toC: pos.c
        });
        return;
      }
    }

    // 3. Selecting own piece on the board
    if (clickedCell && clickedCell.owner === active.id && E.isRotatablePiece(clickedCell, active.id)) {
      selectedReserveType = null;
      selectedBoardPos = pos;
      updateActionBar();
      requestRender();
      return;
    }

    clearSelection();
    requestRender();
  });

  // --- Action Buttons & Shortcuts ---
  btnRotateCCW.addEventListener('click', () => handleRotateAction(-1));
  btnRotateCW.addEventListener('click', () => handleRotateAction(1));
  btnCancelSelection.addEventListener('click', () => {
    clearSelection();
    requestRender();
  });
  btnFireOnly.addEventListener('click', () => performAction({ type: 'fire' }));

  function handleRotateAction(delta) {
    if (isAnimating || gameState.winner) return;
    if (selectedReserveType) {
      rotatePlacementPreview(delta);
      updateAllUI();
      requestRender();
    } else if (selectedBoardPos) {
      performAction({
        type: 'rotate',
        r: selectedBoardPos.r,
        c: selectedBoardPos.c,
        delta
      });
    }
  }

  window.addEventListener('keydown', ev => {
    if (!setupScreen.classList.contains('hidden') || !rulesModal.classList.contains('hidden')) {
      if (ev.key === 'Escape') {
        rulesModal.classList.add('hidden');
      }
      return;
    }
    if (ev.key === 'r' || ev.key === 'R') {
      handleRotateAction(1);
    } else if (ev.key === 'q' || ev.key === 'Q') {
      handleRotateAction(-1);
    } else if (ev.key === 'Escape') {
      clearSelection();
      requestRender();
    } else if (ev.code === 'Space') {
      ev.preventDefault();
      performAction({ type: 'fire' });
    }
  });

  // --- Topbar & Modal Wiring ---
  document.querySelectorAll('.segmented').forEach(group => {
    const setting = group.dataset.setting;
    group.querySelectorAll('.seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const val = btn.dataset.value;
        setupConfig[setting] = setting === 'timer' ? Number(val) : val;
      });
    });
  });

  document.getElementById('btnStartMatch').addEventListener('click', startNewMatch);
  document.getElementById('btnRematch').addEventListener('click', startNewMatch);
  document.getElementById('btnVictorySetup').addEventListener('click', () => {
    victoryModal.classList.add('hidden');
    setupScreen.classList.remove('hidden');
  });
  document.getElementById('btnNewMatch').addEventListener('click', () => {
    setupScreen.classList.remove('hidden');
  });

  document.getElementById('btnRules').addEventListener('click', () => {
    rulesModal.classList.remove('hidden');
  });
  document.getElementById('btnSetupRules').addEventListener('click', () => {
    rulesModal.classList.remove('hidden');
  });
  document.getElementById('btnCloseRules').addEventListener('click', () => {
    rulesModal.classList.add('hidden');
  });

  document.getElementById('btnPreviewToggle').addEventListener('click', () => {
    const order = ['off', '1bounce', 'full'];
    const idx = (order.indexOf(gameState.previewMode) + 1) % order.length;
    gameState.previewMode = order[idx];
    setupConfig.preview = order[idx];
    updateAllUI();
    requestRender();
  });

  document.getElementById('btnSound').addEventListener('click', () => {
    SoundFX.enabled = !SoundFX.enabled;
    soundLabel.textContent = SoundFX.enabled ? 'On' : 'Off';
  });

  // --- Canvas Rendering ---
  function teamColor(team, bright = false) {
    if (team === 'cyan') return bright ? '#67e8f9' : '#22d3ee';
    if (team === 'crimson') return bright ? '#fda4af' : '#fb7185';
    return '#94a3b8';
  }

  function requestRender() {
    renderBoard(performance.now());
  }

  function requestAnimationLoop() {
    function frame(now) {
      renderBoard(now);
      if (laserAnim) {
        const elapsed = now - laserAnim.startTime;
        if (elapsed >= laserAnim.duration) {
          finishLaserAnimation();
        } else {
          requestAnimationFrame(frame);
        }
      }
    }
    requestAnimationFrame(frame);
  }

  function renderBoard(now) {
    ctx.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

    // 1. Grid cells
    for (let r = 0; r < E.BOARD_SIZE; r++) {
      for (let c = 0; c < E.BOARD_SIZE; c++) {
        const x = c * CELL;
        const y = r * CELL;
        const alt = (r + c) % 2 === 0;
        ctx.fillStyle = alt ? '#0d1526' : '#101a2e';
        ctx.fillRect(x, y, CELL, CELL);

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
      }
    }

    const active = E.getActivePlayer(gameState);

    // 2. Valid move / place highlights
    if (!isAnimating && !gameState.winner) {
      if (selectedReserveType && hoverCell && !gameState.board[hoverCell.r][hoverCell.c]) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.12)';
        ctx.fillRect(hoverCell.c * CELL + 2, hoverCell.r * CELL + 2, CELL - 4, CELL - 4);
      }

      if (selectedBoardPos) {
        const sx = selectedBoardPos.c * CELL;
        const sy = selectedBoardPos.r * CELL;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(sx + 3, sy + 3, CELL - 6, CELL - 6);

        const piece = gameState.board[selectedBoardPos.r][selectedBoardPos.c];
        if (E.isMovablePiece(piece, active.id)) {
          const neighbors = E.getAdjacentEmptyCells(
            gameState.board,
            selectedBoardPos.r,
            selectedBoardPos.c
          );
          for (const n of neighbors) {
            const nx = n.c * CELL;
            const ny = n.r * CELL;
            ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
            ctx.fillRect(nx + 4, ny + 4, CELL - 8, CELL - 8);
            ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(nx + 4, ny + 4, CELL - 8, CELL - 8);
          }
        }
      }
    }

    // 3. Preview laser (when assist is enabled)
    if (!isAnimating && !gameState.winner && gameState.previewMode !== 'off') {
      const previewBoard = E.cloneBoard(gameState.board);
      if (selectedReserveType && hoverCell && !previewBoard[hoverCell.r][hoverCell.c]) {
        previewBoard[hoverCell.r][hoverCell.c] =
          selectedReserveType === 'shield'
            ? { type: 'shield', team: active.team, owner: active.id, dir: placeShieldDir }
            : {
                type: selectedReserveType,
                team: active.team,
                owner: active.id,
                orientation: placeOrientation
              };
      }
      const maxDepth = gameState.previewMode === '1bounce' ? 1 : Infinity;
      const previewTrace = E.traceLaser(
        previewBoard,
        active.emitterPos.r,
        active.emitterPos.c,
        { maxDepth }
      );
      drawLaserPath(previewTrace.segments, active.team, true, 1);
    }

    // 4. Pieces on board
    for (let r = 0; r < E.BOARD_SIZE; r++) {
      for (let c = 0; c < E.BOARD_SIZE; c++) {
        const cell = gameState.board[r][c];
        if (cell) {
          drawPiece(cell, r, c, cell.owner === active.id && !gameState.winner);
        }
      }
    }

    // 5. Ghost piece on hover when placing
    if (!isAnimating && !gameState.winner && selectedReserveType && hoverCell && !gameState.board[hoverCell.r][hoverCell.c]) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      const ghost =
        selectedReserveType === 'shield'
          ? { type: 'shield', team: active.team, owner: active.id, dir: placeShieldDir }
          : {
              type: selectedReserveType,
              team: active.team,
              owner: active.id,
              orientation: placeOrientation
            };
      drawPiece(ghost, hoverCell.r, hoverCell.c, true);
      ctx.restore();
    }

    // 6. Active Laser Firing Animation
    if (laserAnim) {
      const progress = Math.min(1, (now - laserAnim.startTime) / laserAnim.duration);
      const fade = progress > 0.72 ? 1 - (progress - 0.72) / 0.28 : 1;
      drawLaserPath(laserAnim.segments, laserAnim.team, false, fade);

      // Draw impact bursts
      for (const imp of laserAnim.impacts) {
        const cx = imp.c * CELL + CELL / 2;
        const cy = imp.r * CELL + CELL / 2;
        if (imp.kind === 'core' || imp.kind === 'shield-shatter') {
          const radius = 12 + progress * 24;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - progress);
          ctx.strokeStyle = imp.kind === 'core' ? '#fde68a' : '#fb7185';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (imp.kind === 'shield-block') {
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - progress);
          ctx.fillStyle = 'rgba(52, 211, 153, 0.55)';
          ctx.beginPath();
          ctx.arc(cx, cy, 10 + progress * 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  function drawLaserPath(segments, team, isPreview, alpha) {
    if (!segments || segments.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const baseColor = teamColor(team, false);
    const coreColor = teamColor(team, true);

    if (isPreview) {
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      for (const seg of segments) {
        ctx.moveTo(seg.fromC * CELL + CELL / 2, seg.fromR * CELL + CELL / 2);
        ctx.lineTo(seg.toC * CELL + CELL / 2, seg.toR * CELL + CELL / 2);
      }
      ctx.stroke();
    } else {
      ctx.globalAlpha = alpha;
      // Outer glow
      ctx.shadowColor = baseColor;
      ctx.shadowBlur = 16;
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 7;
      ctx.beginPath();
      for (const seg of segments) {
        ctx.moveTo(seg.fromC * CELL + CELL / 2, seg.fromR * CELL + CELL / 2);
        ctx.lineTo(seg.toC * CELL + CELL / 2, seg.toR * CELL + CELL / 2);
      }
      ctx.stroke();

      // Inner hot beam
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (const seg of segments) {
        ctx.moveTo(seg.fromC * CELL + CELL / 2, seg.fromR * CELL + CELL / 2);
        ctx.lineTo(seg.toC * CELL + CELL / 2, seg.toR * CELL + CELL / 2);
      }
      ctx.stroke();

      // Hit nodes
      ctx.fillStyle = coreColor;
      for (const seg of segments) {
        if (seg.impact === 'reflect' || seg.impact === 'split') {
          ctx.beginPath();
          ctx.arc(seg.toC * CELL + CELL / 2, seg.toR * CELL + CELL / 2, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  function drawPiece(cell, r, c, isOwnedByActive) {
    const cx = c * CELL + CELL / 2;
    const cy = r * CELL + CELL / 2;
    const color = teamColor(cell.team, false);

    ctx.save();

    if (cell.type === 'stone') {
      const pad = 11;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      roundRect(ctx, c * CELL + pad, r * CELL + pad, CELL - pad * 2, CELL - pad * 2, 8);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.beginPath();
      ctx.moveTo(c * CELL + 18, r * CELL + 18);
      ctx.lineTo(c * CELL + CELL - 18, r * CELL + CELL - 18);
      ctx.moveTo(c * CELL + CELL - 18, r * CELL + 18);
      ctx.lineTo(c * CELL + 18, r * CELL + CELL - 18);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (cell.type === 'ruined-core') {
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 10);
      ctx.lineTo(cx + 10, cy + 10);
      ctx.moveTo(cx + 10, cy - 10);
      ctx.lineTo(cx - 10, cy + 10);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (cell.type === 'core') {
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = cell.team === 'cyan' ? '#083344' : '#4c0519';
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 23, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner reactor
      ctx.shadowBlur = 8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, 9, 0, Math.PI * 2);
      ctx.fill();

      // HP number
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.hp), cx, cy + 0.5);
      ctx.restore();
      return;
    }

    if (cell.type === 'emitter') {
      ctx.translate(cx, cy);
      // Dir 0=N (-PI/2), 1=E (0), 2=S (PI/2), 3=W (PI)
      const angle = (cell.dir - 1) * (Math.PI / 2);
      ctx.rotate(angle);

      if (isOwnedByActive) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
      }

      // Turret housing
      ctx.fillStyle = '#17253d';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      roundRect(ctx, -19, -17, 30, 34, 7);
      ctx.fill();
      ctx.stroke();

      // Barrel nozzle pointing +X
      ctx.fillStyle = color;
      roundRect(ctx, 8, -7, 14, 14, 3);
      ctx.fill();

      // Core lens
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      drawOwnerBadge(cell, r, c);
      return;
    }

    if (cell.type === 'mirror') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = isOwnedByActive ? color : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = isOwnedByActive ? 2 : 1.3;
      roundRect(ctx, c * CELL + 12, r * CELL + 12, CELL - 24, CELL - 24, 9);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (cell.orientation === 0) {
        // '/'
        ctx.moveTo(cx - 17, cy + 17);
        ctx.lineTo(cx + 17, cy - 17);
      } else {
        // '\'
        ctx.moveTo(cx - 17, cy - 17);
        ctx.lineTo(cx + 17, cy + 17);
      }
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.restore();
      drawOwnerBadge(cell, r, c);
      return;
    }

    if (cell.type === 'splitter') {
      ctx.fillStyle = 'rgba(30, 24, 10, 0.78)';
      ctx.strokeStyle = isOwnedByActive ? '#fbbf24' : 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = isOwnedByActive ? 2 : 1.3;
      roundRect(ctx, c * CELL + 12, r * CELL + 12, CELL - 24, CELL - 24, 9);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 4;
      ctx.setLineDash([5, 5]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (cell.orientation === 0) {
        ctx.moveTo(cx - 17, cy + 17);
        ctx.lineTo(cx + 17, cy - 17);
      } else {
        ctx.moveTo(cx - 17, cy - 17);
        ctx.lineTo(cx + 17, cy + 17);
      }
      ctx.stroke();

      // Center prism dot
      ctx.setLineDash([]);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      drawOwnerBadge(cell, r, c);
      return;
    }

    if (cell.type === 'shield') {
      ctx.translate(cx, cy);
      const angle = (cell.dir - 1) * (Math.PI / 2);
      ctx.rotate(angle);

      // Body
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = isOwnedByActive ? color : 'rgba(148, 163, 184, 0.38)';
      ctx.lineWidth = 1.6;
      roundRect(ctx, -18, -18, 34, 36, 7);
      ctx.fill();
      ctx.stroke();

      // Unarmored back indicator (subtle dashed)
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-12, -10);
      ctx.lineTo(-12, 10);
      ctx.stroke();

      // Thick armored shield wall facing +X (local dir)
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(15, -19);
      ctx.lineTo(19, 0);
      ctx.lineTo(15, 19);
      ctx.stroke();

      ctx.restore();
      drawOwnerBadge(cell, r, c);
      return;
    }

    ctx.restore();
  }

  function drawOwnerBadge(cell, r, c) {
    if (gameState.mode !== '2v2' || !cell.owner) return;
    const x = c * CELL + 15;
    const y = r * CELL + 16;
    ctx.save();
    ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = teamColor(cell.team, true);
    ctx.font = 'bold 8px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cell.owner, x, y + 0.5);
    ctx.restore();
  }

  function roundRect(c2d, x, y, w, h, radius) {
    c2d.beginPath();
    c2d.moveTo(x + radius, y);
    c2d.lineTo(x + w - radius, y);
    c2d.quadraticCurveTo(x + w, y, x + w, y + radius);
    c2d.lineTo(x + w, y + h - radius);
    c2d.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    c2d.lineTo(x + radius, y + h);
    c2d.quadraticCurveTo(x, y + h, x, y + h - radius);
    c2d.lineTo(x, y + radius);
    c2d.quadraticCurveTo(x, y, x + radius, y);
    c2d.closePath();
  }

  // --- Boot ---
  window.addEventListener('resize', () => {
    resizeCanvas();
    requestRender();
  });

  resizeCanvas();
  updateAllUI();
  requestRender();
})();
