# Crown Ludo 3D — Isolated Colyseus Multiplayer Prototype (Stage 2)

## Overview
This subsystem provides an isolated, zero-cost Colyseus 0.18.x multiplayer room prototype for Crown Ludo 3D.
It operates on port `2567` and does not interfere with the existing production WebSocket server (`ws`).

## Structure
- `config/colyseusConfig.ts`: Port, host, timing, and grace period settings.
- `schema/TokenState.ts`: Colyseus Schema for player pawns.
- `schema/PlayerState.ts`: Colyseus Schema for seated players.
- `schema/LudoRoomState.ts`: Root Colyseus Schema for the room.
- `handlers/ActionValidator.ts`: Security and idempotency validator.
- `rooms/LudoColyseusRoom.ts`: Authoritative room logic with 2P/3P/4P seating and reconnection grace period.
- `index.ts`: Independent server bootstrap and graceful shutdown.
- `tests/colyseus_stage2.test.js`: Automated multiplayer test suite with simulated clients.

## Running the Prototype
```bash
# Start the isolated prototype on port 2567
npm run colyseus:dev

# Run automated multiplayer tests
node --test src/colyseus/tests/colyseus_stage2.test.js
```
