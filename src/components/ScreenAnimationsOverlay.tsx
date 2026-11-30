import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getCachedAnimationSettings,
  subscribeToScreenAnimationSettings,
} from '../services/animationSettingsService';
import { FireworksStyle, LampStyle, ScreenAnimationSettings, SnowStyle } from '../types';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedMul: number;
  phase: number;
  swayAmp: number;
  swaySpeed: number;
  rotation: number;
  rotSpeed: number;
  variant: 0 | 1 | 2;
}

interface FireworkRocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  secondaryColor: string;
  style: FireworksStyle;
  trail: Array<{ x: number; y: number }>;
}

interface FireworkParticle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  gravity: number;
  drag: number;
  size: number;
  color: string;
  sparkle: boolean;
  canSubBurst?: boolean;
}

const JEWEL_COLORS = [
  '#EF4444', // Ruby Crimson
  '#F59E0B', // Royal Gold
  '#2563EB', // Sapphire Blue
  '#10B981', // Emerald
  '#8B5CF6', // Amethyst Violet
  '#EC4899', // Magenta Rose
  '#06B6D4', // Cyan Spark
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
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

function drawSixPointSnowflake(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rotation: number,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';

  // Crisp cool-ice rim aura so flakes read well on both white cards & dark navbars
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.72)';
  ctx.lineWidth = Math.max(1.6, r * 0.24);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    if (r >= 6) {
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(-r * 0.26, -r * 0.78);
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(r * 0.26, -r * 0.78);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1, r * 0.14);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    if (r >= 6) {
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(-r * 0.26, -r * 0.78);
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(r * 0.26, -r * 0.78);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawCrystalStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rotation: number,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const outerX = Math.cos(angle) * r;
    const outerY = Math.sin(angle) * r;
    const innerAngle = angle + Math.PI / 4;
    const innerX = Math.cos(innerAngle) * (r * 0.34);
    const innerY = Math.sin(innerAngle) * (r * 0.34);
    if (i === 0) ctx.moveTo(outerX, outerY);
    else ctx.lineTo(outerX, outerY);
    ctx.lineTo(innerX, innerY);
  }
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  ctx.lineWidth = Math.max(0.9, r * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSoftSnowOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.55, 'rgba(224, 242, 254, 0.88)');
  grad.addColorStop(1, 'rgba(147, 197, 253, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const LampVectorGraphic: React.FC<{
  style: LampStyle;
  color: string;
  brightness: number;
}> = ({ style, color, brightness }) => {
  const flameScale = Math.max(0.65, Math.min(1.45, 0.75 + brightness * 0.32));

  if (style === 'lantern') {
    return (
      <svg viewBox="0 0 110 132" className="w-full h-full drop-shadow-md" fill="none">
        {/* Top ring & cap */}
        <circle cx="55" cy="11" r="6" stroke="#B45309" strokeWidth="3" />
        <path d="M36 27 C38 18, 72 18, 74 27 Z" fill="#92400E" />
        <rect x="28" y="27" width="54" height="7" rx="3.5" fill="#B45309" />
        {/* Glass chamber */}
        <path
          d="M32 34 L78 34 L73 98 L37 98 Z"
          fill={hexToRgba(color, Math.min(0.42, 0.14 + brightness * 0.14))}
          stroke="#B45309"
          strokeWidth="3"
        />
        {/* Lattice ribs */}
        <line x1="45" y1="34" x2="46" y2="98" stroke="#92400E" strokeWidth="1.8" strokeOpacity="0.6" />
        <line x1="65" y1="34" x2="64" y2="98" stroke="#92400E" strokeWidth="1.8" strokeOpacity="0.6" />
        {/* Inner Candle */}
        <rect x="49" y="72" width="12" height="24" rx="2" fill="#FEF3C7" />
        {/* Animated Flame */}
        <g
          className="animate-lamp-flame"
          style={{
            transformOrigin: '55px 72px',
            transform: `scale(${flameScale})`,
          }}
        >
          <path
            d="M55 47 C62 56, 62 68, 55 72 C48 68, 48 56, 55 47 Z"
            fill={color}
          />
          <path
            d="M55 54 C59 60, 59 67, 55 70 C51 67, 51 60, 55 54 Z"
            fill="#FEF9C3"
          />
        </g>
        {/* Pedestal base */}
        <rect x="30" y="98" width="50" height="7" rx="3" fill="#B45309" />
        <path d="M36 105 L74 105 L78 115 L32 115 Z" fill="#78350F" />
      </svg>
    );
  }

  if (style === 'diya') {
    return (
      <svg viewBox="0 0 110 110" className="w-full h-full drop-shadow-md" fill="none">
        {/* Flame */}
        <g
          className="animate-lamp-flame"
          style={{ transformOrigin: '55px 56px', transform: `scale(${flameScale})` }}
        >
          <path d="M55 20 C65 34, 65 49, 55 56 C45 49, 45 34, 55 20 Z" fill={color} />
          <path d="M55 30 C60 39, 60 49, 55 54 C50 49, 50 39, 55 30 Z" fill="#FEF9C3" />
        </g>
        {/* Oil pool glow */}
        <ellipse
          cx="55"
          cy="62"
          rx="27"
          ry="7"
          fill={hexToRgba(color, 0.55)}
          stroke="#9A3412"
          strokeWidth="2"
        />
        {/* Sculpted terracotta diya bowl */}
        <path
          d="M22 62 C25 87, 85 87, 88 62 C76 68, 34 68, 22 62 Z"
          fill="url(#diyaClay)"
          stroke="#7C2D12"
          strokeWidth="2.5"
        />
        <path d="M38 82 L72 82 L76 90 L34 90 Z" fill="#7C2D12" />
        <defs>
          <linearGradient id="diyaClay" x1="22" y1="62" x2="88" y2="85" gradientUnits="userSpaceOnUse">
            <stop stopColor="#EA580C" />
            <stop offset="0.55" stopColor="#C2410C" />
            <stop offset="1" stopColor="#7C2D12" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  if (style === 'beacon') {
    return (
      <svg viewBox="0 0 110 120" className="w-full h-full drop-shadow-md" fill="none">
        {/* Glowing Glass Dome */}
        <circle
          cx="55"
          cy="52"
          r="29"
          fill={hexToRgba(color, Math.min(0.48, 0.18 + brightness * 0.18))}
          stroke="#E2E8F0"
          strokeWidth="2.5"
        />
        <g className="animate-lamp-halo" style={{ transformOrigin: '55px 52px' }}>
          <circle cx="55" cy="52" r="17" fill={color} fillOpacity="0.85" />
          <circle cx="55" cy="52" r="9" fill="#FEF9C3" />
        </g>
        {/* Brushed Brass & Slate Base */}
        <rect x="34" y="79" width="42" height="8" rx="4" fill="#D97706" />
        <path d="M30 87 L80 87 L85 101 L25 101 Z" fill="#1E293B" />
      </svg>
    );
  }

  // Default: Traditional Brass Oil Lamp (Pahana)
  return (
    <svg viewBox="0 0 110 138" className="w-full h-full drop-shadow-md" fill="none">
      {/* Dual radiant flames */}
      <g
        className="animate-lamp-flame"
        style={{ transformOrigin: '32px 54px', transform: `scale(${flameScale * 0.92})` }}
      >
        <path d="M32 32 C38 41, 38 50, 32 54 C26 50, 26 41, 32 32 Z" fill={color} />
        <path d="M32 39 C35.5 44, 35.5 49, 32 52 C28.5 49, 28.5 44, 32 39 Z" fill="#FEF9C3" />
      </g>
      <g
        className="animate-lamp-flame"
        style={{ transformOrigin: '78px 54px', transform: `scale(${flameScale * 0.92})` }}
      >
        <path d="M78 32 C84 41, 84 50, 78 54 C72 50, 72 41, 78 32 Z" fill={color} />
        <path d="M78 39 C81.5 44, 81.5 49, 78 52 C74.5 49, 74.5 44, 78 39 Z" fill="#FEF9C3" />
      </g>
      {/* Center Finial Crest Spire */}
      <path d="M55 12 L59 31 L55 37 L51 31 Z" fill="url(#brassGrad)" />
      <circle cx="55" cy="11" r="3" fill="#FDE68A" />
      <rect x="51" y="37" width="8" height="20" rx="3" fill="url(#brassGrad)" />
      {/* Sculpted Brass Oil Bowl */}
      <path
        d="M20 55 C28 57, 42 54, 55 54 C68 54, 82 57, 90 55 C84 68, 69 72, 55 72 C41 72, 26 68, 20 55 Z"
        fill="url(#brassGrad)"
        stroke="#92400E"
        strokeWidth="2"
      />
      {/* Tiered Pedestal Stem */}
      <rect x="50" y="72" width="10" height="32" rx="3" fill="url(#brassGrad)" />
      <ellipse cx="55" cy="86" rx="11" ry="3.5" fill="#F59E0B" stroke="#92400E" strokeWidth="1.5" />
      {/* Wide Stepped Base */}
      <path d="M35 104 L75 104 L83 116 L27 116 Z" fill="url(#brassGrad)" stroke="#92400E" strokeWidth="2" />
      <rect x="23" y="116" width="64" height="6" rx="3" fill="#78350F" />
      <defs>
        <linearGradient id="brassGrad" x1="25" y1="30" x2="85" y2="115" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FDE68A" />
          <stop offset="0.45" stopColor="#F59E0B" />
          <stop offset="1" stopColor="#B45309" />
        </linearGradient>
      </defs>
    </svg>
  );
};

interface ScreenAnimationsOverlayProps {
  suppressed?: boolean;
}

export const ScreenAnimationsOverlay: React.FC<ScreenAnimationsOverlayProps> = ({
  suppressed = false,
}) => {
  const [config, setConfig] = useState<ScreenAnimationSettings>(() =>
    getCachedAnimationSettings()
  );
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const configRef = useRef<ScreenAnimationSettings>(config);
  const [lampPulseBoost, setLampPulseBoost] = useState(false);
  const [lampIntervalActive, setLampIntervalActive] = useState(true);

  const canvasActive = !suppressed && (config.snow.enabled || config.fireworks.enabled);

  useEffect(() => {
    return subscribeToScreenAnimationSettings((next) => {
      setConfig(next);
      configRef.current = next;
    });
  }, []);

  // Lamp periodic interval controller
  useEffect(() => {
    const lamp = config.lamp;
    if (suppressed || !lamp.enabled) {
      setLampIntervalActive(false);
      return;
    }
    if (lamp.intervalSeconds <= 0) {
      setLampIntervalActive(true);
      return;
    }

    const periodMs = Math.max(2000, lamp.intervalSeconds * 1000);
    const activeDurationMs = Math.min(6000, Math.max(2200, periodMs * 0.5));
    let offTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerCycle = () => {
      setLampIntervalActive(true);
      if (offTimer) clearTimeout(offTimer);
      offTimer = setTimeout(() => {
        setLampIntervalActive(false);
      }, activeDurationMs);
    };

    triggerCycle();
    const intervalHandle = setInterval(triggerCycle, periodMs);

    return () => {
      clearInterval(intervalHandle);
      if (offTimer) clearTimeout(offTimer);
    };
  }, [suppressed, config.lamp.enabled, config.lamp.intervalSeconds]);

  // Manual Lamp Shine Pulse trigger from Settings
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onPulse = () => {
      if (suppressed) return;
      setLampIntervalActive(true);
      setLampPulseBoost(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setLampPulseBoost(false);
      }, 2800);
    };
    window.addEventListener('ot-lamp-pulse', onPulse);
    return () => {
      window.removeEventListener('ot-lamp-pulse', onPulse);
      if (timer) clearTimeout(timer);
    };
  }, [suppressed]);

  // Unified Canvas Loop for Snow Raining & Fireworks Showing
  useEffect(() => {
    if (!canvasActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const flakes: Snowflake[] = [];
    const createFlake = (randomY: boolean): Snowflake => ({
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -20 - Math.random() * 40,
      radius: 0.65 + Math.random() * 0.7,
      speedMul: 0.7 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      swayAmp: 0.35 + Math.random() * 0.85,
      swaySpeed: 0.6 + Math.random() * 1.1,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.025,
      variant: (Math.floor(Math.random() * 3) as 0 | 1 | 2),
    });

    const syncFlakeCount = () => {
      const target = Math.min(115, Math.max(42, Math.floor(width / 15)));
      while (flakes.length < target) flakes.push(createFlake(true));
      if (flakes.length > target) flakes.length = target;
    };
    syncFlakeCount();

    const rockets: FireworkRocket[] = [];
    const particles: FireworkParticle[] = [];

    const pickFireworkColors = (colorSetting: string): { primary: string; secondary: string } => {
      if (colorSetting === 'multicolor') {
        const p = JEWEL_COLORS[Math.floor(Math.random() * JEWEL_COLORS.length)];
        const s = JEWEL_COLORS[Math.floor(Math.random() * JEWEL_COLORS.length)];
        return { primary: p, secondary: s === p ? '#F59E0B' : s };
      }
      return { primary: colorSetting, secondary: '#FDE68A' };
    };

    const spawnRocket = () => {
      const fw = configRef.current.fireworks;
      if (!fw.enabled) return;
      const { primary, secondary } = pickFireworkColors(fw.color);
      const startX = width * (0.14 + Math.random() * 0.72);
      const targetY = height * (0.14 + Math.random() * 0.34);
      const ascentSpeed = (7.2 + Math.random() * 2.2) * fw.speed;
      rockets.push({
        x: startX,
        y: height + 10,
        vx: (Math.random() - 0.5) * 1.8 * fw.speed,
        vy: -ascentSpeed,
        targetY,
        color: primary,
        secondaryColor: secondary,
        style: fw.style,
        trail: [],
      });
    };

    const explodeRocket = (rocket: FireworkRocket) => {
      const fw = configRef.current.fireworks;
      const sizeMul = fw.size;
      const speedMul = fw.speed;
      const style = rocket.style;

      if (style === 'ring') {
        const outerCount = 30;
        const innerCount = 16;
        for (let i = 0; i < outerCount; i++) {
          const angle = (i / outerCount) * Math.PI * 2;
          const v = 3.8 * sizeMul * speedMul;
          particles.push({
            x: rocket.x,
            y: rocket.y,
            prevX: rocket.x,
            prevY: rocket.y,
            vx: Math.cos(angle) * v,
            vy: Math.sin(angle) * v,
            alpha: 1,
            decay: 0.015 * speedMul,
            gravity: 0.045,
            drag: 0.968,
            size: 2.6 * sizeMul,
            color: rocket.color,
            sparkle: i % 3 === 0,
          });
        }
        for (let i = 0; i < innerCount; i++) {
          const angle = (i / innerCount) * Math.PI * 2;
          const v = 2.0 * sizeMul * speedMul;
          particles.push({
            x: rocket.x,
            y: rocket.y,
            prevX: rocket.x,
            prevY: rocket.y,
            vx: Math.cos(angle) * v,
            vy: Math.sin(angle) * v,
            alpha: 1,
            decay: 0.018 * speedMul,
            gravity: 0.035,
            drag: 0.965,
            size: 2.1 * sizeMul,
            color: rocket.secondaryColor,
            sparkle: true,
          });
        }
        return;
      }

      if (style === 'starburst') {
        const branches = 5;
        const perBranch = 10;
        for (let b = 0; b < branches; b++) {
          const baseAngle = (b / branches) * Math.PI * 2 - Math.PI / 2;
          for (let j = 0; j < perBranch; j++) {
            const spread = (Math.random() - 0.5) * 0.28;
            const angle = baseAngle + spread;
            const v = (1.8 + (j / perBranch) * 3.8) * sizeMul * speedMul;
            particles.push({
              x: rocket.x,
              y: rocket.y,
              prevX: rocket.x,
              prevY: rocket.y,
              vx: Math.cos(angle) * v,
              vy: Math.sin(angle) * v,
              alpha: 1,
              decay: (0.013 + Math.random() * 0.008) * speedMul,
              gravity: 0.05,
              drag: 0.962,
              size: (2.2 + Math.random() * 1.4) * sizeMul,
              color: j % 2 === 0 ? rocket.color : rocket.secondaryColor,
              sparkle: true,
              canSubBurst: j === perBranch - 1,
            });
          }
        }
        return;
      }

      const isWillow = style === 'willow';
      const count = isWillow ? 44 : 52;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (1.2 + Math.random() * 4.1) * sizeMul * speedMul;
        particles.push({
          x: rocket.x,
          y: rocket.y,
          prevX: rocket.x,
          prevY: rocket.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          decay: isWillow
            ? (0.008 + Math.random() * 0.005) * speedMul
            : (0.013 + Math.random() * 0.008) * speedMul,
          gravity: isWillow ? 0.075 : 0.052,
          drag: isWillow ? 0.975 : 0.962,
          size: (isWillow ? 2.1 : 2.5) * sizeMul,
          color:
            fw.color === 'multicolor' && !isWillow && i % 4 === 0
              ? rocket.secondaryColor
              : rocket.color,
          sparkle: !isWillow && i % 3 === 0,
        });
      }
    };

    const pendingSpawnTimers = new Set<ReturnType<typeof setTimeout>>();

    const handleManualBurst = () => {
      spawnRocket();
      const timer = setTimeout(() => {
        pendingSpawnTimers.delete(timer);
        spawnRocket();
      }, 240);
      pendingSpawnTimers.add(timer);
    };
    window.addEventListener('ot-fireworks-burst', handleManualBurst);

    let lastFireworkSpawnAt = performance.now() - 3200; // burst shortly after enabling
    let lastTime = performance.now();
    const startTime = lastTime;
    let rafId = 0;

    const renderFrame = (now: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min(48, Math.max(8, now - lastTime)) / 16.666;
      lastTime = now;

      const current = configRef.current;
      const snow = current.snow;
      const fw = current.fireworks;

      if (!fw.enabled) {
        rockets.length = 0;
        particles.length = 0;
      }

      if (!snow.enabled && !fw.enabled) {
        ctx.clearRect(0, 0, width, height);
        return;
      }

      ctx.clearRect(0, 0, width, height);

      // 1. Snow Raining Layer
      if (snow.enabled) {
        syncFlakeCount();
        let cycleAlpha = 1;
        if (snow.intervalSeconds > 0) {
          const period = Math.max(5, snow.intervalSeconds);
          const activeWindow = Math.min(12, Math.max(3.5, period * 0.55));
          const elapsedSec = ((now - startTime) / 1000) % period;
          if (elapsedSec > activeWindow) {
            cycleAlpha = 0;
          } else if (elapsedSec < 1.2) {
            cycleAlpha = elapsedSec / 1.2;
          } else if (elapsedSec > activeWindow - 1.2) {
            cycleAlpha = Math.max(0, (activeWindow - elapsedSec) / 1.2);
          }
        }

        const timeSec = now / 1000;
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.y += 1.45 * snow.speed * f.speedMul * dt;
          f.x += Math.sin(timeSec * f.swaySpeed + f.phase) * f.swayAmp * snow.speed * 0.65 * dt;
          f.rotation += f.rotSpeed * snow.speed * dt;

          if (f.y > height + 24) {
            f.y = -20;
            f.x = Math.random() * width;
          }
          if (f.x > width + 24) f.x = -20;
          if (f.x < -24) f.x = width + 20;

          if (cycleAlpha <= 0.01) continue;

          const effectiveAlpha = Math.max(0.05, Math.min(1, snow.transparency * cycleAlpha));
          const effectiveR = Math.max(2, (snow.size * 0.5) * f.radius);
          const styleToDraw: SnowStyle =
            snow.style === 'mixed'
              ? f.variant === 0
                ? 'snowflake'
                : f.variant === 1
                ? 'soft'
                : 'crystal'
              : snow.style;

          if (styleToDraw === 'snowflake') {
            drawSixPointSnowflake(ctx, f.x, f.y, effectiveR, f.rotation, effectiveAlpha);
          } else if (styleToDraw === 'crystal') {
            drawCrystalStar(ctx, f.x, f.y, effectiveR, f.rotation, effectiveAlpha);
          } else {
            drawSoftSnowOrb(ctx, f.x, f.y, effectiveR, effectiveAlpha);
          }
        }
      }

      // 2. Fireworks Showing Layer
      if (fw.enabled) {
        const intervalMs = Math.max(1000, fw.intervalSeconds * 1000);
        if (now - lastFireworkSpawnAt >= intervalMs) {
          lastFireworkSpawnAt = now;
          spawnRocket();
          if (intervalMs >= 3000 && Math.random() > 0.45) {
            const timer = setTimeout(() => {
              pendingSpawnTimers.delete(timer);
              spawnRocket();
            }, 260);
            pendingSpawnTimers.add(timer);
          }
        }
      }

      // Update & draw ascending rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 7) r.trail.shift();

        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy += 0.055 * configRef.current.fireworks.speed * dt;

        // Draw rocket trail
        for (let t = 0; t < r.trail.length; t++) {
          const pt = r.trail[t];
          const progress = (t + 1) / r.trail.length;
          ctx.save();
          ctx.globalAlpha = progress * fw.transparency * 0.85;
          ctx.fillStyle = r.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, Math.max(1.2, 2.5 * fw.size * progress), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (r.y <= r.targetY || r.vy >= -0.8) {
          explodeRocket(r);
          rockets.splice(i, 1);
        }
      }

      // Update & draw burst particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.prevX = p.x;
        p.prevY = p.y;
        p.vx *= Math.pow(p.drag, dt);
        p.vy *= Math.pow(p.drag, dt);
        p.vy += p.gravity * fw.speed * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.alpha -= p.decay * dt;

        if (p.canSubBurst && p.alpha <= 0.48) {
          p.canSubBurst = false;
          for (let s = 0; s < 6; s++) {
            const ang = (s / 6) * Math.PI * 2;
            particles.push({
              x: p.x,
              y: p.y,
              prevX: p.x,
              prevY: p.y,
              vx: Math.cos(ang) * 1.9 * fw.size,
              vy: Math.sin(ang) * 1.9 * fw.size,
              alpha: 0.9,
              decay: 0.024 * fw.speed,
              gravity: 0.04,
              drag: 0.95,
              size: 1.8 * fw.size,
              color: '#F59E0B',
              sparkle: true,
            });
          }
        }

        if (p.alpha <= 0.02) {
          particles.splice(i, 1);
          continue;
        }

        const flicker = p.sparkle ? (Math.random() > 0.28 ? 1 : 0.45) : 1;
        const drawAlpha = Math.max(0, Math.min(1, p.alpha * fw.transparency * flicker));

        ctx.save();
        ctx.globalAlpha = drawAlpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.prevX, p.prevY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        // Crisp luminous core dot so fireworks pop vividly over light UI surfaces
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = drawAlpha * 0.72;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.size * 0.42), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      pendingSpawnTimers.forEach((timer) => clearTimeout(timer));
      pendingSpawnTimers.clear();
      window.removeEventListener('resize', resize);
      window.removeEventListener('ot-fireworks-burst', handleManualBurst);
      ctx.clearRect(0, 0, width, height);
    };
  }, [canvasActive]);

  const lamp = config.lamp;
  const lampActive = !suppressed && lamp.enabled;
  const effectiveLampOpacity = useMemo(() => {
    if (!lampActive) return 0;
    if (lampPulseBoost) return Math.min(1, lamp.transparency + 0.12);
    if (lamp.intervalSeconds > 0 && !lampIntervalActive) {
      return Math.max(0.14, lamp.transparency * 0.22);
    }
    return lamp.transparency;
  }, [lampActive, lamp.transparency, lamp.intervalSeconds, lampIntervalActive, lampPulseBoost]);

  const effectiveBrightness = lampPulseBoost ? Math.min(2.0, lamp.brightness * 1.35) : lamp.brightness;
  const haloSizePx = Math.round(136 * lamp.size * (0.75 + effectiveBrightness * 0.35));

  if (!canvasActive && !lampActive) {
    return null;
  }

  return (
    <>
      {/* Full-Screen Snow & Fireworks Canvas Overlay */}
      {canvasActive && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none select-none z-40"
        />
      )}

      {/* Corner Lamp Shining Overlay */}
      {lampActive && (
        <div
          aria-hidden="true"
          className="fixed bottom-24 md:bottom-6 right-4 md:right-6 z-40 pointer-events-none select-none transition-opacity duration-700"
          style={{
            opacity: effectiveLampOpacity,
          }}
        >
          <div
            className="relative flex items-end justify-end transition-transform duration-300"
            style={{
              width: `${Math.round(86 * lamp.size)}px`,
              height: `${Math.round(108 * lamp.size)}px`,
            }}
          >
            {/* Dynamic Radial Glow Halo */}
            <div
              className="absolute left-1/2 top-[34%] -translate-x-1/2 -translate-y-1/2 rounded-full animate-lamp-halo transition-all duration-500"
              style={{
                width: `${haloSizePx}px`,
                height: `${haloSizePx}px`,
                background: `radial-gradient(circle, ${hexToRgba(
                  lamp.color,
                  Math.min(0.85, 0.28 + effectiveBrightness * 0.28)
                )} 0%, ${hexToRgba(
                  lamp.color,
                  Math.min(0.45, 0.1 + effectiveBrightness * 0.15)
                )} 42%, ${hexToRgba(lamp.color, 0)} 74%)`,
                filter: `blur(${Math.round(8 + effectiveBrightness * 6)}px)`,
              }}
            />

            {/* Subtle Rotating Light Rays */}
            <div
              className="absolute left-1/2 top-[34%] -translate-x-1/2 -translate-y-1/2 rounded-full animate-spin-slow"
              style={{
                width: `${Math.round(haloSizePx * 0.92)}px`,
                height: `${Math.round(haloSizePx * 0.92)}px`,
                opacity: Math.min(0.75, 0.16 + effectiveBrightness * 0.25),
                background: `conic-gradient(from 0deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 0deg 16deg, transparent 16deg 60deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 60deg 76deg, transparent 76deg 120deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 120deg 136deg, transparent 136deg 180deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 180deg 196deg, transparent 196deg 240deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 240deg 256deg, transparent 256deg 300deg, ${hexToRgba(
                  lamp.color,
                  0.45
                )} 300deg 316deg, transparent 316deg 360deg)`,
                maskImage: 'radial-gradient(circle, black 12%, transparent 68%)',
                WebkitMaskImage: 'radial-gradient(circle, black 12%, transparent 68%)',
              }}
            />

            {/* Vector Lamp Graphic */}
            <div className="relative w-full h-full">
              <LampVectorGraphic
                style={lamp.style}
                color={lamp.color}
                brightness={effectiveBrightness}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
