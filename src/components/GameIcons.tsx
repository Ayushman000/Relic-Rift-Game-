import React from 'react';
import { AFFINITY_META, getAffinityMeta, getRarityMeta } from '../game/catalog';
import { RelicAffinity, RelicRarity } from '../game/types';

export function ShardIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 2L19.5 9.5L12 22L4.5 9.5L12 2Z"
        fill="#F59E0B"
        stroke="#FDE68A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M12 2L15.2 9.5L12 22L8.8 9.5L12 2Z" fill="#FBBF24" />
      <path d="M4.5 9.5H19.5" stroke="#FEF3C7" strokeWidth="1.2" strokeOpacity="0.8" />
    </svg>
  );
}

export function DustIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 3L14.4 9.6L21 12L14.4 14.4L12 21L9.6 14.4L3 12L9.6 9.6L12 3Z"
        fill="#C084FC"
        stroke="#F3E8FF"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="18.5" cy="5.5" r="1.5" fill="#E879F9" />
      <circle cx="5.5" cy="18.5" r="1.2" fill="#A855F7" />
    </svg>
  );
}

export function AffinityBadgeIcon({
  affinity,
  className = 'w-3.5 h-3.5',
}: {
  affinity: RelicAffinity;
  className?: string;
}) {
  const color = AFFINITY_META[affinity]?.color ?? '#F59E0B';
  if (affinity === 'solar') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="4.5" fill={color} />
        <path
          d="M12 2V5M12 19V22M2 12H5M19 12H22M4.9 4.9L7.1 7.1M16.9 16.9L19.1 19.1M19.1 4.9L16.9 7.1M7.1 16.9L4.9 19.1"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (affinity === 'void') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"
          fill={color}
          stroke="#F3E8FF"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (affinity === 'cyber') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M13 2L4 14H12L11 22L20 10H12L13 2Z"
          fill={color}
          stroke="#E0F2FE"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  // glitch
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 7H14V11H8V17H20M16 7H20V13H12"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function RelicGlyph({
  rarity,
  affinity,
  className = 'w-9 h-9',
}: {
  rarity: RelicRarity;
  affinity?: RelicAffinity;
  className?: string;
}) {
  const meta = getRarityMeta(rarity);
  const stroke = meta.color;
  const accent = affinity ? getAffinityMeta(affinity).color : stroke;

  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="8"
        fill={meta.bgTint}
        stroke={meta.borderTint}
        strokeWidth="1.5"
      />
      {rarity === 'common' && (
        <>
          <polygon
            points="20,8 30,14 30,26 20,32 10,26 10,14"
            fill="rgba(15, 23, 42, 0.72)"
            stroke={stroke}
            strokeWidth="2"
          />
          <circle cx="20" cy="20" r="4.5" fill={accent} />
        </>
      )}
      {rarity === 'rare' && (
        <>
          <polygon
            points="20,6 32,20 20,34 8,20"
            fill="rgba(15, 23, 42, 0.72)"
            stroke={stroke}
            strokeWidth="2"
          />
          <polygon points="20,12 26,20 20,28 14,20" fill={accent} fillOpacity="0.88" />
        </>
      )}
      {rarity === 'epic' && (
        <>
          <polygon
            points="20,6 24,15 34,16 26,23 28,33 20,28 12,33 14,23 6,16 16,15"
            fill="rgba(15, 23, 42, 0.76)"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="20" r="4" fill={accent} />
        </>
      )}
      {rarity === 'legendary' && (
        <>
          <path
            d="M8 27L11 13L17 19L20 10L23 19L29 13L32 27H8Z"
            fill="rgba(15, 23, 42, 0.78)"
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="10" y="29" width="20" height="3" rx="1.5" fill={accent} />
          <circle cx="20" cy="20" r="3" fill="#FEF3C7" />
        </>
      )}
      {rarity === 'mythic' && (
        <>
          <polygon
            points="20,5 25,13 35,14 28,21 31,32 20,27 9,32 12,21 5,14 15,13"
            fill="rgba(24, 12, 26, 0.85)"
            stroke="#FB7185"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon points="20,11 25,20 20,29 15,20" fill={accent} fillOpacity="0.9" />
          <circle cx="20" cy="20" r="3" fill="#FFF1F2" />
        </>
      )}
      {rarity === 'corrupted' && (
        <>
          <polygon
            points="20,5 33,12 29,28 20,35 11,28 7,12"
            fill="rgba(30, 8, 18, 0.9)"
            stroke="#F43F5E"
            strokeWidth="2"
          />
          <path
            d="M12 13L28 27M28 13L12 27"
            stroke="#FB7185"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="4.5" fill="#F43F5E" stroke="#FFE4E6" strokeWidth="1.2" />
        </>
      )}
    </svg>
  );
}
