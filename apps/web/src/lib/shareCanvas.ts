import type { GameSessionStateDTO } from '@duozen/shared';

export function generateShareableResultImage(params: {
  session: GameSessionStateDTO;
  partnerName: string;
  myName: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#0f0f15');
  bg.addColorStop(0.55, '#1a1a2e');
  bg.addColorStop(1, '#26143d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  // Glow orb
  const glow = ctx.createRadialGradient(540, 320, 40, 540, 320, 420);
  glow.addColorStop(0, 'rgba(157, 78, 221, 0.35)');
  glow.addColorStop(1, 'rgba(157, 78, 221, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 800);

  // Header
  ctx.fillStyle = '#c77dff';
  ctx.font = '600 32px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DUOZEN • THIS OR THAT', 540, 120);

  const pct =
    params.session.totalQuestions > 0
      ? Math.round((params.session.matchCount / params.session.totalQuestions) * 100)
      : 0;

  ctx.fillStyle = '#e0def4';
  ctx.font = '700 132px Inter, sans-serif';
  ctx.fillText(`${pct}%`, 540, 290);

  ctx.fillStyle = '#ff79c6';
  ctx.font = '600 36px Inter, sans-serif';
  ctx.fillText(`${params.myName} & ${params.partnerName} Sync`, 540, 360);

  // Cards preview (first 5 questions)
  let y = 450;
  const preview = params.session.questions.slice(0, 5);
  ctx.textAlign = 'left';

  for (const q of preview) {
    const answers = params.session.revealedAnswers[q.id] ?? [];
    const a1 = answers[0]?.answer ?? '—';
    const a2 = answers[1]?.answer ?? '—';
    const matched = a1 === a2 && a1 !== '—';

    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(80, y, 920, 132, 24);
    ctx.fill();

    ctx.strokeStyle = matched ? 'rgba(199, 125, 255, 0.65)' : 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#e0def4';
    ctx.font = '600 26px Inter, sans-serif';
    ctx.fillText(q.text.slice(0, 56), 112, y + 48);

    ctx.fillStyle = matched ? '#ff79c6' : '#9893b8';
    ctx.font = '500 24px Inter, sans-serif';
    ctx.fillText(`${answers[0]?.displayName ?? 'You'}: ${a1}   •   ${answers[1]?.displayName ?? 'Partner'}: ${a2}`, 112, y + 96);

    y += 156;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#9893b8';
  ctx.font = '500 26px Inter, sans-serif';
  ctx.fillText('duozen.com — Private space for two', 540, 1290);

  return canvas.toDataURL('image/png');
}
