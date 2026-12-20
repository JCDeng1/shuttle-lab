import { MatchDiscipline } from '../constants/court';
import { FictionalRegion, PLAYER_REGION, RIVALS } from './AthleteProfile';
import { AIDifficulty } from './BadmintonAI';
import { CareerTierId, getCareerTier } from './CareerSystem';

export interface TournamentEntrant {
  id: string;
  name: string;
  isPlayer: boolean;
  rivalId: string; // Maps to one of the 6 original AI playstyles
  region: FictionalRegion;
  seed: number;
  rating: number;
}

export interface BracketMatch {
  id: string;
  round: number; // 0-indexed (0 = first round, totalRounds-1 = Final)
  slot: number; // index within round
  entrantA: TournamentEntrant | null;
  entrantB: TournamentEntrant | null;
  winnerId: string | null;
  scoreText: string;
  difficulty: AIDifficulty;
  simulated: boolean;
}

export interface TournamentState {
  id: string;
  tierId: CareerTierId;
  tierName: string;
  size: 8 | 16;
  totalRounds: number;
  currentRound: number;
  pointsPerSet: 11 | 15 | 21;
  bestOf: 1 | 3;
  arenaTheme: string;
  matches: BracketMatch[];
  status: 'IN_PROGRESS' | 'CHAMPION' | 'ELIMINATED';
  eliminatedRound: number | null;
  pointsAwarded: number;
  discipline?: MatchDiscipline;
}

const FICTIONAL_AI_PREFIXES = [
  '林', '陳', '黃', '吳', '許', '周', '蔡', '鄭', '謝', '賴',
  '高橋', '佐藤', '田中', '渡邊', '伊藤', '中村',
];
const FICTIONAL_AI_GIVEN = [
  '柏安', '宥翔', '子皓', '承希', '峻毅', '哲宇', '品言', '書豪',
  '蒼真', '悠斗', '蓮', '健一', '泰倫', '艾倫', '諾亞', '洛克',
];

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getDifficultyForRound(
  tierId: CareerTierId,
  round: number,
  totalRounds: number
): AIDifficulty {
  const progress = totalRounds > 1 ? round / (totalRounds - 1) : 1;
  if (tierId === 'community') {
    return progress >= 0.99 ? 'club' : 'amateur';
  }
  if (tierId === 'regional') {
    return progress < 0.34 ? 'amateur' : progress < 0.99 ? 'club' : 'pro';
  }
  if (tierId === 'national') {
    return progress < 0.5 ? 'club' : 'pro';
  }
  return 'pro';
}

export function getRoundLabelZh(round: number, totalRounds: number): string {
  const remaining = totalRounds - round;
  if (remaining <= 1) return '決賽';
  if (remaining === 2) return '四強';
  if (remaining === 3) return '八強';
  return '十六強';
}

function buildSimulatedScore(
  pointsPerSet: number,
  bestOf: 1 | 3,
  aWon: boolean,
  rng: () => number
): string {
  const setScore = (winnerIsA: boolean) => {
    const lose = Math.max(4, Math.min(pointsPerSet - 2, Math.floor(pointsPerSet * (0.45 + rng() * 0.42))));
    return winnerIsA ? `${pointsPerSet}-${lose}` : `${lose}-${pointsPerSet}`;
  };
  if (bestOf === 1) return setScore(aWon);
  const goThree = rng() < 0.4;
  if (!goThree) return `${setScore(aWon)}, ${setScore(aWon)}`;
  return `${setScore(aWon)}, ${setScore(!aWon)}, ${setScore(aWon)}`;
}

export function createTournament(opts: {
  tierId: CareerTierId;
  size?: 8 | 16;
  playerName: string;
  playerRating: number;
  seed?: number;
  discipline?: MatchDiscipline;
}): TournamentState {
  const tier = getCareerTier(opts.tierId);
  const size: 8 | 16 = opts.size ?? tier.drawSize;
  const totalRounds = Math.log2(size);
  const rng = seededRng(opts.seed ?? Math.floor(Math.random() * 1e9));

  const tierBaseRating =
    opts.tierId === 'tour_finals' ? 89 : opts.tierId === 'national' ? 82 : opts.tierId === 'regional' ? 75 : 68;

  const entrants: TournamentEntrant[] = [
    {
      id: 'player',
      name: opts.playerName,
      isPlayer: true,
      rivalId: RIVALS[0].id,
      region: PLAYER_REGION,
      seed: 1,
      rating: opts.playerRating,
    },
  ];

  const usedNames = new Set<string>([opts.playerName]);
  for (let i = 0; i < size - 1; i++) {
    const rival = RIVALS[i % RIVALS.length];
    let name = rival.name;
    if (i >= RIVALS.length || usedNames.has(name)) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const candidate =
          FICTIONAL_AI_PREFIXES[(i * 3 + attempt) % FICTIONAL_AI_PREFIXES.length] +
          FICTIONAL_AI_GIVEN[(i * 5 + attempt + Math.floor(rng() * 7)) % FICTIONAL_AI_GIVEN.length];
        if (!usedNames.has(candidate)) {
          name = candidate;
          break;
        }
      }
    }
    usedNames.add(name);
    entrants.push({
      id: `ai_${i + 1}`,
      name,
      isPlayer: false,
      rivalId: rival.id,
      region: rival.region,
      seed: i + 2,
      rating: Math.round(tierBaseRating + (rng() - 0.35) * 12),
    });
  }

  // Build empty matches for all rounds
  const matches: BracketMatch[] = [];
  for (let r = 0; r < totalRounds; r++) {
    const count = size / Math.pow(2, r + 1);
    const diff = getDifficultyForRound(opts.tierId, r, totalRounds);
    for (let s = 0; s < count; s++) {
      matches.push({
        id: `r${r}_m${s}`,
        round: r,
        slot: s,
        entrantA: null,
        entrantB: null,
        winnerId: null,
        scoreText: '',
        difficulty: diff,
        simulated: false,
      });
    }
  }

  // Populate round 0 pairings (player always slot 0 entrantA)
  for (let s = 0; s < size / 2; s++) {
    const m = matches.find((x) => x.round === 0 && x.slot === s)!;
    m.entrantA = entrants[s * 2];
    m.entrantB = entrants[s * 2 + 1];
  }

  return {
    id: `t_${opts.tierId}_${opts.seed ?? Date.now()}`,
    tierId: opts.tierId,
    tierName: tier.nameZh,
    size,
    totalRounds,
    currentRound: 0,
    pointsPerSet: tier.pointsPerSet,
    bestOf: tier.bestOf,
    arenaTheme: tier.arenaTheme,
    matches,
    status: 'IN_PROGRESS',
    eliminatedRound: null,
    pointsAwarded: 0,
    discipline: opts.discipline ?? 'singles',
  };
}

export function getNextPlayerMatch(state: TournamentState): BracketMatch | null {
  if (state.status !== 'IN_PROGRESS') return null;
  return (
    state.matches.find(
      (m) =>
        m.round === state.currentRound &&
        !m.winnerId &&
        (m.entrantA?.isPlayer || m.entrantB?.isPlayer)
    ) ?? null
  );
}

function advanceWinner(state: TournamentState, round: number, slot: number, winner: TournamentEntrant): void {
  if (round + 1 >= state.totalRounds) return;
  const nextSlot = Math.floor(slot / 2);
  const nextMatch = state.matches.find((m) => m.round === round + 1 && m.slot === nextSlot);
  if (!nextMatch) return;
  if (slot % 2 === 0) nextMatch.entrantA = winner;
  else nextMatch.entrantB = winner;
}

function placementPoints(tierId: CareerTierId, status: TournamentState['status'], roundReached: number, totalRounds: number): number {
  const tier = getCareerTier(tierId);
  if (status === 'CHAMPION') return tier.championPoints;
  const remaining = totalRounds - roundReached;
  if (remaining <= 1) return tier.runnerUpPoints;
  if (remaining === 2) return tier.semiPoints;
  if (remaining === 3) return tier.quarterPoints;
  return tier.round16Points;
}

export function recordPlayerMatchResult(
  state: TournamentState,
  playerWon: boolean,
  scoreText: string,
  seed = 1337
): TournamentState {
  const pm = getNextPlayerMatch(state);
  if (!pm || !pm.entrantA || !pm.entrantB) return state;

  const rng = seededRng(seed + state.currentRound * 97);
  const playerEntrant = pm.entrantA.isPlayer ? pm.entrantA : pm.entrantB;
  const oppEntrant = pm.entrantA.isPlayer ? pm.entrantB : pm.entrantA;
  const winner = playerWon ? playerEntrant : oppEntrant;

  pm.winnerId = winner.id;
  pm.scoreText = scoreText;
  pm.simulated = false;
  advanceWinner(state, pm.round, pm.slot, winner);

  // Simulate every other match in the current round
  const others = state.matches.filter((m) => m.round === state.currentRound && !m.winnerId && m.entrantA && m.entrantB);
  for (const m of others) {
    const a = m.entrantA!;
    const b = m.entrantB!;
    const probA = 1 / (1 + Math.exp(-(a.rating - b.rating) / 6));
    const aWon = rng() < probA;
    m.winnerId = aWon ? a.id : b.id;
    m.scoreText = buildSimulatedScore(state.pointsPerSet, state.bestOf, aWon, rng);
    m.simulated = true;
    advanceWinner(state, m.round, m.slot, aWon ? a : b);
  }

  if (!playerWon) {
    state.status = 'ELIMINATED';
    state.eliminatedRound = state.currentRound;
    state.pointsAwarded = placementPoints(state.tierId, 'ELIMINATED', state.currentRound, state.totalRounds);
    return state;
  }

  if (state.currentRound + 1 >= state.totalRounds) {
    state.status = 'CHAMPION';
    state.pointsAwarded = placementPoints(state.tierId, 'CHAMPION', state.currentRound, state.totalRounds);
    return state;
  }

  state.currentRound += 1;
  return state;
}
