export interface ShareCardData {
  playerName: string;
  opponentName: string;
  won: boolean;
  discipline: 'singles' | 'doubles';
  setScoresText: string;
  finalScoreText: string;
  bestShotLabel: string;
  bestShotDetail: string;
  maxSmashKmh: number;
  longestRally: number;
  winners: number;
  dateStr: string;
}

export interface FormattedShareCardSummary {
  playerName: string;
  opponentName: string;
  resultBadge: string;
  disciplineBadge: string;
  scoreLine: string;
  bestShotLabel: string;
  bestShotDetail: string;
  maxSmashText: string;
  longestRallyText: string;
  winnersText: string;
  dateStr: string;
}

function clampName(raw: string, fallback: string, maxLen = 14): string {
  const clean = (raw ?? '').trim();
  if (!clean) return fallback;
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function formatShareCardSummary(data: ShareCardData): FormattedShareCardSummary {
  const maxSmash = Number.isFinite(data.maxSmashKmh) ? Math.max(0, Math.round(data.maxSmashKmh)) : 0;
  const longest = Number.isFinite(data.longestRally) ? Math.max(0, Math.round(data.longestRally)) : 0;
  const winners = Number.isFinite(data.winners) ? Math.max(0, Math.round(data.winners)) : 0;
  const scores = (data.setScoresText ?? '').trim() || (data.finalScoreText ?? '').trim() || '—';

  return {
    playerName: clampName(data.playerName, '羽球挑戰者'),
    opponentName: clampName(data.opponentName, '競技場對手'),
    resultBadge: data.won ? 'VICTORY · 勝利' : 'MATCH COMPLETE · 完賽',
    disciplineBadge: data.discipline === 'doubles' ? '雙打 2v2' : '單打 1v1',
    scoreLine: scores,
    bestShotLabel: (data.bestShotLabel ?? '').trim() || '全場穩定發揮',
    bestShotDetail: (data.bestShotDetail ?? '').trim() || '精彩攻防對決',
    maxSmashText: maxSmash > 0 ? `${maxSmash} km/h` : '—',
    longestRallyText: `${longest} 拍`,
    winnersText: `${winners} 分`,
    dateStr: (data.dateStr ?? '').trim() || new Date().toISOString().slice(0, 10),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Renders an original 900x1125 (4:5) dark-emerald & gold post-match share card
 * purely via Canvas 2D API — zero external assets, brands, or real player names.
 */
export function renderShareCardCanvas(data: ShareCardData): HTMLCanvasElement {
  const s = formatShareCardSummary(data);
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1125;
  const ctx = canvas.getContext('2d')!;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 900, 1125);
  bg.addColorStop(0, '#04121b');
  bg.addColorStop(0.5, '#072227');
  bg.addColorStop(1, '#05141c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 900, 1125);

  // Subtle emerald court line watermark
  ctx.save();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.12)';
  ctx.lineWidth = 4;
  ctx.strokeRect(110, 140, 680, 845);
  ctx.beginPath();
  ctx.moveTo(110, 562);
  ctx.lineTo(790, 562);
  ctx.moveTo(450, 140);
  ctx.lineTo(450, 985);
  ctx.moveTo(175, 140);
  ctx.lineTo(175, 985);
  ctx.moveTo(725, 140);
  ctx.lineTo(725, 985);
  ctx.stroke();
  ctx.restore();

  // Outer gold frame accent
  ctx.strokeStyle = data.won ? 'rgba(250, 204, 21, 0.52)' : 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 42, 42, 816, 1041, 34);
  ctx.stroke();

  // Ambient glow orb
  const glow = ctx.createRadialGradient(450, 250, 20, 450, 250, 390);
  glow.addColorStop(0, data.won ? 'rgba(250, 204, 21, 0.18)' : 'rgba(56, 189, 248, 0.15)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 900, 700);

  // Original Shuttle Lab Crest (minimal geometric shuttlecock icon)
  ctx.save();
  ctx.translate(450, 128);
  ctx.fillStyle = '#34d399';
  ctx.beginPath();
  ctx.arc(0, 20, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-7, 10);
  ctx.lineTo(-22, -26);
  ctx.moveTo(0, 9);
  ctx.lineTo(0, -30);
  ctx.moveTo(7, 10);
  ctx.lineTo(22, -26);
  ctx.moveTo(-22, -24);
  ctx.quadraticCurveTo(0, -34, 22, -24);
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#6ee7b7';
  ctx.font = '800 22px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('SHUTTLE LAB · 3D BADMINTON', 450, 198);

  // Result pill
  const pillW = 360;
  const pillH = 58;
  drawRoundedRect(ctx, 450 - pillW / 2, 236, pillW, pillH, 29);
  ctx.fillStyle = data.won ? 'rgba(250, 204, 21, 0.2)' : 'rgba(56, 189, 248, 0.18)';
  ctx.fill();
  ctx.strokeStyle = data.won ? '#facc15' : '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = data.won ? '#fef08a' : '#bae6fd';
  ctx.font = '900 26px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.resultBadge, 450, 275);

  // Discipline & Date
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = '700 22px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(`${s.disciplineBadge}  ·  ${s.dateStr}`, 450, 338);

  // Player vs Opponent card
  drawRoundedRect(ctx, 84, 382, 732, 228, 26);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 34px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.playerName, 250, 462);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 26px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('VS', 450, 460);

  ctx.fillStyle = '#fb923c';
  ctx.font = '800 34px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.opponentName, 650, 462);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 56px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.scoreLine, 450, 558);

  // Best Shot Highlight Spotlight
  drawRoundedRect(ctx, 84, 646, 732, 162, 24);
  const hlGrad = ctx.createLinearGradient(84, 646, 816, 808);
  hlGrad.addColorStop(0, 'rgba(6, 78, 59, 0.85)');
  hlGrad.addColorStop(1, 'rgba(120, 53, 15, 0.65)');
  ctx.fillStyle = hlGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fde68a';
  ctx.font = '800 22px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('★ 本場最佳一球', 450, 695);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 36px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.bestShotLabel, 450, 746);

  ctx.fillStyle = '#6ee7b7';
  ctx.font = '700 24px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(s.bestShotDetail, 450, 786);

  // 3 Stat Tiles
  const tiles = [
    { label: '最高殺球', val: s.maxSmashText, color: '#f87171' },
    { label: '最長回合', val: s.longestRallyText, color: '#38bdf8' },
    { label: '致勝得分', val: s.winnersText, color: '#34d399' },
  ];
  tiles.forEach((t, i) => {
    const tx = 84 + i * 252;
    drawRoundedRect(ctx, tx, 844, 228, 134, 20);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = 'rgba(226, 232, 240, 0.7)';
    ctx.font = '700 20px system-ui, "Noto Sans TC", sans-serif';
    ctx.fillText(t.label, tx + 114, 892);

    ctx.fillStyle = t.color;
    ctx.font = '900 34px system-ui, "Noto Sans TC", sans-serif';
    ctx.fillText(t.val, tx + 114, 944);
  });

  // Footer
  ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
  ctx.font = '700 18px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('原創 3D 物理羽球競技場 · SHUTTLE LAB', 450, 1038);

  return canvas;
}
