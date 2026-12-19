import { FictionalRegion, PLAYER_REGION, RIVALS } from './AthleteProfile';

export interface RankingEntry {
  rank: number;
  id: string;
  name: string;
  region: FictionalRegion;
  points: number;
  wins: number;
  losses: number;
  isPlayer: boolean;
}

const REGIONS: FictionalRegion[] = RIVALS.map((r) => r.region);

const FAMILY_NAMES = [
  '陳', '林', '黃', '張', '李', '王', '吳', '劉', '蔡', '楊',
  '許', '鄭', '謝', '洪', '郭', '邱', '曾', '廖', '賴', '徐',
  '周', '葉', '蘇', '莊', '呂', '江', '何', '蕭', '羅', '高',
  '高橋', '佐藤', '田中', '渡邊', '伊藤', '中村', '小林', '加藤', '吉田', '山田',
];
const GIVEN_NAMES = [
  '宇森', '子軒', '冠廷', '宥廷', '柏翔', '品翰', '承恩', '俊霖', '哲銘', '明浩',
  '浩宇', '軒逸', '睿澤', '凱翔', '家豪', '志遠', '健豪', '書緯', '博仁', '文傑',
  '悠人', '蒼空', '陽太', '拓海', '翼', '颯', '海斗', '健司', '瑞樹', '悠真',
];

let cachedAiRoster: Array<{
  id: string;
  name: string;
  region: FictionalRegion;
  points: number;
  wins: number;
  losses: number;
}> | null = null;

function buildFictionalRoster() {
  if (cachedAiRoster) return cachedAiRoster;
  const list: Array<{
    id: string;
    name: string;
    region: FictionalRegion;
    points: number;
    wins: number;
    losses: number;
  }> = [];
  const used = new Set<string>();

  // Top 6 anchored by our original rivals
  const topScores = [9200, 8850, 8520, 8210, 7920, 7640];
  RIVALS.forEach((r, idx) => {
    used.add(r.name);
    list.push({
      id: r.id,
      name: r.name,
      region: r.region,
      points: topScores[idx],
      wins: 38 - idx * 2,
      losses: 6 + idx,
    });
  });

  // Remaining 94 purely fictional athletes down to 80 pts
  let idx = 6;
  for (let fi = 0; fi < FAMILY_NAMES.length && idx < 100; fi++) {
    for (let gi = 0; gi < GIVEN_NAMES.length && idx < 100; gi++) {
      const name = `${FAMILY_NAMES[fi]}${GIVEN_NAMES[(gi + fi * 3) % GIVEN_NAMES.length]}`;
      if (used.has(name)) continue;
      used.add(name);
      const t = (idx - 6) / 93; // 0..1
      const points = Math.round(7400 * Math.pow(1 - t * 0.92, 1.55) + 80);
      const wins = Math.max(2, Math.round(32 * (1 - t) + 2));
      const losses = Math.max(4, Math.round(8 + t * 24));
      list.push({
        id: `rank_ai_${idx}`,
        name,
        region: REGIONS[idx % REGIONS.length],
        points,
        wins,
        losses,
      });
      idx++;
    }
  }

  cachedAiRoster = list;
  return list;
}

export function computeWorldRankings(
  playerName: string,
  playerPoints: number,
  playerWins: number,
  playerLosses: number
): { playerRank: number; totalEntrants: number; entries: RankingEntry[] } {
  const aiList = buildFictionalRoster().map((a) => ({ ...a, isPlayer: false }));
  const all = [
    ...aiList,
    {
      id: 'player',
      name: playerName,
      region: PLAYER_REGION,
      points: Math.max(0, Math.round(playerPoints)),
      wins: playerWins,
      losses: playerLosses,
      isPlayer: true,
    },
  ];
  all.sort((a, b) => b.points - a.points || (a.isPlayer ? -1 : 1));
  const entries: RankingEntry[] = all.map((e, i) => ({
    rank: i + 1,
    id: e.id,
    name: e.name,
    region: e.region,
    points: e.points,
    wins: e.wins,
    losses: e.losses,
    isPlayer: e.isPlayer,
  }));
  const playerRank = entries.find((e) => e.isPlayer)?.rank ?? entries.length;
  return { playerRank, totalEntrants: entries.length, entries };
}
