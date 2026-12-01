"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMovableTokenIds = exports.applyTokenMove = exports.TOTAL_STEPS_TO_GOAL = exports.BOARD_SLOTS = void 0;
exports.initializeTokens = initializeTokens;
exports.createInitialPlayer = createInitialPlayer;
exports.createInitialGame = createInitialGame;
exports.initialize2PlayerMatch = initialize2PlayerMatch;
exports.initialize3PlayerMatch = initialize3PlayerMatch;
exports.initialize4PlayerMatch = initialize4PlayerMatch;
exports.canTokenMove = canTokenMove;
exports.getLegalMoves = getLegalMoves;
exports.getNextActivePlayerIndex = getNextActivePlayerIndex;
exports.handleDiceRoll = handleDiceRoll;
exports.executeMove = executeMove;
exports.calculateNextPosition = calculateNextPosition;
exports.calculateBotMove = calculateBotMove;
exports.selectBestBotToken = selectBestBotToken;
const boardCoordinates_1 = require("./boardCoordinates");
Object.defineProperty(exports, "TOTAL_STEPS_TO_GOAL", { enumerable: true, get: function () { return boardCoordinates_1.TOTAL_STEPS_TO_GOAL; } });
const types_1 = require("./types");
Object.defineProperty(exports, "BOARD_SLOTS", { enumerable: true, get: function () { return types_1.BOARD_SLOTS; } });
function initializeTokens(color) {
    return [0, 1, 2, 3].map((tokenIdx) => ({
        id: tokenIdx,
        color,
        state: 'HOME_YARD',
        boardIndex: -1,
        stepCount: 0,
    }));
}
function createInitialPlayer(id, name, color, isBot, avatarEmoji, avatarId, botDifficulty) {
    let inferredDiff = botDifficulty;
    if (!inferredDiff && isBot) {
        if (name.includes('Easy'))
            inferredDiff = 'Easy';
        else if (name.includes('Hard'))
            inferredDiff = 'Hard';
        else if (name.includes('Expert'))
            inferredDiff = 'Expert';
        else
            inferredDiff = 'Medium';
    }
    return {
        id,
        name,
        color,
        isBot,
        botDifficulty: inferredDiff,
        tokens: initializeTokens(color),
        isFinished: false,
        hasFinished: false,
        avatarEmoji,
        avatarId,
    };
}
function createInitialGame(mode = 'online_multiplayer', playerConfigs, initialColor = 'blue') {
    const players = playerConfigs.map((p, idx) => createInitialPlayer(`p-${idx}`, p.name, p.color, p.isBot, p.avatarEmoji, p.avatarId, p.botDifficulty));
    const startIndex = players.findIndex((p) => p.color === initialColor);
    const activeIdx = startIndex !== -1 ? startIndex : 0;
    const initialPlayer = players[activeIdx];
    return {
        mode,
        players,
        activePlayerIndex: activeIdx,
        diceRoll: null,
        diceValue: null,
        consecutiveSixes: 0,
        waitingForMove: false,
        turnPhase: initialPlayer?.isBot ? 'bot_thinking' : 'rolling',
        movableTokenIds: [],
        gameStatus: 'IN_PROGRESS',
        winners: [],
        lastCapturedPlayer: null,
        message: initialPlayer ? `${initialPlayer.name}'s turn to roll!` : 'Turn to roll!',
    };
}
function initialize2PlayerMatch(mode = 'online_multiplayer', layout = 'DIAGONAL', humanColor = 'blue') {
    const colors = humanColor === 'blue' || humanColor === 'green'
        ? ['blue', 'green']
        : ['red', 'yellow'];
    const players = colors.map((color, index) => ({
        id: index,
        color,
        name: color === humanColor ? 'You' : `Player ${color.toUpperCase()}`,
        isBot: mode === 'pass_and_play' ? false : color !== humanColor,
        isFinished: false,
        hasFinished: false,
        tokens: initializeTokens(color),
        avatarEmoji: color === 'blue' ? '👑' : '🎯',
    }));
    // Start with blue
    const blueIdx = players.findIndex((p) => p.color === 'blue');
    return {
        mode,
        players,
        activePlayerIndex: blueIdx !== -1 ? blueIdx : 0,
        diceRoll: null,
        diceValue: null,
        consecutiveSixes: 0,
        waitingForMove: false,
        turnPhase: 'rolling',
        movableTokenIds: [],
        gameStatus: 'IN_PROGRESS',
        winners: [],
        message: 'Game started! Blue rolls first.',
    };
}
function initialize3PlayerMatch(mode = 'online_multiplayer', humanColor = 'blue') {
    // Clockwise 3P: Red, Green, Blue
    const colors = ['red', 'green', 'blue'];
    const players = colors.map((color, index) => ({
        id: index,
        color,
        name: color === humanColor ? 'You' : `Player ${color.toUpperCase()}`,
        isBot: false,
        isFinished: false,
        hasFinished: false,
        tokens: initializeTokens(color),
        avatarEmoji: '👑',
    }));
    const blueIdx = players.findIndex((p) => p.color === 'blue');
    return {
        mode,
        players,
        activePlayerIndex: blueIdx !== -1 ? blueIdx : 0,
        diceRoll: null,
        diceValue: null,
        consecutiveSixes: 0,
        waitingForMove: false,
        turnPhase: 'rolling',
        movableTokenIds: [],
        gameStatus: 'IN_PROGRESS',
        winners: [],
        message: 'Game started! Blue rolls first.',
    };
}
function initialize4PlayerMatch(mode = 'online_multiplayer', humanColor = 'blue') {
    const colorOrder = ['red', 'green', 'yellow', 'blue'];
    const players = colorOrder.map((color, index) => ({
        id: index,
        color,
        name: color === humanColor ? 'You' : `Player ${color.toUpperCase()}`,
        isBot: false,
        isFinished: false,
        hasFinished: false,
        tokens: initializeTokens(color),
        avatarEmoji: '👑',
    }));
    const blueIdx = players.findIndex((p) => p.color === 'blue');
    return {
        mode,
        players,
        activePlayerIndex: blueIdx !== -1 ? blueIdx : 0,
        diceRoll: null,
        diceValue: null,
        consecutiveSixes: 0,
        waitingForMove: false,
        turnPhase: 'rolling',
        movableTokenIds: [],
        gameStatus: 'IN_PROGRESS',
        winners: [],
        message: 'Game started! Blue rolls first.',
    };
}
const applyTokenMove = (state, tokenId, _expectedColor) => executeMove(state, tokenId);
exports.applyTokenMove = applyTokenMove;
exports.getMovableTokenIds = getLegalMoves;
function canTokenMove(token, roll) {
    if (token.state === 'FINISHED' || token.state === 'home')
        return false;
    if (token.state === 'HOME_YARD' || token.state === 'yard') {
        return roll === 6;
    }
    // Exact home completion: total steps to goal is 57
    return token.stepCount + roll <= boardCoordinates_1.TOTAL_STEPS_TO_GOAL;
}
function getLegalMoves(player, roll) {
    if (!player || !player.tokens)
        return [];
    const legal = [];
    player.tokens.forEach((t) => {
        if (canTokenMove(t, roll)) {
            legal.push(t.id);
        }
    });
    return legal;
}
function getNextActivePlayerIndex(players, currentIndex) {
    if (!players || players.length === 0)
        return 0;
    let next = (currentIndex + 1) % players.length;
    let checks = 0;
    while ((players[next]?.isFinished || players[next]?.hasFinished) && checks < players.length) {
        next = (next + 1) % players.length;
        checks++;
    }
    return next;
}
function handleDiceRoll(state, roll) {
    const activePlayer = state.players[state.activePlayerIndex];
    if (!activePlayer)
        return { nextState: state, autoPassed: false, legalMoves: [] };
    // Authentic Ludo 3-Consecutive-Sixes Rule:
    // If player rolls a 6 for the 3rd time in a row, the roll is forfeited and turn passes immediately to the next player.
    let consecutiveSixes = roll === 6 ? state.consecutiveSixes + 1 : 0;
    // Rule of three consecutive 6s: forfeit turn
    if (consecutiveSixes >= 3) {
        const nextIdx = getNextActivePlayerIndex(state.players, state.activePlayerIndex);
        return {
            nextState: {
                ...state,
                diceRoll: roll,
                diceValue: roll,
                consecutiveSixes: 0,
                waitingForMove: false,
                activePlayerIndex: nextIdx,
                turnPhase: state.players[nextIdx]?.isBot ? 'bot_thinking' : 'rolling',
                movableTokenIds: [],
                message: 'Three 6s in a row! Turn forfeited.',
            },
            autoPassed: true,
            penaltyApplied: true,
            legalMoves: [],
        };
    }
    const legalMoves = getLegalMoves(activePlayer, roll);
    if (legalMoves.length === 0) {
        // No moves possible -> auto advance turn
        const nextIdx = getNextActivePlayerIndex(state.players, state.activePlayerIndex);
        return {
            nextState: {
                ...state,
                diceRoll: roll,
                diceValue: roll,
                consecutiveSixes: 0,
                waitingForMove: false,
                activePlayerIndex: nextIdx,
                turnPhase: state.players[nextIdx]?.isBot ? 'bot_thinking' : 'rolling',
                movableTokenIds: [],
                message: 'No legal moves available. Turn passed.',
            },
            autoPassed: true,
            penaltyApplied: false,
            legalMoves: [],
        };
    }
    return {
        nextState: {
            ...state,
            diceRoll: roll,
            diceValue: roll,
            consecutiveSixes,
            waitingForMove: true,
            turnPhase: 'moving',
            movableTokenIds: legalMoves,
            message: `${activePlayer.name} rolled a ${roll}! Select a token to move.`,
        },
        autoPassed: false,
        penaltyApplied: false,
        legalMoves,
    };
}
function executeMove(state, tokenId) {
    const activePlayer = state.players[state.activePlayerIndex];
    const token = activePlayer?.tokens.find((t) => t.id === tokenId);
    const roll = state.diceRoll ?? state.diceValue ?? 0;
    if (!activePlayer || !token || !canTokenMove(token, roll)) {
        return {
            nextState: state,
            hasKilled: false,
            reachedHome: false,
            extraTurn: false,
            killedInfo: null,
        };
    }
    // Clone players deeply
    const updatedPlayers = JSON.parse(JSON.stringify(state.players));
    const player = updatedPlayers[state.activePlayerIndex];
    const movingToken = player.tokens.find((t) => t.id === tokenId);
    let hasKilled = false;
    let reachedHome = false;
    let killedInfo = null;
    if (movingToken.state === 'HOME_YARD' || movingToken.state === 'yard') {
        movingToken.state = 'ACTIVE_TRACK';
        movingToken.stepCount = 1;
        movingToken.boardIndex = boardCoordinates_1.COLOR_START_INDEX[player.color];
    }
    else {
        movingToken.stepCount += roll;
        if (movingToken.stepCount === boardCoordinates_1.TOTAL_STEPS_TO_GOAL) {
            movingToken.state = 'FINISHED';
            movingToken.boardIndex = -1;
            reachedHome = true;
        }
        else if (movingToken.stepCount > boardCoordinates_1.TOTAL_STEPS_TO_HOME) {
            movingToken.state = 'HOME_COLUMN';
            movingToken.boardIndex = -1;
        }
        else {
            movingToken.state = 'ACTIVE_TRACK';
            movingToken.boardIndex = (boardCoordinates_1.COLOR_START_INDEX[player.color] + (movingToken.stepCount - 1)) % boardCoordinates_1.TOTAL_TRACK_TILES;
        }
    }
    // Check captures if on active track and not a safe cell
    if (movingToken.state === 'ACTIVE_TRACK' && !boardCoordinates_1.SAFE_INDICES.has(movingToken.boardIndex)) {
        for (const otherPlayer of updatedPlayers) {
            if (otherPlayer.color === player.color)
                continue;
            for (const otherToken of otherPlayer.tokens) {
                if (otherToken.state === 'ACTIVE_TRACK' && otherToken.boardIndex === movingToken.boardIndex) {
                    // Capture victim
                    otherToken.state = 'HOME_YARD';
                    otherToken.stepCount = 0;
                    otherToken.boardIndex = -1;
                    hasKilled = true;
                    killedInfo = {
                        victimColor: otherPlayer.color,
                        victimTokenId: otherToken.id,
                        boardIndex: movingToken.boardIndex,
                    };
                    break;
                }
            }
            if (hasKilled)
                break;
        }
    }
    // Check if player finished all 4 tokens
    const allFinished = player.tokens.every((t) => t.state === 'FINISHED');
    if (allFinished && !player.isFinished) {
        player.isFinished = true;
        player.hasFinished = true;
    }
    const winners = [...state.winners];
    if (allFinished && !winners.includes(player.color)) {
        winners.push(player.color);
        player.finishRank = winners.length;
    }
    const gameOver = updatedPlayers.filter((p) => !p.isFinished).length <= 1;
    const extraTurn = !gameOver && !player.isFinished && (roll === 6 || hasKilled || reachedHome);
    const nextActiveIndex = extraTurn
        ? state.activePlayerIndex
        : getNextActivePlayerIndex(updatedPlayers, state.activePlayerIndex);
    const nextState = {
        ...state,
        players: updatedPlayers,
        activePlayerIndex: nextActiveIndex,
        diceRoll: null,
        diceValue: null,
        consecutiveSixes: extraTurn && roll === 6 ? state.consecutiveSixes : 0,
        waitingForMove: false,
        turnPhase: gameOver ? 'game_over' : updatedPlayers[nextActiveIndex]?.isBot ? 'bot_thinking' : 'rolling',
        movableTokenIds: [],
        gameStatus: gameOver ? 'FINISHED' : 'IN_PROGRESS',
        winners,
        lastCapturedPlayer: killedInfo ? killedInfo.victimColor : null,
        message: gameOver
            ? `Game over! Winner: ${winners[0]}`
            : extraTurn
                ? `${player.name} gets a bonus turn!`
                : `${updatedPlayers[nextActiveIndex]?.name}'s turn to roll!`,
    };
    return {
        nextState,
        hasKilled,
        reachedHome,
        extraTurn,
        killedInfo,
    };
}
function calculateNextPosition(token, diceValue) {
    if (token.state === 'HOME_YARD' || token.state === 'yard') {
        return {
            stepCount: 1,
            boardIndex: boardCoordinates_1.COLOR_START_INDEX[token.color],
            state: 'ACTIVE_TRACK',
        };
    }
    const nextStep = token.stepCount + diceValue;
    if (nextStep < 52) {
        const newBoardIdx = (boardCoordinates_1.COLOR_START_INDEX[token.color] + (nextStep - 1)) % 52;
        return {
            stepCount: nextStep,
            boardIndex: newBoardIdx,
            state: 'ACTIVE_TRACK',
        };
    }
    else if (nextStep < boardCoordinates_1.TOTAL_STEPS_TO_GOAL) {
        return {
            stepCount: nextStep,
            boardIndex: -1,
            state: 'HOME_COLUMN',
        };
    }
    else if (nextStep === boardCoordinates_1.TOTAL_STEPS_TO_GOAL) {
        return {
            stepCount: boardCoordinates_1.TOTAL_STEPS_TO_GOAL,
            boardIndex: -1,
            state: 'FINISHED',
        };
    }
    return {
        stepCount: token.stepCount,
        boardIndex: token.boardIndex,
        state: token.state,
    };
}
function calculateBotMove(state, explicitDifficulty, explicitRoll, explicitLegalMoves) {
    const activePlayer = state.players[state.activePlayerIndex];
    if (!activePlayer || !activePlayer.isBot)
        return -1;
    const roll = explicitRoll ?? state.diceRoll ?? state.diceValue ?? 0;
    const legalMoves = explicitLegalMoves ?? getLegalMoves(activePlayer, roll);
    if (legalMoves.length === 0)
        return -1;
    if (legalMoves.length === 1)
        return legalMoves[0];
    const diff = explicitDifficulty || activePlayer.botDifficulty || 'Medium';
    // 1. EASY BOT: Pure randomness among legal moves
    if (diff === 'Easy') {
        return legalMoves[Math.floor(Math.random() * legalMoves.length)];
    }
    // 2. MEDIUM BOT: 15% random blunder, balanced heuristics
    if (diff === 'Medium') {
        if (Math.random() < 0.15) {
            return legalMoves[Math.floor(Math.random() * legalMoves.length)];
        }
        let bestTokenId = legalMoves[0];
        let highestScore = -Infinity;
        for (const tokenId of legalMoves) {
            const token = activePlayer.tokens.find((t) => t.id === tokenId);
            if (!token)
                continue;
            let score = 0;
            const nextPos = calculateNextPosition(token, roll);
            // Finish / Win Move (+1200)
            if (nextPos.state === 'FINISHED' || nextPos.state === 'home') {
                score += 1200;
            }
            // Capture (+800)
            else if ((nextPos.state === 'ACTIVE_TRACK' || nextPos.state === 'track') &&
                !boardCoordinates_1.SAFE_INDICES.has(nextPos.boardIndex)) {
                const willKill = state.players.some((p) => p.id !== activePlayer.id &&
                    p.tokens.some((t) => (t.state === 'ACTIVE_TRACK' || t.state === 'track') &&
                        t.boardIndex === nextPos.boardIndex));
                if (willKill)
                    score += 800;
            }
            // Yard Exit on 6 (+500)
            if ((token.state === 'HOME_YARD' || token.state === 'yard') &&
                roll === 6) {
                score += 500;
            }
            // Evading danger (+250)
            if ((token.state === 'ACTIVE_TRACK' || token.state === 'track') &&
                !boardCoordinates_1.SAFE_INDICES.has(token.boardIndex)) {
                const isUnderThreat = state.players.some((p) => p.id !== activePlayer.id &&
                    p.tokens.some((enemyToken) => {
                        if (enemyToken.state !== 'ACTIVE_TRACK' &&
                            enemyToken.state !== 'track')
                            return false;
                        const dist = (token.boardIndex - enemyToken.boardIndex + 52) % 52;
                        return dist >= 1 && dist <= 6;
                    }));
                if (isUnderThreat)
                    score += 250;
            }
            score += token.stepCount * 2;
            if (score > highestScore) {
                highestScore = score;
                bestTokenId = tokenId;
            }
        }
        return bestTokenId;
    }
    // 3. HARD / EXPERT BOT: Master Tactician — zero randomness, deep priority weighting & risk penalties
    let bestTokenId = legalMoves[0];
    let highestScore = -Infinity;
    for (const tokenId of legalMoves) {
        const token = activePlayer.tokens.find((t) => t.id === tokenId);
        if (!token)
            continue;
        let score = 0;
        const nextPos = calculateNextPosition(token, roll);
        // Absolute Priority 1: Winning move / Finish piece (+3000)
        if (nextPos.state === 'FINISHED' || nextPos.state === 'home') {
            score += 3000;
        }
        // Priority 2: Knockout / Capture Opponent Pawn (+1800)
        else if ((nextPos.state === 'ACTIVE_TRACK' || nextPos.state === 'track') &&
            !boardCoordinates_1.SAFE_INDICES.has(nextPos.boardIndex)) {
            const willKill = state.players.some((p) => p.id !== activePlayer.id &&
                p.tokens.some((t) => (t.state === 'ACTIVE_TRACK' || t.state === 'track') &&
                    t.boardIndex === nextPos.boardIndex));
            if (willKill)
                score += 1800;
        }
        // Priority 3: Escaping imminent enemy capture (+800)
        if ((token.state === 'ACTIVE_TRACK' || token.state === 'track') &&
            !boardCoordinates_1.SAFE_INDICES.has(token.boardIndex)) {
            const isUnderThreat = state.players.some((p) => p.id !== activePlayer.id &&
                p.tokens.some((enemyToken) => {
                    if (enemyToken.state !== 'ACTIVE_TRACK' &&
                        enemyToken.state !== 'track')
                        return false;
                    const dist = (token.boardIndex - enemyToken.boardIndex + 52) % 52;
                    return dist >= 1 && dist <= 6;
                }));
            if (isUnderThreat)
                score += 800;
        }
        // Priority 4: Safe Star landing (+750)
        if ((nextPos.state === 'ACTIVE_TRACK' || nextPos.state === 'track') &&
            boardCoordinates_1.SAFE_INDICES.has(nextPos.boardIndex)) {
            score += 750;
        }
        // Priority 5: Free pawn from yard on rolling a 6 (+650)
        if ((token.state === 'HOME_YARD' || token.state === 'yard') &&
            roll === 6) {
            score += 650;
        }
        // Priority 6: Entering protected Home Column corridor (+550)
        if ((token.state === 'ACTIVE_TRACK' || token.state === 'track') &&
            (nextPos.state === 'HOME_COLUMN' || nextPos.state === 'home_stretch')) {
            score += 550;
        }
        // Defensive Penalty: Avoid stepping into enemy strike range (-600)
        if ((nextPos.state === 'ACTIVE_TRACK' || nextPos.state === 'track') &&
            !boardCoordinates_1.SAFE_INDICES.has(nextPos.boardIndex)) {
            const stepsIntoDanger = state.players.some((p) => p.id !== activePlayer.id &&
                p.tokens.some((enemyToken) => {
                    if (enemyToken.state !== 'ACTIVE_TRACK' &&
                        enemyToken.state !== 'track')
                        return false;
                    const dist = (nextPos.boardIndex - enemyToken.boardIndex + 52) % 52;
                    return dist >= 1 && dist <= 6;
                }));
            if (stepsIntoDanger)
                score -= 600;
        }
        // Endgame home stretch advancement
        if (token.state === 'HOME_COLUMN' || token.state === 'home_stretch') {
            score += 400 + token.stepCount * 3;
        }
        // General advancement & board spread
        score += token.stepCount * 2.5;
        if (score > highestScore) {
            highestScore = score;
            bestTokenId = tokenId;
        }
    }
    return bestTokenId;
}
function selectBestBotToken(state, roll, legalMoves, explicitDifficulty) {
    return calculateBotMove(state, explicitDifficulty, roll, legalMoves);
}
