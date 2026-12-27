import React, { useMemo } from 'react';
import { WatermarkAnimationConfig } from '../types';
import { hexToRgbaSafe } from './animationDrawers';

interface WatermarkBannerOverlayProps {
  config: WatermarkAnimationConfig;
}

export const WatermarkBannerOverlay: React.FC<WatermarkBannerOverlayProps> = ({ config }) => {
  const displayText = (config.text || '').trim() || 'Happy New Year!';
  const speed = Math.max(0.2, Math.min(3.0, config.speed || 1.0));
  const sizeScale = Math.max(0.6, Math.min(2.0, config.size || 1.0));
  const alpha = Math.max(0.05, Math.min(0.85, config.transparency ?? 0.16));
  const color = config.color || '#6366F1';

  const diagonalDataUri = useMemo(() => {
    const escaped = displayText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    const fontSize = Math.round(20 * sizeScale);
    const tileW = Math.max(260, Math.round(displayText.length * fontSize * 0.85 + 110));
    const tileH = Math.max(150, Math.round(135 * sizeScale));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}" viewBox="0 0 ${tileW} ${tileH}"><g transform="translate(${tileW / 2}, ${tileH / 2}) rotate(-24)"><text x="0" y="0" text-anchor="middle" dominant-baseline="middle" fill="${color}" fill-opacity="${alpha}" font-family="system-ui, -apple-system, sans-serif" font-weight="700" font-size="${fontSize}px" letter-spacing="1.5">${escaped}</text></g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, [displayText, color, alpha, sizeScale]);

  if (config.style === 'marquee') {
    const durationSec = Math.max(6, Math.round(22 / speed));
    const fontPx = Math.round(13 * sizeScale);
    const bgTint = hexToRgbaSafe(color, Math.min(0.22, alpha * 0.65));
    const borderTint = hexToRgbaSafe(color, Math.min(0.42, alpha * 1.15));
    const textTint = hexToRgbaSafe(color, Math.min(1, Math.max(0.45, alpha + 0.35)));
    const repeated = Array.from({ length: 8 }, () => displayText);

    return (
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none select-none z-40 overflow-hidden">
        {/* Top festive ribbon */}
        <div
          className="absolute top-14 sm:top-16 inset-x-0 overflow-hidden py-1.5 border-y backdrop-blur-[2px]"
          style={{
            backgroundColor: bgTint,
            borderColor: borderTint,
          }}
        >
          <div
            className="animate-watermark-marquee items-center whitespace-nowrap"
            style={{ animationDuration: `${durationSec}s` }}
          >
            {repeated.map((txt, idx) => (
              <span
                key={`top-${idx}`}
                className="font-bold tracking-wider uppercase px-8 inline-flex items-center gap-4"
                style={{ fontSize: `${fontPx}px`, color: textTint }}
              >
                <span>{txt}</span>
                <span className="opacity-50">✦</span>
              </span>
            ))}
          </div>
        </div>

        {/* Bottom subtle ribbon (above mobile bottom nav) */}
        <div
          className="absolute bottom-20 md:bottom-0 inset-x-0 overflow-hidden py-1.5 border-t backdrop-blur-[2px]"
          style={{
            backgroundColor: bgTint,
            borderColor: borderTint,
          }}
        >
          <div
            className="animate-watermark-marquee items-center whitespace-nowrap"
            style={{
              animationDuration: `${Math.round(durationSec * 1.18)}s`,
              animationDirection: 'reverse',
            }}
          >
            {repeated.map((txt, idx) => (
              <span
                key={`bot-${idx}`}
                className="font-bold tracking-wider uppercase px-8 inline-flex items-center gap-4"
                style={{ fontSize: `${fontPx}px`, color: textTint }}
              >
                <span>{txt}</span>
                <span className="opacity-50">✦</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (config.style === 'center') {
    const fontPx = Math.round(Math.min(72, 42 * sizeScale));
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none z-40 flex items-center justify-center overflow-hidden p-8"
      >
        <div
          className="animate-watermark-center text-center font-black tracking-widest uppercase leading-tight max-w-4xl break-words"
          style={{
            fontSize: `clamp(24px, ${Math.round(fontPx * 0.9)}px, ${fontPx}px)`,
            color: hexToRgbaSafe(color, alpha),
            textShadow: `0 2px 24px ${hexToRgbaSafe(color, alpha * 0.25)}`,
          }}
        >
          {displayText}
        </div>
      </div>
    );
  }

  if (config.style === 'corners') {
    const fontPx = Math.round(13 * sizeScale);
    const bgTint = hexToRgbaSafe(color, Math.min(0.24, alpha * 0.7));
    const borderTint = hexToRgbaSafe(color, Math.min(0.5, alpha * 1.4));
    const textTint = hexToRgbaSafe(color, Math.min(1, Math.max(0.55, alpha + 0.45)));

    return (
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none select-none z-40 overflow-hidden">
        <div
          className="absolute top-20 right-4 max-w-[260px] px-4 py-2 rounded-2xl border backdrop-blur-xs font-bold tracking-wide shadow-sm"
          style={{
            fontSize: `${fontPx}px`,
            backgroundColor: bgTint,
            borderColor: borderTint,
            color: textTint,
          }}
        >
          {displayText}
        </div>
        <div
          className="absolute bottom-24 md:bottom-6 left-4 max-w-[260px] px-4 py-2 rounded-2xl border backdrop-blur-xs font-bold tracking-wide shadow-sm"
          style={{
            fontSize: `${fontPx}px`,
            backgroundColor: bgTint,
            borderColor: borderTint,
            color: textTint,
          }}
        >
          {displayText}
        </div>
      </div>
    );
  }

  // Default: tiled diagonal watermark grid with gentle drift
  const driftDurationSec = Math.max(10, Math.round(28 / speed));
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none select-none z-40"
      style={{
        backgroundImage: diagonalDataUri,
        backgroundRepeat: 'repeat',
        animation: `watermarkDiagonalDrift ${driftDurationSec}s linear infinite`,
      }}
    />
  );
};
