import { HeartsStyle, LanternStyle, SweetsStyle } from '../types';

export const HEART_PALETTE = [
  '#E11D48', // Rose Crimson
  '#EC4899', // Romantic Pink
  '#F43F5E', // Coral Rose
  '#FB7185', // Soft Blush
  '#BE123C', // Deep Ruby
  '#F97316', // Warm Peach Coral
];

export const LANTERN_PALETTE = [
  '#F59E0B', // Warm Amber Gold
  '#FB923C', // Sunset Tangerine
  '#F43F5E', // Lotus Rose
  '#FACC15', // Festival Yellow
  '#EC4899', // Vesak Magenta
  '#38BDF8', // Sky Azure
  '#A855F7', // Royal Orchid
];

export function hexToRgbaSafe(hex: string, alpha: number): string {
  const clean = (hex || '#F59E0B').replace('#', '').trim();
  let r = 245;
  let g = 158;
  let b = 11;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 245;
    g = parseInt(clean[1] + clean[1], 16) || 158;
    b = parseInt(clean[2] + clean[2], 16) || 11;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
      r = 245;
      g = 158;
      b = 11;
    }
  }
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function traceHeartPath(ctx: CanvasRenderingContext2D, size: number) {
  const topCurveHeight = size * 0.3;
  ctx.beginPath();
  ctx.moveTo(0, topCurveHeight);
  // Left lobe
  ctx.bezierCurveTo(
    0,
    -size * 0.12,
    -size * 0.62,
    -size * 0.12,
    -size * 0.62,
    topCurveHeight
  );
  ctx.bezierCurveTo(
    -size * 0.62,
    size * 0.68,
    0,
    size * 0.88,
    0,
    size * 1.1
  );
  // Right lobe
  ctx.bezierCurveTo(
    0,
    size * 0.88,
    size * 0.62,
    size * 0.68,
    size * 0.62,
    topCurveHeight
  );
  ctx.bezierCurveTo(
    size * 0.62,
    -size * 0.12,
    0,
    -size * 0.12,
    0,
    topCurveHeight
  );
  ctx.closePath();
}

export function drawHeart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rotation: number,
  color: string,
  style: Exclude<HeartsStyle, 'mixed'>,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y - size * 0.45);
  ctx.rotate(rotation);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  if (style === 'outline') {
    traceHeartPath(ctx, size);
    ctx.fillStyle = hexToRgbaSafe(color, 0.14);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, size * 0.11);
    ctx.stroke();
  } else if (style === 'double') {
    // Outer soft heart
    traceHeartPath(ctx, size);
    ctx.fillStyle = hexToRgbaSafe(color, 0.35);
    ctx.fill();
    ctx.strokeStyle = hexToRgbaSafe(color, 0.85);
    ctx.lineWidth = Math.max(1, size * 0.06);
    ctx.stroke();

    // Inner bright heart
    ctx.translate(0, size * 0.22);
    traceHeartPath(ctx, size * 0.56);
    ctx.fillStyle = color;
    ctx.fill();

    // Tiny glossy highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.14, size * 0.14, size * 0.08, size * 0.05, -0.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Classic shaded heart with glossy shine
    const grad = ctx.createRadialGradient(-size * 0.18, size * 0.1, size * 0.05, 0, size * 0.4, size * 0.95);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.28, color);
    grad.addColorStop(1, color);

    traceHeartPath(ctx, size);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = Math.max(0.8, size * 0.045);
    ctx.stroke();

    // Gloss highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.22, size * 0.22, size * 0.13, size * 0.075, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawTraditionalSweet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rotation: number,
  style: Exclude<SweetsStyle, 'mixed'>,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.shadowColor = 'rgba(120, 53, 15, 0.25)';
  ctx.shadowBlur = Math.max(3, size * 0.18);
  ctx.shadowOffsetY = Math.max(1, size * 0.08);

  if (style === 'kokis') {
    // Crispy golden Sri Lankan Kokis floral rosette wheel
    const r = size * 0.54;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(2.2, size * 0.11);
    ctx.stroke();

    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = Math.max(1.2, size * 0.06);
    ctx.stroke();

    // Inner floral petals (6 spokes + scalloped loops)
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r * 0.96);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = Math.max(1.5, size * 0.07);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -r * 0.52, r * 0.24, 0, Math.PI * 2);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = Math.max(1.4, size * 0.065);
      ctx.stroke();

      // Golden toasted tip dots
      ctx.fillStyle = '#B45309';
      ctx.beginPath();
      ctx.arc(0, -r * 0.98, Math.max(1.2, size * 0.065), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Center ring
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF3C7';
    ctx.fill();
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = Math.max(1, size * 0.055);
    ctx.stroke();
  } else if (style === 'aluwa') {
    // Diamond-cut ivory/cream Sri Lankan Aluwa sweet with subtle cashew specks
    const hw = size * 0.56;
    const hh = size * 0.36;

    // Subtle side thickness for 3D sweet-block feel
    ctx.beginPath();
    ctx.moveTo(0, -hh + 3);
    ctx.lineTo(hw, 3);
    ctx.lineTo(0, hh + 3);
    ctx.lineTo(-hw, 3);
    ctx.closePath();
    ctx.fillStyle = '#D6C4A3';
    ctx.fill();

    const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    grad.addColorStop(0, '#FFFBEB');
    grad.addColorStop(0.55, '#FEF3C7');
    grad.addColorStop(1, '#E7D5B4');

    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(0, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#C2A878';
    ctx.lineWidth = Math.max(1, size * 0.05);
    ctx.stroke();

    // Cashew & cardamom speckles
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#92400E';
    const specks: Array<[number, number, number]> = [
      [-0.18, -0.05, 0.045],
      [0.14, 0.06, 0.04],
      [0.02, -0.14, 0.038],
      [-0.08, 0.14, 0.035],
    ];
    for (const [sx, sy, sr] of specks) {
      ctx.beginPath();
      ctx.arc(sx * size, sy * size, Math.max(0.8, sr * size), 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Traditional golden-brown Konda Kevum oil cake with signature top knot ("konda")
    const r = size * 0.44;
    const bodyGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.1, r * 0.1, 0, r * 0.1, r * 1.15);
    bodyGrad.addColorStop(0, '#D97706');
    bodyGrad.addColorStop(0.55, '#92400E');
    bodyGrad.addColorStop(1, '#451A03');

    // Outer scalloped crispy base rim
    ctx.beginPath();
    ctx.ellipse(0, r * 0.34, r * 1.06, r * 0.56, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#B45309';
    ctx.fill();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(0.9, size * 0.04);
    ctx.stroke();

    // Domed body
    ctx.beginPath();
    ctx.ellipse(0, r * 0.18, r * 0.88, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Signature Konda top crest knot
    ctx.beginPath();
    ctx.moveTo(-r * 0.28, -r * 0.22);
    ctx.quadraticCurveTo(-r * 0.18, -r * 0.88, 0, -r * 0.96);
    ctx.quadraticCurveTo(r * 0.18, -r * 0.88, r * 0.28, -r * 0.22);
    ctx.closePath();
    ctx.fillStyle = '#78350F';
    ctx.fill();
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = Math.max(0.7, size * 0.03);
    ctx.stroke();

    // Warm treacle sheen highlight
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(253, 230, 138, 0.38)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, r * 0.04, r * 0.24, r * 0.11, -0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawFloatingLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  swayAngle: number,
  color: string,
  style: Exclude<LanternStyle, 'mixed'>,
  alpha: number,
  timeSec: number,
  phase: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(swayAngle);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const flicker = 0.88 + 0.12 * Math.sin(timeSec * 5.2 + phase * 3.1);
  const w = 34 * scale;
  const h = 42 * scale;

  // Ambient warm radial halo behind lantern
  const haloR = Math.max(w, h) * 1.15 * flicker;
  const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, haloR);
  halo.addColorStop(0, hexToRgbaSafe(color, 0.42 * flicker));
  halo.addColorStop(0.5, hexToRgbaSafe(color, 0.14 * flicker));
  halo.addColorStop(1, hexToRgbaSafe(color, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, Math.PI * 2);
  ctx.fill();

  if (style === 'vesak') {
    // Traditional Sri Lankan Octagonal Vesak Kooduwa Lantern with flowing paper tassels
    const r = 21 * scale;
    const tasselSway = Math.sin(timeSec * 3.4 + phase) * 5 * scale;

    // Hanging top string
    ctx.strokeStyle = hexToRgbaSafe(color, 0.65);
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.beginPath();
    ctx.moveTo(0, -r - 12 * scale);
    ctx.lineTo(0, -r);
    ctx.stroke();

    // Flowing bottom frills / tassels
    const frillPositions = [-r * 0.55, 0, r * 0.55];
    for (let i = 0; i < frillPositions.length; i++) {
      const fx = frillPositions[i];
      const len = (i === 1 ? 26 : 19) * scale;
      ctx.beginPath();
      ctx.moveTo(fx, r * 0.78);
      ctx.quadraticCurveTo(
        fx + tasselSway * (0.6 + i * 0.15),
        r * 0.78 + len * 0.55,
        fx + tasselSway * (1.1 + (i % 2) * 0.25),
        r * 0.78 + len
      );
      ctx.strokeStyle = i === 1 ? '#FEF08A' : color;
      ctx.lineWidth = Math.max(1.8, 3.2 * scale);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Glowing octagonal body
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const bodyGrad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    bodyGrad.addColorStop(0, '#FFFBEB');
    bodyGrad.addColorStop(0.55, hexToRgbaSafe(color, 0.92));
    bodyGrad.addColorStop(1, hexToRgbaSafe(color, 0.75));
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#FFF7ED';
    ctx.lineWidth = Math.max(1, 1.4 * scale);
    ctx.stroke();

    // Inner bamboo star spokes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(0.8, 1 * scale);
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      ctx.stroke();
    }

    // Bright candle core
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2, 4.5 * scale * flicker), 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'lotus') {
    // Glowing layered lotus lantern
    const r = 19 * scale;
    const petalAngles = [-0.75, 0, 0.75];
    for (const pa of petalAngles) {
      ctx.save();
      ctx.rotate(pa);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.58, -r * 0.1, 0, -r * 0.95);
      ctx.quadraticCurveTo(r * 0.58, -r * 0.1, 0, r * 0.55);
      ctx.closePath();
      const pGrad = ctx.createLinearGradient(0, -r * 0.95, 0, r * 0.55);
      pGrad.addColorStop(0, '#FFFFFF');
      pGrad.addColorStop(0.55, hexToRgbaSafe(color, 0.9));
      pGrad.addColorStop(1, hexToRgbaSafe(color, 0.7));
      ctx.fillStyle = pGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = Math.max(0.8, 1 * scale);
      ctx.stroke();
      ctx.restore();
    }
    // Lotus gold base pad
    ctx.beginPath();
    ctx.ellipse(0, r * 0.56, r * 0.68, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#15803D';
    ctx.fill();
    // Warm center core
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(0, r * 0.08, Math.max(2, 4.8 * scale * flicker), 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Classic glowing floating Sky Lantern
    const topW = w * 0.56;
    const botW = w * 0.34;
    const topY = -h * 0.52;
    const botY = h * 0.44;

    const grad = ctx.createLinearGradient(0, topY, 0, botY);
    grad.addColorStop(0, hexToRgbaSafe(color, 0.78));
    grad.addColorStop(0.65, hexToRgbaSafe(color, 0.96));
    grad.addColorStop(1, '#FEF9C3');

    ctx.beginPath();
    ctx.moveTo(-botW, botY);
    ctx.quadraticCurveTo(-topW * 1.15, 0, -topW * 0.58, topY + 6 * scale);
    ctx.quadraticCurveTo(0, topY - 8 * scale, topW * 0.58, topY + 6 * scale);
    ctx.quadraticCurveTo(topW * 1.15, 0, botW, botY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Soft paper ribs
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = Math.max(0.8, 1 * scale);
    ctx.beginPath();
    ctx.moveTo(0, topY);
    ctx.lineTo(0, botY);
    ctx.stroke();

    // Bottom bamboo rim
    ctx.beginPath();
    ctx.ellipse(0, botY, botW, 3.2 * scale, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#92400E';
    ctx.fill();

    // Flickering inner flame core
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, botY - 4 * scale, Math.max(2, 5.2 * scale * flicker), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
