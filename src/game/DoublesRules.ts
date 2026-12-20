/**
 * Official BWF §11 Doubles service & receiving court rotation rules.
 *
 * Player team defends z > 0 (facing -Z): right court = x > 0, left court = x < 0.
 * AI team defends z < 0 (facing +Z): right court = x < 0, left court = x > 0.
 */

export type DoublesTeam = 'player' | 'ai';
export type DoublesPlayerId = 'p1' | 'p2' | 'a1' | 'a2';
export type DoublesCourtSide = 'right' | 'left';

export interface DoublesRotationState {
  p1Court: DoublesCourtSide;
  p2Court: DoublesCourtSide;
  a1Court: DoublesCourtSide;
  a2Court: DoublesCourtSide;
  servingTeam: DoublesTeam;
  serverId: DoublesPlayerId;
  receiverId: DoublesPlayerId;
  serverCourt: DoublesCourtSide;
}

export const DOUBLES_PLAYER_LABELS_ZH: Record<DoublesPlayerId, string> = {
  p1: '我方',
  p2: '隊友',
  a1: '對手1',
  a2: '對手2',
};

function flipCourt(c: DoublesCourtSide): DoublesCourtSide {
  return c === 'right' ? 'left' : 'right';
}

export function createInitialDoublesRotation(
  startingTeam: DoublesTeam = 'player'
): DoublesRotationState {
  return {
    p1Court: 'right',
    p2Court: 'left',
    a1Court: 'right',
    a2Court: 'left',
    servingTeam: startingTeam,
    serverId: startingTeam === 'player' ? 'p1' : 'a1',
    receiverId: startingTeam === 'player' ? 'a1' : 'p1',
    serverCourt: 'right',
  };
}

/**
 * Advances doubles rotation strictly per BWF §11:
 * - Serving side wins rally -> ONLY serving side swaps right<->left; same server continues
 *   serving from the opposite court to whichever opponent stands in the matching court.
 * - Receiving side wins rally (service-over) -> NEITHER side swaps; serve passes to winning
 *   team, where the player standing in the court matching the winning team's NEW score parity
 *   (even -> 'right', odd -> 'left') becomes the server.
 */
export function advanceDoublesRotation(
  prev: DoublesRotationState,
  rallyWinner: DoublesTeam,
  newPlayerScore: number,
  newAiScore: number
): DoublesRotationState {
  const next: DoublesRotationState = { ...prev };

  if (rallyWinner === prev.servingTeam) {
    // Serving side retains serve and swaps courts
    if (prev.servingTeam === 'player') {
      next.p1Court = flipCourt(prev.p1Court);
      next.p2Court = flipCourt(prev.p2Court);
      next.serverId = prev.serverId;
      next.serverCourt = prev.serverId === 'p1' ? next.p1Court : next.p2Court;
      next.receiverId = next.a1Court === next.serverCourt ? 'a1' : 'a2';
    } else {
      next.a1Court = flipCourt(prev.a1Court);
      next.a2Court = flipCourt(prev.a2Court);
      next.serverId = prev.serverId;
      next.serverCourt = prev.serverId === 'a1' ? next.a1Court : next.a2Court;
      next.receiverId = next.p1Court === next.serverCourt ? 'p1' : 'p2';
    }
    return next;
  }

  // Service-over: neither team swaps; new server matches winning team's score parity
  next.servingTeam = rallyWinner;
  const winnerScore = rallyWinner === 'player' ? newPlayerScore : newAiScore;
  const targetCourt: DoublesCourtSide = winnerScore % 2 === 0 ? 'right' : 'left';
  next.serverCourt = targetCourt;

  if (rallyWinner === 'player') {
    next.serverId = next.p1Court === targetCourt ? 'p1' : 'p2';
    next.receiverId = next.a1Court === targetCourt ? 'a1' : 'a2';
  } else {
    next.serverId = next.a1Court === targetCourt ? 'a1' : 'a2';
    next.receiverId = next.p1Court === targetCourt ? 'p1' : 'p2';
  }

  return next;
}

/**
 * Returns canonical starting [x, z] positions for all 4 players at serve.
 * Server stands near short service line / center line; server's partner covers rear court.
 */
export function getDoublesServePositions(
  state: DoublesRotationState
): Record<DoublesPlayerId, [number, number]> {
  const pSideX = (c: DoublesCourtSide) => (c === 'right' ? 1.15 : -1.15);
  const aSideX = (c: DoublesCourtSide) => (c === 'right' ? -1.15 : 1.15);

  const p1Z = state.servingTeam === 'player'
    ? (state.serverId === 'p1' ? 2.45 : 4.25)
    : (state.receiverId === 'p1' ? 2.75 : 4.05);
  const p2Z = state.servingTeam === 'player'
    ? (state.serverId === 'p2' ? 2.45 : 4.25)
    : (state.receiverId === 'p2' ? 2.75 : 4.05);
  const a1Z = state.servingTeam === 'ai'
    ? (state.serverId === 'a1' ? -2.45 : -4.25)
    : (state.receiverId === 'a1' ? -2.75 : -4.05);
  const a2Z = state.servingTeam === 'ai'
    ? (state.serverId === 'a2' ? -2.45 : -4.25)
    : (state.receiverId === 'a2' ? -2.75 : -4.05);

  return {
    p1: [pSideX(state.p1Court), p1Z],
    p2: [pSideX(state.p2Court), p2Z],
    a1: [aSideX(state.a1Court), a1Z],
    a2: [aSideX(state.a2Court), a2Z],
  };
}
