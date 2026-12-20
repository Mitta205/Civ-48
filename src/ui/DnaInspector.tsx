import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Dna, Eye, Lock, Maximize2, ShieldAlert, X } from 'lucide-react';
import {
  AgeTier,
  BaseVectorMap,
  BuildingClass,
  ChassisType,
  CORE_BASES,
  CoreBase,
  FactionProfile,
  MatchParticipant,
  ResourceCost,
  UnitClass,
} from '../dna/genomeTypes';
import { bakeFactionSprites, blitSpriteToCanvas, SpriteSurface } from '../dna/spriteBaker';
import { HudEnemyIntelSummary } from '../engine/gameState';
import {
  Ctx2D,
  drawExtrudedPolygon,
  drawGroundShadow,
  drawIsoCylinder,
  drawIsoRing,
  drawIsoSpire,
  drawIsoStrut,
  makeRectPoly,
  makeRegularPoly,
  mixColors,
  projectIso,
  shadeColor,
  Vec2,
  withAlpha,
} from '../render/isoProjector';

export interface DnaInspectorProps {
  profile: FactionProfile;
  teamColor: string;
  roleLabel: string;
  selectedAge: AgeTier;
  onAgeChange: (age: AgeTier) => void;
  /** Optional 16-entry mask for in-game Genetic Fog of War */
  decryptedCodons?: boolean[];
  /** When true, renders full modal layout with age controls and chromosome matrix */
  modalMode?: boolean;
}

const AGE_ROMAN: Record<AgeTier, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const CHASSIS_NL: Record<ChassisType, string> = {
  bipedal: 'Tweebenig',
  insectoid: 'Insectoïde',
  hover: 'Zwevend',
  tracked: 'Rupsband',
};
const CHROM_TITLES = [
  'C1 · Morfologie',
  'C2 · Economie',
  'C3 · Krijgsleer',
  'C4 · Doctrine & AI',
] as const;
const CHROM_DECODE_HINTS = [
  'Visueel contact',
  'Spot gebouwen / economie',
  'Gevechtscontact / kills',
  'Tijdperk-overgang / Fort',
] as const;

const BASE_META: Record<
  CoreBase,
  {
    name: string;
    focus: string;
    color: string;
    terrain: string;
    hull: string;
    glow: string;
  }
> = {
  F: {
    name: 'Ferro',
    focus: 'Pantser & Melee',
    color: '#94A3B8',
    terrain: '#242A34',
    hull: '#7D8DA1',
    glow: '#E5A84B',
  },
  V: {
    name: 'Vita',
    focus: 'Regen & Biomassa',
    color: '#4ADE80',
    terrain: '#192C23',
    hull: '#4B8260',
    glow: '#4ADE80',
  },
  A: {
    name: 'Aether',
    focus: 'Bereik & Tech',
    color: '#38BDF8',
    terrain: '#182536',
    hull: '#5A89AD',
    glow: '#67E8F9',
  },
  K: {
    name: 'Kinetiek',
    focus: 'Snelheid & Charge',
    color: '#FBBF24',
    terrain: '#2D2419',
    hull: '#BA843B',
    glow: '#FCD34D',
  },
  S: {
    name: 'Structuur',
    focus: 'Gebouw-HP & Symmetrie',
    color: '#E2B46D',
    terrain: '#28231C',
    hull: '#C29D62',
    glow: '#F3D28B',
  },
  X: {
    name: 'Chaos',
    focus: 'Crits & Stekels',
    color: '#FB7185',
    terrain: '#2A1A20',
    hull: '#843F50',
    glow: '#FB7185',
  },
  O: {
    name: 'Oikos',
    focus: 'Oogst & Kosten',
    color: '#2DD4BF',
    terrain: '#192B29',
    hull: '#4A8E82',
    glow: '#5EEAD4',
  },
  N: {
    name: 'Nox',
    focus: 'Zicht & Hinderlaag',
    color: '#A78BFA',
    terrain: '#1F1A2E',
    hull: '#6B5A98',
    glow: '#C4B5FD',
  },
};

const UNIT_ORDER: UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
const BUILDING_ORDER: BuildingClass[] = ['nexus', 'house', 'barracks', 'tower', 'fort'];

export function formatMaskedDnaString(
  profile: FactionProfile,
  decryptedCodons?: boolean[]
): string {
  return profile.chromosomes
    .map((codons, cIdx) =>
      codons
        .map((codon, kIdx) => {
          const masked = decryptedCodons ? !decryptedCodons[cIdx * 4 + kIdx] : false;
          return masked ? '???' : codon.raw;
        })
        .join('.')
    )
    .join(':');
}

/* ============================================================================
   INLINE SVG RESOURCE SYMBOLS (Biomassa Leaf/Spore, Erts Ingot, Aether Prism)
   ============================================================================ */

export type ResourceKind = 'biomass' | 'ore' | 'aether' | 'pop';

export function ResourceIcon({
  kind,
  className = 'w-3.5 h-3.5',
}: {
  kind: ResourceKind;
  className?: string;
}) {
  if (kind === 'biomass') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={`${className} shrink-0`}
        aria-hidden="true"
      >
        <path
          d="M13.2 2.6C8.8 2.4 4.6 4.7 3.3 8.9C2.9 10.2 3.1 11.6 3.7 12.6C4.9 13.1 6.4 13.2 7.8 12.6C11.6 11.1 13.5 7.2 13.2 2.6Z"
          fill="#22C55E"
          fillOpacity="0.28"
          stroke="#4ADE80"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path
          d="M2.6 13.6C5.2 11 8.1 8.1 11.2 5"
          stroke="#86EFAC"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <circle cx="9.6" cy="6.6" r="1.15" fill="#BBF7D0" />
      </svg>
    );
  }
  if (kind === 'ore') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={`${className} shrink-0`}
        aria-hidden="true"
      >
        <polygon
          points="3.5,4.2 11.5,3.2 14,7.4 12.2,12.2 4.2,13 2,8.6"
          fill="#C8B99B"
          fillOpacity="0.24"
          stroke="#D8C9AA"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <polygon
          points="3.5,4.2 11.5,3.2 9.4,7.8 2,8.6"
          fill="#F0E6D2"
          fillOpacity="0.26"
        />
        <path
          d="M9.4 7.8L14 7.4M9.4 7.8L12.2 12.2M9.4 7.8L4.2 13"
          stroke="#B8893E"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'aether') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className={`${className} shrink-0`}
        aria-hidden="true"
      >
        <polygon
          points="8,1.5 13.3,8 8,14.5 2.7,8"
          fill="#38BDF8"
          fillOpacity="0.24"
          stroke="#56CCF2"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <polygon
          points="8,1.5 10.6,8 8,14.5 5.4,8"
          fill="#BAE6FD"
          fillOpacity="0.3"
        />
        <path
          d="M2.7 8H13.3"
          stroke="#7DD3FC"
          strokeWidth="0.95"
          strokeOpacity="0.85"
        />
      </svg>
    );
  }
  // pop
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <path
        d="M8 2.2L11.6 4.4V8.1C11.6 10.6 9.9 12.4 8 13.6C6.1 12.4 4.4 10.6 4.4 8.1V4.4L8 2.2Z"
        fill="#B8893E"
        fillOpacity="0.26"
        stroke="#D9AE5F"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M8 4.4V11.2M6 7.4H10" stroke="#F0D59B" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function ResourceCostInline({
  cost,
  resources,
  showZero = false,
  compact = false,
}: {
  cost: ResourceCost;
  resources?: ResourceCost;
  showZero?: boolean;
  compact?: boolean;
}) {
  const iconSize = compact ? 'w-3 h-3' : 'w-3.5 h-3.5';
  const textSize = compact ? 'text-[10px]' : 'text-[11px]';

  const items: Array<{ kind: 'biomass' | 'ore' | 'aether'; value: number; okClass: string; label: string }> = [
    { kind: 'biomass', value: cost.biomass, okClass: 'text-emerald-300', label: 'Biomassa' },
    { kind: 'ore', value: cost.ore, okClass: 'text-[#E3D7BF]', label: 'Erts' },
    { kind: 'aether', value: cost.aether, okClass: 'text-sky-300', label: 'Aether' },
  ];

  return (
    <div className={`flex items-center flex-wrap ${compact ? 'gap-1.5' : 'gap-2.5'} font-mono tabular-nums ${textSize}`}>
      {items.map((item) => {
        if (!showZero && item.value <= 0) return null;
        const sufficient = !resources || resources[item.kind] >= item.value;
        return (
          <span
            key={item.kind}
            title={`${item.label}: ${item.value}`}
            className={`inline-flex items-center gap-1 whitespace-nowrap ${
              sufficient ? item.okClass : 'text-rose-400 font-semibold'
            }`}
          >
            <ResourceIcon kind={item.kind} className={iconSize} />
            <span>{item.value}</span>
          </span>
        );
      })}
    </div>
  );
}

/* ============================================================================
   GENETIC DERIVATION HELPERS
   ============================================================================ */

interface DerivedGenetics {
  dominantBase: CoreBase;
  secondaryBase: CoreBase;
  pos2Base: CoreBase;
  symmetry: number;
  chassis: ChassisType;
  resonanceCount: number;
  palette: (typeof BASE_META)[CoreBase];
  secondaryPalette: (typeof BASE_META)[CoreBase];
  pos2Palette: (typeof BASE_META)[CoreBase];
}

function deriveFactionGenetics(profile: FactionProfile, age: AgeTier): DerivedGenetics {
  const mults = profile.ages[age].multipliers;
  const sorted = [...CORE_BASES].sort((a, b) => mults[b] - mults[a]);
  const dominantBase = sorted[0] ?? 'S';
  const secondaryBase = sorted[1] ?? 'F';

  // Tally Pos2 symbols across all 16 codons for Age III/IV physical mutations
  const pos2Counts: Record<CoreBase, number> = {
    F: 0,
    V: 0,
    A: 0,
    K: 0,
    S: 0,
    X: 0,
    O: 0,
    N: 0,
  };
  for (const chrom of profile.chromosomes) {
    for (const codon of chrom) {
      const sym = codon.symbols[2] as CoreBase;
      if (sym in pos2Counts) {
        pos2Counts[sym] += codon.isTriplet ? 2 : 1;
      }
    }
  }
  let pos2Base: CoreBase = dominantBase;
  let bestCount = -1;
  for (const b of CORE_BASES) {
    if (pos2Counts[b] > bestCount) {
      bestCount = pos2Counts[b];
      pos2Base = b;
    }
  }

  return {
    dominantBase,
    secondaryBase,
    pos2Base,
    symmetry: profile.morphology.symmetryScore,
    chassis: profile.morphology.chassis,
    resonanceCount: profile.resonances.length,
    palette: BASE_META[dominantBase],
    secondaryPalette: BASE_META[secondaryBase],
    pos2Palette: BASE_META[pos2Base],
  };
}

/* ============================================================================
   PROCEDURAL HERALDIC DNA COAT-OF-ARMS (WAPENSCHILD)
   ============================================================================ */

export function HeraldicCrest({
  profile,
  teamColor,
  size = 44,
  className = '',
}: {
  profile: FactionProfile;
  teamColor: string;
  size?: number;
  className?: string;
}) {
  const g = useMemo(() => deriveFactionGenetics(profile, 4), [profile]);
  const clipId = useMemo(
    () => `crest-${profile.factionName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}-${g.dominantBase}${g.secondaryBase}-${size}`,
    [profile.factionName, g.dominantBase, g.secondaryBase, size]
  );

  // Shield silhouette varies by symmetryScore (Regal symmetrical vs Jagged obsidian)
  const symmetric = g.symmetry >= 0.55;
  const shieldPath = symmetric
    ? 'M32 4 L54 11 L52 33 C51 45 42 54 32 60 C22 54 13 45 12 33 L10 11 Z'
    : 'M32 3 L56 9 L51 24 L56 34 L45 50 L32 61 L19 50 L8 34 L13 24 L8 9 Z';

  // Inner charge emblem per dominant base
  const renderCharge = () => {
    switch (g.dominantBase) {
      case 'F': // Bastion Anvil / Crossed Bars
        return (
          <g stroke="#F0D69A" strokeWidth="2.1" strokeLinejoin="round" fill={withAlpha(g.palette.color, 0.25)}>
            <path d="M21 20 H43 V31 L32 45 L21 31 Z" />
            <path d="M26 26 H38 M32 20 V39" stroke="#F6E3B6" strokeWidth="1.7" />
          </g>
        );
      case 'V': // Biogenetic Spore-Tree / Chalice
        return (
          <g fill="none" stroke="#86EFAC" strokeWidth="1.9" strokeLinecap="round">
            <path d="M32 46 V20" />
            <path d="M32 36 C24 34 21 27 23 20 C28 22 31 27 32 32" fill="#4ADE80" fillOpacity="0.24" />
            <path d="M32 36 C40 34 43 27 41 20 C36 22 33 27 32 32" fill="#4ADE80" fillOpacity="0.24" />
            <circle cx="32" cy="18" r="2.6" fill="#BBF7D0" stroke="none" />
          </g>
        );
      case 'A': // Astral Prism Halo
        return (
          <g fill="none" stroke="#7DD3FC" strokeWidth="1.8">
            <polygon points="32,15 44,32 32,49 20,32" fill="#38BDF8" fillOpacity="0.22" />
            <circle cx="32" cy="32" r="5.5" stroke="#E0F2FE" strokeWidth="1.4" />
            <path d="M18 32 H24 M40 32 H46" stroke="#F0D69A" strokeWidth="1.4" />
          </g>
        );
      case 'K': // Swept Wing Chevrons
        return (
          <g fill="none" stroke="#FCD34D" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 22 L32 33 L46 22" />
            <path d="M21 31 L32 41 L43 31" />
            <path d="M32 16 V46" stroke="#F6E3B6" strokeWidth="1.5" />
          </g>
        );
      case 'S': // Gilded Citadel Crown Spire
        return (
          <g fill="#E2B46D" fillOpacity="0.28" stroke="#F5D692" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M21 43 V26 L26 30 L32 17 L38 30 L43 26 V43 Z" />
            <line x1="20" y1="43" x2="44" y2="43" stroke="#FFF0C8" strokeWidth="2" />
          </g>
        );
      case 'X': // Fractured Obsidian Thorns
        return (
          <g fill="#FB7185" fillOpacity="0.26" stroke="#FDA4AF" strokeWidth="1.8" strokeLinejoin="round">
            <polygon points="32,14 37,27 48,25 38,35 43,47 32,39 21,47 26,35 16,25 27,27" />
          </g>
        );
      case 'O': // Interlocking Oikos Hex-Scales
        return (
          <g fill="none" stroke="#5EEAD4" strokeWidth="1.8" strokeLinejoin="round">
            <polygon points="32,16 42,22 42,34 32,40 22,34 22,22" fill="#2DD4BF" fillOpacity="0.2" />
            <polygon points="32,23 37,26 37,32 32,35 27,32 27,26" stroke="#F5D692" />
            <path d="M24 44 H40" stroke="#D9AE5F" strokeWidth="1.7" />
          </g>
        );
      case 'N': // Eclipse Crescent & Optic Eye
        return (
          <g fill="none" stroke="#C4B5FD" strokeWidth="1.9" strokeLinecap="round">
            <path d="M37 18 A13 13 0 1 0 37 46 A10 10 0 1 1 37 18 Z" fill="#A78BFA" fillOpacity="0.25" />
            <circle cx="35" cy="32" r="3" fill="#EDE9FE" stroke="none" />
          </g>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      aria-label={`Heraldisch wapenschild van ${profile.factionName}`}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={shieldPath} />
        </clipPath>
        <linearGradient id={`${clipId}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F2CE82" />
          <stop offset="48%" stopColor="#B8893E" />
          <stop offset="100%" stopColor="#5C4724" />
        </linearGradient>
      </defs>

      {/* Shield interior field divided by primary/secondary genes + team banner */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="64" height="64" fill="#101319" />
        {symmetric ? (
          <>
            <rect x="0" y="0" width="32" height="64" fill={withAlpha(teamColor, 0.24)} />
            <rect x="32" y="0" width="32" height="64" fill={withAlpha(g.secondaryPalette.color, 0.16)} />
            <path d="M0 16 L32 24 L64 16 V0 H0 Z" fill={withAlpha(teamColor, 0.36)} />
          </>
        ) : (
          <>
            <polygon points="0,0 64,0 0,64" fill={withAlpha(teamColor, 0.28)} />
            <polygon points="64,0 64,64 0,64" fill={withAlpha(g.palette.color, 0.18)} />
            <path d="M0 14 L38 28 L64 12" stroke={withAlpha('#B8893E', 0.45)} strokeWidth="1.5" fill="none" />
          </>
        )}
        {/* Chassis heraldic base bar */}
        {g.chassis === 'tracked' && (
          <path d="M12 49 H52" stroke="#B8893E" strokeWidth="2.5" strokeDasharray="4 2" />
        )}
        {g.chassis === 'hover' && (
          <ellipse cx="32" cy="50" rx="14" ry="3.2" fill="none" stroke={withAlpha(teamColor, 0.8)} strokeWidth="1.4" />
        )}
        {g.chassis === 'insectoid' && (
          <path d="M16 46 L24 51 M48 46 L40 51 M19 52 L27 55 M45 52 L37 55" stroke="#B8893E" strokeWidth="1.4" />
        )}
        {renderCharge()}
      </g>

      {/* Forged Bronze Outer Bevel & Inner Trim */}
      <path d={shieldPath} fill="none" stroke={`url(#${clipId}-rim)`} strokeWidth="2.4" strokeLinejoin="round" />
      <path
        d={shieldPath}
        fill="none"
        stroke={withAlpha(teamColor, 0.65)}
        strokeWidth="0.9"
        transform="translate(32 32) scale(0.89) translate(-32 -32)"
      />

      {/* Resonance Pips along Chief Crown */}
      {g.resonanceCount > 0 &&
        Array.from({ length: Math.min(3, g.resonanceCount) }).map((_, idx) => {
          const count = Math.min(3, g.resonanceCount);
          const ox = (idx - (count - 1) / 2) * 7.5;
          return (
            <polygon
              key={idx}
              points={`${32 + ox},7.5 ${34 + ox},9.8 ${32 + ox},12.1 ${30 + ox},9.8`}
              fill="#F5D692"
              stroke="#0B0D11"
              strokeWidth="0.6"
            />
          );
        })}
    </svg>
  );
}

/* ============================================================================
   2.5D MICRO-PROJECTOR ARCHITECTURE & UNIT RENDERERS (isoProjector.ts)
   ============================================================================ */

function drawPos2MutationOverlay(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  pos2Base: CoreBase,
  age: AgeTier,
  yaw: number,
  zBase: number,
  radius: number,
  teamColor: string,
  phase: number
) {
  if (age < 3) return;
  const full = age === 4;
  const scale = full ? 1.18 : 0.84;
  const mCol = BASE_META[pos2Base];

  switch (pos2Base) {
    case 'F': {
      // Riveted bastion armor cowls
      const plate = makeRectPoly(radius * 1.45 * scale, radius * 0.45 * scale, 0, -radius * 0.42, 2);
      drawExtrudedPolygon(ctx, plate, zBase, zBase + 6 * scale, yaw, { base: '#8B9BAE', rim: '#F2E5C4' }, cx, cy);
      if (full) {
        const crown = makeRectPoly(radius * 0.9, radius * 0.9, 0, 0, 2.5);
        drawExtrudedPolygon(ctx, crown, zBase + 3, zBase + 10, yaw, { base: '#B8893E', rim: '#FFF0C4' }, cx, cy);
      }
      break;
    }
    case 'V': {
      // Bioluminescent organic ribs / spores
      const count = full ? 5 : 3;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + phase * 0.15;
        const px = Math.cos(a) * radius * 0.72;
        const py = Math.sin(a) * radius * 0.72;
        drawIsoCylinder(
          ctx,
          px,
          py,
          2.2 * scale,
          zBase - 1,
          zBase + (6 + Math.sin(phase * 2.5 + i) * 1.4) * scale,
          yaw,
          { base: mCol.glow, top: '#BBF7D0', rim: '#FFFFFF' },
          cx,
          cy,
          { topRadius: 1.2 * scale, outlineWidth: 0.7 }
        );
      }
      break;
    }
    case 'A': {
      // Floating Aether energy halo
      const hoverZ = zBase + 6 + Math.sin(phase * 2.4) * 1.8;
      drawIsoRing(ctx, 0, 0, radius * 1.15 * scale, hoverZ, yaw, mCol.glow, full ? 1.8 : 1.3, cx, cy, 0.52);
      if (full) {
        drawIsoRing(ctx, 0, 0, radius * 0.75, hoverZ + 5.5, yaw, '#BAE6FD', 1.2, cx, cy, 0.45, true);
      }
      break;
    }
    case 'K': {
      // Swept arrow wings
      const span = radius * 1.6 * scale;
      const wingL: Vec2[] = [
        { x: -radius * 0.25, y: -radius * 0.3 },
        { x: -span, y: radius * 0.55 },
        { x: -radius * 0.45, y: radius * 0.45 },
      ];
      const wingR: Vec2[] = [
        { x: radius * 0.25, y: -radius * 0.3 },
        { x: span, y: radius * 0.55 },
        { x: radius * 0.45, y: radius * 0.45 },
      ];
      const pal = { base: '#D19A44', top: '#FCD34D', rim: '#FFF3C4' };
      drawExtrudedPolygon(ctx, wingL, zBase, zBase + 3.5 * scale, yaw, pal, cx, cy);
      drawExtrudedPolygon(ctx, wingR, zBase, zBase + 3.5 * scale, yaw, pal, cx, cy);
      break;
    }
    case 'S': {
      // Gilded symmetrical spires
      const spireBase = makeRegularPoly(radius * 0.32 * scale, 4, 0, 0);
      drawIsoSpire(
        ctx,
        spireBase,
        zBase,
        0,
        0,
        zBase + (full ? 18 : 11),
        yaw,
        { base: '#D9AE5F', rim: '#FFF6D6' },
        cx,
        cy
      );
      if (full) {
        const sOff = radius * 0.75;
        drawIsoSpire(ctx, makeRegularPoly(radius * 0.2, 4, -sOff, 0), zBase - 2, -sOff, 0, zBase + 10, yaw, { base: '#C89B4D' }, cx, cy);
        drawIsoSpire(ctx, makeRegularPoly(radius * 0.2, 4, sOff, 0), zBase - 2, sOff, 0, zBase + 10, yaw, { base: '#C89B4D' }, cx, cy);
      }
      break;
    }
    case 'X': {
      // Asymmetric obsidian spikes
      const spikes = full ? 4 : 2;
      for (let i = 0; i < spikes; i++) {
        const a = i * 1.7 + 0.4;
        const sx = Math.cos(a) * radius * 0.65;
        const sy = Math.sin(a) * radius * 0.65;
        const poly = makeRegularPoly(radius * 0.26, 3, sx, sy, 1, a);
        drawIsoSpire(
          ctx,
          poly,
          zBase - 1,
          sx * 1.45,
          sy * 1.45,
          zBase + (9 + (i % 2) * 6) * scale,
          yaw,
          { base: '#43202A', rim: '#FB7185' },
          cx,
          cy
        );
      }
      break;
    }
    case 'O': {
      // Twin harvest cylinders / cranes
      const off = radius * 0.62;
      drawIsoCylinder(ctx, -off, 0, 2.8 * scale, zBase - 1, zBase + 8 * scale, yaw, { base: '#4A9C8E', top: '#5EEAD4' }, cx, cy);
      drawIsoCylinder(ctx, off, 0, 2.8 * scale, zBase - 1, zBase + 8 * scale, yaw, { base: '#4A9C8E', top: '#5EEAD4' }, cx, cy);
      if (full) {
        drawIsoStrut(ctx, { x: -off, y: 0, z: zBase + 8 * scale }, { x: off, y: 0, z: zBase + 8 * scale }, 2.1, yaw, '#D9AE5F', cx, cy);
      }
      break;
    }
    case 'N': {
      // Shadow shroud & optic sensors
      drawIsoRing(ctx, 0, 0, radius * 1.05, zBase + 2, yaw, '#A78BFA', 1.4, cx, cy, 0.42, true);
      const eye = projectIso(radius * 0.35, 0, zBase + 5.5, yaw, cx, cy);
      ctx.save();
      ctx.fillStyle = '#DDD6FE';
      ctx.beginPath();
      ctx.arc(eye.x, eye.y, full ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha(teamColor, 0.8);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
      break;
    }
  }
}

function drawIsoBuilding25D(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  buildingClass: BuildingClass,
  g: DerivedGenetics,
  teamColor: string,
  age: AgeTier,
  phase: number,
  scale = 1,
  opts?: { isConstructed?: boolean; buildProgress?: number; highlight?: number }
) {
  const isConstructed = opts?.isConstructed ?? true;
  const buildProgress = opts?.buildProgress ?? 1;
  const ageScaleH = 0.82 + age * 0.14;
  const s = scale;
  const stonePal = { base: mixColors('#363B45', g.palette.hull, 0.46), rim: '#E7D1A4' };
  const bronzePal = { base: '#B8893E', top: '#D9AE5F', rim: '#FFF1C8' };
  const teamPal = { base: teamColor, rim: '#FFFFFF' };
  const darkPal = { base: '#1E222B', rim: '#7D5E2C' };

  const footprintR =
    buildingClass === 'nexus'
      ? 26 * s
      : buildingClass === 'fort'
      ? 24 * s
      : buildingClass === 'barracks'
      ? 21 * s
      : buildingClass === 'tower'
      ? 14 * s
      : 15 * s;

  // Ground shadow (always NW->SE)
  drawGroundShadow(ctx, cx, cy, footprintR * 1.15, footprintR * 1.1, 26 * s * ageScaleH, {
    opacity: 0.48,
  });

  // Optional highlight aura ring
  if (opts?.highlight && opts.highlight > 0.02) {
    drawIsoRing(ctx, 0, 0, footprintR * 1.28, 1, 0, '#D9AE5F', 1.6, cx, cy, 0.5 * opts.highlight);
  }

  // Under construction scaffolding
  if (!isConstructed) {
    const plinth = makeRegularPoly(footprintR, g.symmetry >= 0.55 ? 6 : 5, 0, 0);
    drawExtrudedPolygon(ctx, plinth, 0, 4 * s, 0, darkPal, cx, cy);
    const h = Math.max(4, 24 * s * buildProgress);
    const inner = makeRectPoly(footprintR * 1.1, footprintR * 1.1, 0, 0, 3 * s);
    drawExtrudedPolygon(ctx, inner, 4 * s, 4 * s + h, 0, stonePal, cx, cy, { topScale: 0.9 });
    // Bronze scaffold beams
    const d = footprintR * 0.72;
    drawIsoStrut(ctx, { x: -d, y: -d, z: 2 }, { x: -d, y: -d, z: h + 10 * s }, 1.6, 0, '#B8893E', cx, cy);
    drawIsoStrut(ctx, { x: d, y: -d, z: 2 }, { x: d, y: -d, z: h + 10 * s }, 1.6, 0, '#B8893E', cx, cy);
    drawIsoStrut(ctx, { x: -d, y: d, z: 2 }, { x: -d, y: d, z: h + 10 * s }, 1.6, 0, '#B8893E', cx, cy);
    drawIsoStrut(ctx, { x: d, y: d, z: 2 }, { x: d, y: d, z: h + 10 * s }, 1.6, 0, '#B8893E', cx, cy);
    return;
  }

  if (buildingClass === 'nexus') {
    const sides = g.symmetry >= 0.55 ? 8 : 6;
    const basePoly = makeRegularPoly(25 * s, sides, 0, 0, 1, Math.PI / sides);
    drawExtrudedPolygon(ctx, basePoly, 0, 7 * s, 0, darkPal, cx, cy, { topScale: 0.93 });

    const tier1H = (16 + age * 3.5) * s;
    const midPoly = makeRegularPoly(18.5 * s, sides, 0, 0, 1, Math.PI / sides);
    drawExtrudedPolygon(ctx, midPoly, 7 * s, tier1H, 0, stonePal, cx, cy, { topScale: 0.84 });

    // Age II+: Corner team-banner pylons
    if (age >= 2) {
      const pylonAngles = [0.25, 0.75, 1.25, 1.75].map((k) => k * Math.PI);
      for (const a of pylonAngles) {
        const px = Math.cos(a) * 19.5 * s;
        const py = Math.sin(a) * 19.5 * s;
        drawExtrudedPolygon(
          ctx,
          makeRectPoly(5.2 * s, 5.2 * s, px, py, 1 * s),
          5 * s,
          (14 + age * 2.8) * s,
          0,
          bronzePal,
          cx,
          cy,
          { topScale: 0.82 }
        );
        drawExtrudedPolygon(
          ctx,
          makeRectPoly(3.2 * s, 3.2 * s, px, py, 0.6 * s),
          (14 + age * 2.8) * s,
          (17 + age * 3.2) * s,
          0,
          teamPal,
          cx,
          cy
        );
      }
    }

    // Core Chamber & Glowing Conduit
    const coreTop = (24 + age * 4.5) * s;
    drawIsoCylinder(ctx, 0, 0, 9.5 * s, tier1H - 1, coreTop, 0, bronzePal, cx, cy, { topRadius: 7.4 * s });
    drawIsoCylinder(
      ctx,
      0,
      0,
      5.2 * s,
      coreTop - 1,
      coreTop + (5 + Math.sin(phase * 2.2) * 1.2) * s,
      0,
      { base: g.palette.glow, top: '#FFFFFF', rim: '#FFFFFF' },
      cx,
      cy,
      { topRadius: 3.4 * s }
    );

    // Age III & IV Pos2 Mutation Architecture
    drawPos2MutationOverlay(ctx, cx, cy, g.pos2Base, age, phase * 0.25, coreTop + 2 * s, 14 * s, teamColor, phase);

    // Age IV Apex Orbiting Relic Halo & Veins
    if (age === 4) {
      const haloZ = coreTop + 12 * s + Math.sin(phase * 2.1) * 1.5 * s;
      drawIsoRing(ctx, 0, 0, 17 * s, haloZ, 0, '#E8C272', 1.6, cx, cy, 0.52);
      drawIsoRing(ctx, 0, 0, 22 * s, 7.5 * s, 0, g.palette.glow, 1.3, cx, cy, 0.45, true);
    }
    return;
  }

  if (buildingClass === 'tower') {
    const plinth = makeRegularPoly(13.5 * s, g.symmetry >= 0.55 ? 8 : 5, 0, 0);
    drawExtrudedPolygon(ctx, plinth, 0, 6 * s, 0, darkPal, cx, cy, { topScale: 0.9 });

    const shaftH = (18 + age * 4.2) * s;
    drawExtrudedPolygon(
      ctx,
      makeRegularPoly(9.2 * s, 6, 0, 0),
      6 * s,
      shaftH,
      0,
      stonePal,
      cx,
      cy,
      { topScale: 0.78 }
    );

    // Age II+ Bronze Battlement Collar
    if (age >= 2) {
      drawExtrudedPolygon(
        ctx,
        makeRegularPoly(10.5 * s, 6, 0, 0),
        shaftH - 2 * s,
        shaftH + 2.5 * s,
        0,
        bronzePal,
        cx,
        cy
      );
    }

    // Slowly scanning 2.5D Turret Head
    const scanYaw = Math.sin(phase * 0.9) * 0.85 + 0.55;
    const headPoly = makeRectPoly(9.5 * s, 7.5 * s, 0, 0, 2 * s);
    drawExtrudedPolygon(ctx, headPoly, shaftH + 2 * s, shaftH + 8.5 * s, scanYaw, teamPal, cx, cy, {
      topScale: 0.85,
    });
    // Cannon / Crystal Barrel
    drawIsoStrut(
      ctx,
      { x: 2 * s, y: 0, z: shaftH + 5.8 * s },
      { x: (12 + age * 1.2) * s, y: 0, z: shaftH + 6.4 * s },
      2.6 * s,
      scanYaw,
      age >= 3 ? g.palette.glow : '#CBD5E1',
      cx,
      cy,
      '#FFFFFF'
    );

    drawPos2MutationOverlay(ctx, cx, cy, g.pos2Base, age, scanYaw, shaftH + 8.5 * s, 8.5 * s, teamColor, phase);
    return;
  }

  if (buildingClass === 'fort') {
    const wall = makeRectPoly(38 * s, 32 * s, 0, 0, 6 * s);
    drawExtrudedPolygon(ctx, wall, 0, (14 + age * 2.6) * s, 0, stonePal, cx, cy, { topScale: 0.86 });
    // 4 Corner Bastion Turrets
    const corners: Array<[number, number]> = [
      [-15 * s, -12 * s],
      [15 * s, -12 * s],
      [-15 * s, 12 * s],
      [15 * s, 12 * s],
    ];
    for (const [bx, by] of corners) {
      drawIsoCylinder(ctx, bx, by, 5.4 * s, 0, (20 + age * 3) * s, 0, bronzePal, cx, cy, { topRadius: 4.5 * s });
      drawIsoSpire(
        ctx,
        makeRegularPoly(4.6 * s, 6, bx, by),
        (20 + age * 3) * s,
        bx,
        by,
        (27 + age * 3.5) * s,
        0,
        teamPal,
        cx,
        cy
      );
    }
    drawPos2MutationOverlay(ctx, cx, cy, g.pos2Base, age, 0, (16 + age * 2.6) * s, 12 * s, teamColor, phase);
    return;
  }

  if (buildingClass === 'barracks') {
    const hall = makeRectPoly(34 * s, 24 * s, 0, 0, 4 * s);
    drawExtrudedPolygon(ctx, hall, 0, (11 + age * 2) * s, 0, stonePal, cx, cy, { topScale: 0.9 });
    const roof = makeRectPoly(24 * s, 16 * s, 0, -1 * s, 3 * s);
    drawExtrudedPolygon(ctx, roof, (11 + age * 2) * s, (16 + age * 2.5) * s, 0, bronzePal, cx, cy, {
      topScale: 0.78,
    });
    // Twin forge banners
    drawIsoCylinder(ctx, -11 * s, -7 * s, 3.2 * s, 8 * s, (21 + age * 2.2) * s, 0, teamPal, cx, cy, {
      topRadius: 2.3 * s,
    });
    drawIsoCylinder(ctx, 11 * s, -7 * s, 3.2 * s, 8 * s, (21 + age * 2.2) * s, 0, teamPal, cx, cy, {
      topRadius: 2.3 * s,
    });
    drawPos2MutationOverlay(ctx, cx, cy, g.pos2Base, age, 0, (16 + age * 2.5) * s, 10 * s, teamColor, phase);
    return;
  }

  // house (Sanctuary habitat)
  const houseBase = makeRegularPoly(14.5 * s, g.symmetry >= 0.55 ? 6 : 5, 0, 0);
  drawExtrudedPolygon(ctx, houseBase, 0, (9 + age * 1.5) * s, 0, stonePal, cx, cy, { topScale: 0.88 });
  drawIsoSpire(
    ctx,
    makeRegularPoly(12.2 * s, 6, 0, 0),
    (9 + age * 1.5) * s,
    0,
    0,
    (17 + age * 2.4) * s,
    0,
    age >= 2 ? bronzePal : teamPal,
    cx,
    cy
  );
  if (age >= 3) {
    drawIsoRing(ctx, 0, 0, 11 * s, (10 + age * 1.5) * s, 0, g.palette.glow, 1.2, cx, cy, 0.45);
  }
}

function drawIsoUnit25D(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  unitClass: UnitClass,
  g: DerivedGenetics,
  teamColor: string,
  age: AgeTier,
  yaw: number,
  phase: number,
  scale = 1,
  opts?: { stealthed?: boolean }
) {
  ctx.save();
  if (opts?.stealthed) ctx.globalAlpha = 0.52;

  const classScale =
    unitClass === 'apex'
      ? 1.38
      : unitClass === 'vanguard'
      ? 1.08
      : unitClass === 'worker'
      ? 0.88
      : unitClass === 'flanker'
      ? 0.96
      : 1.0;
  const s = scale * classScale;

  const hoverElev = g.chassis === 'hover' ? (5.2 + Math.sin(phase * 1.8) * 1.6) * s : 0;
  const strideBob =
    g.chassis === 'bipedal' || g.chassis === 'insectoid' ? Math.abs(Math.sin(phase * 2)) * 1.4 * s : 0;
  const z0 = hoverElev + strideBob;

  // Fixed NW -> SE Ground Shadow (never rotates light direction!)
  drawGroundShadow(ctx, cx, cy, 9.5 * s, 9 * s, 14 * s, {
    opacity: opts?.stealthed ? 0.25 : 0.44,
    elevation: hoverElev,
  });

  const hullPal = { base: mixColors('#3A414E', g.palette.hull, 0.55), rim: '#EFE0BE' };
  const bronzePal = { base: '#B8893E', top: '#DFAF5E', rim: '#FFF3CC' };
  const teamPal = { base: teamColor, rim: '#FFFFFF' };

  // 1. Animated Chassis Underbody
  if (g.chassis === 'hover') {
    drawIsoRing(ctx, 0, 0, 7.6 * s, 1.4 * s, yaw, g.palette.glow, 1.5, cx, cy, 0.55);
  } else if (g.chassis === 'tracked') {
    const treadPal = { base: '#252932', sideDark: '#12151B', rim: '#8C6C36' };
    drawExtrudedPolygon(ctx, makeRectPoly(12.5 * s, 3.8 * s, 0, -5.4 * s, 1 * s), 0, 4.2 * s, yaw, treadPal, cx, cy);
    drawExtrudedPolygon(ctx, makeRectPoly(12.5 * s, 3.8 * s, 0, 5.4 * s, 1 * s), 0, 4.2 * s, yaw, treadPal, cx, cy);
  } else if (g.chassis === 'insectoid') {
    for (let side = -1; side <= 1; side += 2) {
      for (let k = -1; k <= 1; k++) {
        const legSwing = Math.sin(phase * 2.4 + k * 1.8 + (side > 0 ? Math.PI : 0)) * 2.4 * s;
        drawIsoStrut(
          ctx,
          { x: k * 3.2 * s, y: side * 3.8 * s, z: z0 + 4 * s },
          { x: k * 4.5 * s + legSwing, y: side * 9.2 * s, z: 0.5 },
          1.45 * s,
          yaw,
          '#5C4724',
          cx,
          cy,
          '#D9AE5F'
        );
      }
    }
  } else {
    // bipedal articulated counter-phase stride
    const swing = Math.sin(phase * 2.2) * 3.4 * s;
    drawIsoStrut(ctx, { x: 0, y: -3 * s, z: z0 + 5.2 * s }, { x: swing, y: -3.5 * s, z: 0.5 }, 2.1 * s, yaw, '#4C5361', cx, cy);
    drawIsoStrut(ctx, { x: 0, y: 3 * s, z: z0 + 5.2 * s }, { x: -swing, y: 3.5 * s, z: 0.5 }, 2.1 * s, yaw, '#4C5361', cx, cy);
  }

  // 2. Unit Class Body & Armaments
  const bodyZBottom = z0 + (g.chassis === 'tracked' ? 3.2 * s : 4.2 * s);
  const bodyHeight = (unitClass === 'apex' ? 11.5 : unitClass === 'vanguard' ? 8.8 : 7.2) * s;
  const bodyZTop = bodyZBottom + bodyHeight;

  if (unitClass === 'flanker') {
    // Sleek arrow wedge chassis
    const wedge: Vec2[] = [
      { x: 9.5 * s, y: 0 },
      { x: -6.5 * s, y: -6.8 * s },
      { x: -4 * s, y: 0 },
      { x: -6.5 * s, y: 6.8 * s },
    ];
    drawExtrudedPolygon(ctx, wedge, bodyZBottom, bodyZTop, yaw, hullPal, cx, cy, { topScale: 0.82 });
    drawIsoStrut(
      ctx,
      { x: 2 * s, y: -4.8 * s, z: bodyZBottom + 3 * s },
      { x: 11.5 * s, y: -2.8 * s, z: bodyZBottom + 4 * s },
      1.8 * s,
      yaw,
      '#E2C27D',
      cx,
      cy
    );
    drawIsoStrut(
      ctx,
      { x: 2 * s, y: 4.8 * s, z: bodyZBottom + 3 * s },
      { x: 11.5 * s, y: 2.8 * s, z: bodyZBottom + 4 * s },
      1.8 * s,
      yaw,
      '#E2C27D',
      cx,
      cy
    );
  } else if (unitClass === 'worker') {
    drawExtrudedPolygon(ctx, makeRegularPoly(6.5 * s, 6, 0, 0), bodyZBottom, bodyZTop, yaw, hullPal, cx, cy, {
      topScale: 0.85,
    });
    // Rear resource canister + front harvest beam
    drawIsoCylinder(ctx, -4.5 * s, 0, 3.1 * s, bodyZBottom + 1 * s, bodyZTop + 2.5 * s, yaw, bronzePal, cx, cy);
    drawIsoStrut(
      ctx,
      { x: 5 * s, y: -2.5 * s, z: bodyZBottom + 3 * s },
      { x: 10.5 * s, y: -1 * s, z: bodyZBottom + 2.2 * s },
      1.6 * s,
      yaw,
      '#D9AE5F',
      cx,
      cy
    );
    drawIsoStrut(
      ctx,
      { x: 5 * s, y: 2.5 * s, z: bodyZBottom + 3 * s },
      { x: 10.5 * s, y: 1 * s, z: bodyZBottom + 2.2 * s },
      1.6 * s,
      yaw,
      '#D9AE5F',
      cx,
      cy
    );
  } else if (unitClass === 'ranged') {
    drawExtrudedPolygon(ctx, makeRectPoly(10.5 * s, 8.8 * s, -0.8 * s, 0, 2.2 * s), bodyZBottom, bodyZTop, yaw, hullPal, cx, cy, {
      topScale: 0.84,
    });
    // Long rail / prism barrel
    drawIsoStrut(
      ctx,
      { x: 1.5 * s, y: 0, z: bodyZTop - 1.5 * s },
      { x: (13.5 + age * 0.9) * s, y: 0, z: bodyZTop + 0.5 * s },
      2.3 * s,
      yaw,
      age >= 2 ? g.palette.glow : '#CBD5E1',
      cx,
      cy,
      '#FFFFFF'
    );
  } else {
    // vanguard or apex
    drawExtrudedPolygon(
      ctx,
      makeRectPoly(11 * s, 10.5 * s, 0, 0, 2.5 * s),
      bodyZBottom,
      bodyZTop,
      yaw,
      hullPal,
      cx,
      cy,
      { topScale: 0.86 }
    );
    // Front bulwark shield
    drawExtrudedPolygon(
      ctx,
      makeRectPoly(3 * s, 9.5 * s, 6.2 * s, 0, 0.8 * s),
      bodyZBottom - 0.5 * s,
      bodyZTop + 1.5 * s,
      yaw,
      age >= 2 ? bronzePal : hullPal,
      cx,
      cy
    );
    // Heavy spear / blade
    drawIsoStrut(
      ctx,
      { x: 2 * s, y: 5.5 * s, z: bodyZBottom + 3.5 * s },
      { x: 13.5 * s, y: 4.5 * s, z: bodyZTop + 1 * s },
      2.1 * s,
      yaw,
      age >= 3 ? g.palette.glow : '#E5C682',
      cx,
      cy
    );
  }

  // Team Crest / Head Cap (and Age II+ Shoulder Pauldrons)
  drawIsoCylinder(ctx, 0.5 * s, 0, 4.1 * s, bodyZTop - 0.5, bodyZTop + 3.4 * s, yaw, teamPal, cx, cy, {
    topRadius: 3.1 * s,
  });
  if (age >= 2) {
    drawExtrudedPolygon(ctx, makeRectPoly(4.4 * s, 3.2 * s, -0.5 * s, -6.2 * s, 0.8 * s), bodyZTop - 3 * s, bodyZTop + 1.2 * s, yaw, bronzePal, cx, cy);
    drawExtrudedPolygon(ctx, makeRectPoly(4.4 * s, 3.2 * s, -0.5 * s, 6.2 * s, 0.8 * s), bodyZTop - 3 * s, bodyZTop + 1.2 * s, yaw, bronzePal, cx, cy);
  }

  // Age III & IV Pos2 Physical Mutation
  if (age >= 3) {
    drawPos2MutationOverlay(ctx, cx, cy, g.pos2Base, age, yaw, bodyZTop + 2.5 * s, 5.8 * s, teamColor, phase);
  }

  ctx.restore();
}

/* ============================================================================
   LIVE 2.5D ENTITY PORTRAIT CANVAS (Used in CommandHud & Arsenals)
   ============================================================================ */

export function EntityPortrait25D({
  profile,
  teamColor,
  age,
  unitClass,
  buildingClass,
  isConstructed = true,
  buildProgress = 1,
  stealthed = false,
  size = 86,
  className = '',
}: {
  profile: FactionProfile;
  teamColor: string;
  age: AgeTier;
  unitClass?: UnitClass;
  buildingClass?: BuildingClass;
  isConstructed?: boolean;
  buildProgress?: number;
  stealthed?: boolean;
  size?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const genetics = useMemo(() => deriveFactionGenetics(profile, age), [profile, age]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let startTs = performance.now();

    const drawFrame = (now: number) => {
      const t = reducedMotion ? 0.6 : (now - startTs) * 0.001;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      // Deep basalt studio backdrop with warm relic rim glow
      const bg = ctx.createRadialGradient(size * 0.35, size * 0.28, 4, size * 0.5, size * 0.55, size * 0.72);
      bg.addColorStop(0, mixColors('#1B202A', genetics.palette.terrain, 0.55));
      bg.addColorStop(0.65, '#0E1117');
      bg.addColorStop(1, '#07090C');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      const cx = size * 0.5;
      const cy = size * (buildingClass ? 0.65 : 0.63);
      const scale = size / 86;

      // Grounded DNA-terraformed isometric plinth
      const plinthPoly = makeRegularPoly(30 * scale, 6, 0, 0);
      drawExtrudedPolygon(
        ctx,
        plinthPoly,
        -6 * scale,
        0,
        0.18,
        {
          base: genetics.palette.terrain,
          top: shadeColor(genetics.palette.terrain, 1.24),
          sideDark: '#0D1016',
          rim: '#B8893E',
          outline: '#090B0F',
        },
        cx,
        cy,
        { outlineWidth: 0.85, rimAlpha: 0.45 }
      );

      // Subtle glowing terraformed ring on plinth
      drawIsoRing(ctx, 0, 0, 22 * scale, 0.4, 0, genetics.palette.glow, 1, cx, cy, 0.25, true);

      if (buildingClass) {
        const bScale = (buildingClass === 'nexus' || buildingClass === 'fort' ? 0.94 : 1.08) * scale;
        drawIsoBuilding25D(ctx, cx, cy, buildingClass, genetics, teamColor, age, t, bScale, {
          isConstructed,
          buildProgress,
        });
      } else if (unitClass) {
        const yaw = 0.62 + Math.sin(t * 0.85) * 0.38;
        drawIsoUnit25D(ctx, cx, cy, unitClass, genetics, teamColor, age, yaw, t * 2.2, 1.72 * scale, {
          stealthed,
        });
      }

      ctx.restore();
      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [genetics, teamColor, age, unitClass, buildingClass, isConstructed, buildProgress, stealthed, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className={`block shrink-0 ${className}`}
    />
  );
}

/* ============================================================================
   LIVE ANIMATED 2.5D BASE-DIORAMA CANVAS (War-Room Centerpiece)
   ============================================================================ */

export function BaseDioramaCanvas({
  profile,
  teamColor,
  selectedAge,
  focusedChromosome,
  className = '',
}: {
  profile: FactionProfile;
  teamColor: string;
  selectedAge: AgeTier;
  focusedChromosome: number | null;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const genetics = useMemo(() => deriveFactionGenetics(profile, selectedAge), [profile, selectedAge]);
  const mutationPulseRef = useRef<number>(1);
  const prevAgeRef = useRef<AgeTier>(selectedAge);

  // Trigger a brief golden/genetic ripple whenever Age or Faction switches
  useEffect(() => {
    if (prevAgeRef.current !== selectedAge) {
      prevAgeRef.current = selectedAge;
    }
    mutationPulseRef.current = 1;
  }, [selectedAge, profile.factionName]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = Math.max(320, container.clientWidth);
    let height = Math.max(220, container.clientHeight);
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      width = Math.max(320, container.clientWidth);
      height = Math.max(200, container.clientHeight);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    const startTs = performance.now();

    const drawTerrainDetails = (c: Ctx2D, cx: number, cy: number, s: number, t: number) => {
      const dom = genetics.dominantBase;
      c.save();
      // DNA-terraformed ground markings radiating from Nexus
      const veinAlpha = focusedChromosome === 1 ? 0.58 : 0.34;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.35;
        const p0 = projectIso(Math.cos(a) * 26 * s, Math.sin(a) * 26 * s, 0.5, 0, cx, cy);
        const p1 = projectIso(Math.cos(a) * 112 * s, Math.sin(a) * 112 * s, 0.5, 0, cx, cy);
        const grad = c.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
        grad.addColorStop(0, withAlpha(genetics.palette.glow, veinAlpha + Math.sin(t * 2 + i) * 0.08));
        grad.addColorStop(1, withAlpha(genetics.palette.glow, 0));
        c.strokeStyle = grad;
        c.lineWidth = dom === 'S' || dom === 'A' ? 1.4 : 2.1;
        c.beginPath();
        c.moveTo(p0.x, p0.y);
        c.lineTo(p1.x, p1.y);
        c.stroke();
      }

      // Concentric subtle terraforming rings
      drawIsoRing(c, 0, -14 * s, 64 * s, 0.4, 0, genetics.palette.glow, 1.1, cx, cy, 0.16, true);
      drawIsoRing(c, 0, -14 * s, 108 * s, 0.4, 0, '#B8893E', 0.9, cx, cy, 0.12, true);

      // Decorative resource outcrops on the plateau edge (biomass / ore / aether)
      const rockPts = makeRegularPoly(9 * s, 5, 110 * s, -22 * s, 1.15);
      drawExtrudedPolygon(c, rockPts, 0, 8 * s, 0, { base: '#555A63', rim: '#D8C9AA' }, cx, cy, { topScale: 0.62 });
      const crystalPts = makeRegularPoly(6.5 * s, 4, 100 * s, 32 * s);
      drawIsoSpire(c, crystalPts, 0, 100 * s, 32 * s, 14 * s, 0, { base: '#38BDF8', rim: '#E0F2FE' }, cx, cy);
      c.restore();
    };

    const drawFrame = (now: number) => {
      const t = reducedMotion ? 1.2 : (now - startTs) * 0.001;
      mutationPulseRef.current = Math.max(0, mutationPulseRef.current - 0.024);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Atmospheric Obsidian & Bronze War-Room Vignette
      const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 18, width * 0.5, height * 0.52, Math.max(width, height) * 0.7);
      bg.addColorStop(0, mixColors('#191D26', genetics.palette.terrain, 0.35));
      bg.addColorStop(0.55, '#0D1016');
      bg.addColorStop(1, '#07090C');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle compass ticks etched in obsidian backdrop
      ctx.strokeStyle = 'rgba(184, 137, 62, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.59, Math.min(width * 0.44, 240), Math.min(height * 0.34, 118), 0, 0, Math.PI * 2);
      ctx.stroke();

      const scale = Math.min(width / 430, height / 260, 1.32);
      const cx = width * 0.5;
      const cy = height * 0.59;

      // 1. Floating 2.5D Terraformed Island Plateau with rocky vertical cliff skirt
      const plateauSides = genetics.symmetry >= 0.55 ? 8 : 7;
      const plateauPoly = makeRegularPoly(146 * scale, plateauSides, 0, 0, 1.24, Math.PI / plateauSides);

      // Cast abyss shadow beneath plateau
      drawGroundShadow(ctx, cx, cy + 16 * scale, 162 * scale, 136 * scale, 22 * scale, { opacity: 0.55 });

      // Deep cliff rock base + DNA-terraformed top cap
      drawExtrudedPolygon(
        ctx,
        plateauPoly,
        -19 * scale,
        0,
        0,
        {
          base: genetics.palette.terrain,
          top: shadeColor(genetics.palette.terrain, 1.18),
          sideLit: '#3A342B',
          sideDark: '#13161D',
          rim: '#B8893E',
          outline: '#090B0F',
        },
        cx,
        cy,
        { outlineWidth: 1.1, rimAlpha: 0.52 }
      );

      // DNA-terraformed ground markings & outcrops
      drawTerrainDetails(ctx, cx, cy, scale, t);

      // Mutation ripple ring when switching Age I -> IV
      if (mutationPulseRef.current > 0.01) {
        const prog = 1 - mutationPulseRef.current;
        const r = (28 + prog * 115) * scale;
        drawIsoRing(ctx, 0, -14 * scale, r, 1.2, 0, '#E8C272', 2.2 * mutationPulseRef.current, cx, cy, 0.55 * mutationPulseRef.current);
      }

      // 2. Build Y-Sorted Painter's Algorithm Render Queue (Buildings + Patrol Units)
      interface SceneItem {
        groundY: number;
        draw: () => void;
      }
      const queue: SceneItem[] = [];

      // Nexus (center-north of plateau)
      const nexusPos = projectIso(8 * scale, -22 * scale, 0, 0, cx, cy);
      queue.push({
        groundY: nexusPos.y,
        draw: () =>
          drawIsoBuilding25D(ctx, nexusPos.x, nexusPos.y, 'nexus', genetics, teamColor, selectedAge, t, 1.18 * scale, {
            highlight: focusedChromosome === 3 ? 0.9 : mutationPulseRef.current * 0.7,
          }),
      });

      // Tower (west-south bastion overlook)
      const towerPos = projectIso(-88 * scale, 14 * scale, 0, 0, cx, cy);
      queue.push({
        groundY: towerPos.y,
        draw: () =>
          drawIsoBuilding25D(ctx, towerPos.x, towerPos.y, 'tower', genetics, teamColor, selectedAge, t, 1.08 * scale, {
            highlight: focusedChromosome === 2 ? 0.9 : 0,
          }),
      });

      // Small Habitat / Outpost (east-north corner)
      const housePos = projectIso(86 * scale, -44 * scale, 0, 0, cx, cy);
      queue.push({
        groundY: housePos.y,
        draw: () =>
          drawIsoBuilding25D(ctx, housePos.x, housePos.y, 'house', genetics, teamColor, selectedAge, t, 0.85 * scale, {
            highlight: focusedChromosome === 1 ? 0.85 : 0,
          }),
      });

      // Animated patrolling units (Worker, Vanguard, Flanker, Ranged, + Apex in Age III/IV)
      const patrols: Array<{
        unitClass: UnitClass;
        rx: number;
        ry: number;
        speed: number;
        offset: number;
        centerX: number;
        centerY: number;
      }> = [
        { unitClass: 'worker', rx: 46, ry: 34, speed: 0.55, offset: 0.3, centerX: 48, centerY: 10 },
        { unitClass: 'vanguard', rx: 88, ry: 66, speed: 0.38, offset: 1.4, centerX: 0, centerY: 4 },
        { unitClass: 'flanker', rx: 102, ry: 74, speed: 0.64, offset: 3.1, centerX: -4, centerY: 6 },
        { unitClass: 'ranged', rx: 72, ry: 56, speed: -0.34, offset: 4.9, centerX: -12, centerY: 12 },
      ];
      if (selectedAge >= 3) {
        patrols.push({ unitClass: 'apex', rx: 62, ry: 48, speed: 0.28, offset: 2.2, centerX: 6, centerY: 14 });
      }

      for (const p of patrols) {
        const theta = t * p.speed + p.offset;
        const wx = (p.centerX + Math.cos(theta) * p.rx) * scale;
        const wy = (p.centerY + Math.sin(theta) * p.ry) * scale;
        // Tangent heading in world XY plane
        const vx = -Math.sin(theta) * p.rx * p.speed;
        const vy = Math.cos(theta) * p.ry * p.speed;
        const yaw = Math.atan2(vy, vx);
        const screen = projectIso(wx, wy, 0, 0, cx, cy);

        queue.push({
          groundY: screen.y,
          draw: () => {
            if (focusedChromosome === 0) {
              drawIsoRing(ctx, 0, 0, 12 * scale, 0.5, 0, '#D9AE5F', 1.2, screen.x, screen.y, 0.45);
            }
            drawIsoUnit25D(
              ctx,
              screen.x,
              screen.y,
              p.unitClass,
              genetics,
              teamColor,
              selectedAge,
              yaw,
              t * (Math.abs(p.speed) * 6.5) + p.offset,
              0.96 * scale
            );
          },
        });
      }

      // Sort back-to-front (Painter's Algorithm)
      queue.sort((a, b) => a.groundY - b.groundY);
      for (const item of queue) item.draw();

      // 3. Subtle rising DNA atmospheric motes (spores / embers / aether dust)
      const moteCount = selectedAge >= 3 ? 16 : 9;
      for (let i = 0; i < moteCount; i++) {
        const seed = i * 19.37;
        const life = (t * 0.26 + (i / moteCount)) % 1;
        const mx = Math.sin(seed + t * 0.5) * 124 * scale;
        const my = Math.cos(seed * 1.3 + t * 0.4) * 76 * scale;
        const mz = (4 + life * 58) * scale;
        const pos = projectIso(mx, my, mz, 0, cx, cy);
        const alpha = Math.sin(life * Math.PI) * (selectedAge === 4 ? 0.68 : 0.42);
        ctx.fillStyle = withAlpha(i % 3 === 0 ? '#E8C272' : genetics.palette.glow, alpha);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, (1.1 + (i % 2) * 0.8) * scale, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [genetics, teamColor, selectedAge, focusedChromosome]);

  return (
    <div ref={containerRef} className={`relative w-full h-full min-h-[210px] overflow-hidden ${className}`}>
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
}

/* ============================================================================
   CLICKABLE 4-CHROMOSOME CODON MATRIX
   ============================================================================ */

export function ChromosomeMatrix({
  profile,
  selectedAge,
  decryptedCodons,
  compact = false,
  selectedCodonIndex,
  onSelectCodon,
}: {
  profile: FactionProfile;
  selectedAge: AgeTier;
  decryptedCodons?: boolean[];
  compact?: boolean;
  selectedCodonIndex?: number | null;
  onSelectCodon?: (globalIndex: number) => void;
}) {
  const inspected = useMemo(() => {
    if (selectedCodonIndex === null || selectedCodonIndex === undefined) return null;
    const cIdx = Math.floor(selectedCodonIndex / 4);
    const kIdx = selectedCodonIndex % 4;
    const codon = profile.chromosomes[cIdx]?.[kIdx];
    if (!codon) return null;
    const masked = decryptedCodons ? !decryptedCodons[selectedCodonIndex] : false;
    return { cIdx, kIdx, codon, masked };
  }, [profile, selectedCodonIndex, decryptedCodons]);

  return (
    <div className="space-y-2">
      <div className={compact ? 'space-y-2' : 'grid grid-cols-1 xl:grid-cols-2 gap-2.5'}>
        {profile.chromosomes.map((codons, cIdx) => {
          const chromDecodedCount = decryptedCodons
            ? codons.filter((_, kIdx) => decryptedCodons[cIdx * 4 + kIdx]).length
            : 4;
          return (
            <div key={cIdx} className="rts-subpanel p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-semibold text-[#E6DEC8] truncate">
                  {CHROM_TITLES[cIdx]}
                </span>
                <span className="text-[10px] font-mono text-[#9A907D] tabular-nums whitespace-nowrap">
                  {decryptedCodons && chromDecodedCount < 4
                    ? `${chromDecodedCount}/4 · ${CHROM_DECODE_HINTS[cIdx]}`
                    : `Loci ${cIdx * 12}–${cIdx * 12 + 11}`}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {codons.map((codon, kIdx) => {
                  const globalIdx = cIdx * 4 + kIdx;
                  const masked = decryptedCodons ? !decryptedCodons[globalIdx] : false;
                  const isSelected = selectedCodonIndex === globalIdx;
                  const clickable = Boolean(onSelectCodon);

                  return (
                    <button
                      key={kIdx}
                      type="button"
                      disabled={!clickable}
                      onClick={() => onSelectCodon?.(globalIdx)}
                      className={`px-1.5 py-1.5 text-center font-mono transition-colors ${
                        isSelected
                          ? 'rts-subpanel-active'
                          : 'rts-subpanel rts-subpanel-interactive'
                      } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {masked ? (
                        <span className="text-xs tracking-widest text-[#665F52]">???</span>
                      ) : (
                        <div className="flex items-center justify-center gap-0.5 text-xs font-bold tracking-wider">
                          {codon.symbols.map((sym, pos) => {
                            const active =
                              pos === 0 ||
                              (pos === 1 && selectedAge >= 2) ||
                              (pos === 2 && selectedAge >= 3);
                            const latentAwake = pos === 2 && selectedAge >= 3;
                            const isCat = sym === '!' || sym === '?';
                            return (
                              <span
                                key={pos}
                                className={
                                  isCat
                                    ? 'text-rose-400'
                                    : latentAwake
                                    ? 'text-[#E8C074]'
                                    : active
                                    ? 'text-[#F4EFE2]'
                                    : 'text-[#5A5448]'
                                }
                              >
                                {sym}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      <div
                        className={`mt-0.5 text-[9px] truncate ${
                          !masked && codon.isTriplet ? 'text-[#D9AE5F] font-semibold' : 'text-[#8B8271]'
                        }`}
                      >
                        {masked
                          ? 'Versleuteld'
                          : codon.isTriplet
                          ? 'Triplet'
                          : codon.hasOverdrive
                          ? 'Overdrive !'
                          : codon.hasAnomaly
                          ? 'Anomalie ?'
                          : `Dom: ${codon.dominantBase}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline Codon Readout Strip (shown when a codon is clicked) */}
      {inspected && !compact && (
        <div className="rts-subpanel px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          {inspected.masked ? (
            <span className="font-mono text-[#9A907D]">
              Codon {inspected.cIdx + 1}.{inspected.kIdx + 1} versleuteld — {CHROM_DECODE_HINTS[inspected.cIdx]}
            </span>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-bold text-[#E8C074]">{inspected.codon.raw}</span>
                <span className="text-[#5C4724]" aria-hidden="true">·</span>
                <span className="text-[#D5CBB8] truncate">
                  {CHROM_TITLES[inspected.cIdx]} · Dom {BASE_META[inspected.codon.dominantBase].name} (
                  {BASE_META[inspected.codon.dominantBase].focus})
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#9A907D] tabular-nums whitespace-nowrap">
                <span>Pos0: {inspected.codon.symbols[0]} (T1)</span>
                <span>Pos1: {inspected.codon.symbols[1]} (T2)</span>
                <span className={selectedAge >= 3 ? 'text-[#E8C074]' : ''}>
                  Pos2: {inspected.codon.symbols[2]} ({selectedAge === 4 ? '100%' : selectedAge === 3 ? '50%' : 'Latent'})
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   SPRITE CANVAS (Retained for backwards compatibility & mini HUD icons)
   ============================================================================ */

export function SpriteCanvas({
  surface,
  size = 84,
  className = '',
}: {
  surface: SpriteSurface;
  size?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ref.current) blitSpriteToCanvas(surface, ref.current);
  }, [surface]);
  return (
    <canvas
      ref={ref}
      width={size * 2}
      height={size * 2}
      style={{ width: size, height: size }}
      className={className}
    />
  );
}

/* ============================================================================
   RELIC BRONZE Z-SCORE VECTOR RADAR
   ============================================================================ */

function ZScoreRadar({ multipliers, accent }: { multipliers: BaseVectorMap; accent: string }) {
  const cx = 115;
  const cy = 115;
  const maxR = 80;
  const pointAt = (idx: number, mult: number) => {
    const angle = (idx / 8) * Math.PI * 2 - Math.PI / 2;
    const norm = (mult - 0.55) / (1.45 - 0.55);
    const r = Math.max(10, norm * maxR);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r] as const;
  };
  const poly = (vals: number[]) =>
    vals.map((v, i) => pointAt(i, v).map((n) => n.toFixed(1)).join(',')).join(' ');

  return (
    <svg viewBox="0 0 230 230" className="w-full max-w-[205px] mx-auto" aria-label="Z-score radar">
      {[0.7, 1.0, 1.2, 1.4].map((ring) => (
        <polygon
          key={ring}
          points={poly(CORE_BASES.map(() => ring))}
          fill="none"
          stroke={ring === 1.0 ? '#B8893E' : '#3A2E1A'}
          strokeDasharray={ring === 1.0 ? '3 3' : undefined}
          strokeWidth={ring === 1.0 ? 1.25 : 0.9}
        />
      ))}
      {CORE_BASES.map((b, i) => {
        const [x2, y2] = pointAt(i, 1.45);
        const [lx, ly] = pointAt(i, 1.6);
        return (
          <g key={b}>
            <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#312718" strokeWidth={1} />
            <text
              x={lx}
              y={ly + 4}
              textAnchor="middle"
              className="fill-[#D5CBB8] text-[11px] font-mono font-bold"
            >
              {b}
            </text>
          </g>
        );
      })}
      <polygon
        points={poly(CORE_BASES.map((b) => multipliers[b]))}
        fill={withAlpha(accent, 0.24)}
        stroke={accent}
        strokeWidth={2}
      />
      {CORE_BASES.map((b, i) => {
        const [vx, vy] = pointAt(i, multipliers[b]);
        return <circle key={b} cx={vx} cy={vy} r={2.6} fill="#F5D692" stroke={accent} strokeWidth={1} />;
      })}
    </svg>
  );
}

/* ============================================================================
   RIGHT-COLUMN TABBED DNA INSPECTOR (Genoom & Resonanties | Vector-Radar | Arsenaal & Gebouwen)
   ============================================================================ */

type DossierTab = 'genoom' | 'radar' | 'arsenaal';
type ArsenalSubTab = 'units' | 'buildings';

export function DnaInspector({
  profile,
  teamColor,
  roleLabel,
  selectedAge,
  onAgeChange,
  decryptedCodons,
  modalMode = false,
}: DnaInspectorProps) {
  const [activeTab, setActiveTab] = useState<DossierTab>('genoom');
  const [arsenalView, setArsenalView] = useState<ArsenalSubTab>('units');
  const [selectedCodonIdx, setSelectedCodonIdx] = useState<number | null>(0);

  const ageData = profile.ages[selectedAge];
  const sprites = useMemo(() => bakeFactionSprites(profile, teamColor, 96), [profile, teamColor]);

  const symmetryLabel =
    profile.morphology.symmetryScore >= 0.55
      ? `Symmetrisch (${Math.round(profile.morphology.symmetryScore * 100)}% S)`
      : `Grillig (${Math.round((1 - profile.morphology.symmetryScore) * 100)}% X)`;

  const totalDecoded = decryptedCodons ? decryptedCodons.filter(Boolean).length : 16;
  const isPartiallyMasked = Boolean(decryptedCodons && totalDecoded < 16);
  const c1Decoded = decryptedCodons ? decryptedCodons.slice(0, 4).filter(Boolean).length : 4;
  const c3Decoded = decryptedCodons ? decryptedCodons.slice(8, 12).filter(Boolean).length : 4;
  const c4Decoded = decryptedCodons ? decryptedCodons.slice(12, 16).filter(Boolean).length : 4;
  const maskedDnaText = useMemo(
    () => formatMaskedDnaString(profile, decryptedCodons),
    [profile, decryptedCodons]
  );

  const tabs: Array<{ id: DossierTab; label: string }> = [
    { id: 'genoom', label: 'Genoom & Resonanties' },
    { id: 'radar', label: 'Vector-Radar' },
    { id: 'arsenaal', label: 'Arsenaal & Gebouwen' },
  ];

  return (
    <section
      aria-label="Tactisch DNA-Dossier"
      className={`rts-panel flex flex-col min-h-0 overflow-hidden ${modalMode ? 'p-4 gap-3' : 'h-full'}`}
    >
      {/* Modal-only Age Control & Compact Matrix Header */}
      {modalMode && (
        <div className="space-y-3 pb-3 border-b border-[#5C4724]/50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <HeraldicCrest profile={profile} teamColor={teamColor} size={46} />
              <div className="min-w-0">
                <div className="text-[11px] text-[#9A907D]">
                  {roleLabel} · {totalDecoded >= 8 ? profile.culture.label : 'Cultuur versleuteld'}
                </div>
                <h2 className="font-display text-lg font-bold text-[#F0EADC] truncate">
                  {profile.factionName}
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {([1, 2, 3, 4] as AgeTier[]).map((age) => (
                <button
                  key={age}
                  type="button"
                  onClick={() => onAgeChange(age)}
                  className={`px-2.5 py-1 text-xs font-mono font-semibold cursor-pointer whitespace-nowrap ${
                    selectedAge === age ? 'rts-subpanel-active text-[#F5D692]' : 'rts-btn text-[#9A907D]'
                  }`}
                >
                  Tijdperk {AGE_ROMAN[age]}
                </button>
              ))}
            </div>
          </div>
          <ChromosomeMatrix
            profile={profile}
            selectedAge={selectedAge}
            decryptedCodons={decryptedCodons}
            selectedCodonIndex={selectedCodonIdx}
            onSelectCodon={setSelectedCodonIdx}
          />
        </div>
      )}

      {/* 3-Tab Tactical Header */}
      <div
        role="tablist"
        aria-label="Dossier-onderdelen"
        className="grid grid-cols-3 border-b border-[#5C4724]/55 bg-[#090B0F]/90 shrink-0"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative px-2 py-2.5 text-[11px] font-semibold tracking-wide transition-colors whitespace-nowrap truncate cursor-pointer ${
                active
                  ? 'bg-[#17140E] text-[#E8C074]'
                  : 'text-[#8F8675] hover:text-[#E6DEC8] hover:bg-[#11151E]'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute inset-x-2 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-[#D9AE5F] to-transparent" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto rts-scroll p-3.5 space-y-3.5">
        {/* TAB 1: GENOOM & RESONANTIES */}
        {activeTab === 'genoom' && (
          <>
            {/* Faction Culture & Morphology Header */}
            <div className="rts-subpanel p-3 flex items-start gap-3">
              <HeraldicCrest profile={profile} teamColor={teamColor} size={50} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-[11px] text-[#9A907D] flex flex-wrap items-center gap-x-1.5">
                  <span className="text-[#E6DEC8] font-semibold">{roleLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{totalDecoded >= 8 ? profile.culture.label : 'Versleuteld'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#D9AE5F]">
                    {totalDecoded >= 8 ? `H=${profile.culture.entropy.toFixed(2)}` : 'H=?.??'}
                  </span>
                </div>
                <p className="text-xs text-[#C7BFA9] leading-relaxed">
                  {totalDecoded >= 8
                    ? profile.culture.summary
                    : `Genetische Fog of War actief (${totalDecoded}/16 codons gedecodeerd).`}
                </p>
                <div className="text-[11px] text-[#9A907D] flex flex-wrap items-center gap-x-1.5 pt-0.5">
                  <span>{c1Decoded >= 1 ? CHASSIS_NL[profile.morphology.chassis] : 'Chassis ???'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{c1Decoded >= 2 ? symmetryLabel : 'Morfologie ???'}</span>
                  <span aria-hidden="true">·</span>
                  <span>AI: {c4Decoded >= 1 ? profile.aiPersonality.label : 'Onbekend'}</span>
                </div>
              </div>
            </div>

            {isPartiallyMasked && (
              <div className="rts-subpanel px-3 py-2 font-mono text-[11px] text-sky-300/90 break-all">
                {maskedDnaText}
              </div>
            )}

            {/* Apex Unique Trait */}
            <div className="rts-subpanel-active p-3 space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#B8893E]">
                <span>Apex Unieke Eigenschap</span>
                <span>{profile.apexTrait.source === 'triplet' ? 'Homozygoot Triplet' : 'Chromosoom 3'}</span>
              </div>
              {c3Decoded >= 2 ? (
                <>
                  <div className="font-display text-sm font-bold text-[#F5D692]">
                    {profile.apexTrait.name} · {profile.apexTrait.title}
                  </div>
                  <p className="text-xs text-[#D5CBB8] leading-snug">{profile.apexTrait.description}</p>
                </>
              ) : (
                <p className="text-xs font-mono text-[#9A907D]">
                  Versleuteld — decodeer ≥ 2 Krijgs-codons (C3) door gevechtscontact.
                </p>
              )}
            </div>

            {/* Cross-Chromosome Resonances */}
            <div className="rts-subpanel p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#E6DEC8]">
                <span>Cross-Chromosoom Resonanties</span>
                <span className="font-mono text-[10px] text-[#9A907D]">C2 ↔ C3</span>
              </div>
              <div className="rts-divider" />
              {profile.resonances.length === 0 ? (
                <p className="text-xs text-[#807768]">
                  Geen directe locus-resonantie tussen Chromosoom 2 en 3.
                </p>
              ) : (
                <div className="space-y-2">
                  {profile.resonances.map((r) => {
                    const codonOffset = Math.floor(r.relativeIndex / 3);
                    const unlocked =
                      !decryptedCodons ||
                      (decryptedCodons[4 + codonOffset] && decryptedCodons[8 + codonOffset]);
                    return (
                      <div key={r.id} className="space-y-0.5">
                        {unlocked ? (
                          <>
                            <div className="text-xs font-semibold text-[#F0EADC] flex items-center gap-1.5">
                              <span
                                className="font-mono text-[11px] font-bold"
                                style={{ color: BASE_META[r.base].color }}
                              >
                                {r.base}+{r.base}
                              </span>
                              <span className="text-[#5C4724]" aria-hidden="true">·</span>
                              <span>{r.name}</span>
                            </div>
                            <p className="text-[11px] text-[#A89E8B] leading-snug">{r.description}</p>
                          </>
                        ) : (
                          <div className="text-xs font-mono text-[#807768]">
                            ?+? · Versleutelde resonantie (decodeer C2 &amp; C3)
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Catalysts & Economy Table */}
            <div className="rts-subpanel p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#E6DEC8]">
                <span>Katalysatoren &amp; Economie</span>
                <span className="font-mono text-[10px] text-[#D9AE5F]">Tijdperk {AGE_ROMAN[selectedAge]}</span>
              </div>
              <div className="rts-divider" />
              {!isPartiallyMasked ? (
                <table className="rts-stat-table">
                  <tbody>
                    <tr>
                      <th>Oogstsnelheid</th>
                      <td>{Math.round(ageData.gatherRateMult * 100)}%</td>
                    </tr>
                    <tr>
                      <th>Bouwsnelheid</th>
                      <td>{Math.round(ageData.buildSpeedMult * 100)}%</td>
                    </tr>
                    <tr>
                      <th>Tijdperk-upgradekosten</th>
                      <td>{Math.round(ageData.ageUpgradeCostMult * 100)}%</td>
                    </tr>
                    <tr>
                      <th>Anomalie (?) Kritieke bonus</th>
                      <td className="text-[#E8C074]">+{Math.round(ageData.anomalyCritBonus * 100)}% ({profile.anomalyCount}×)</td>
                    </tr>
                    <tr>
                      <th>Overdrive (!) Tegenstat</th>
                      <td className="text-rose-300">-{Math.round(ageData.overdrivePenalty * 100)}% ({profile.overdriveCount}×)</td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <p className="text-xs font-mono text-[#807768]">
                  Volledige economische vectoren worden ontgrendeld bij 16/16 gedecodeerde codons.
                </p>
              )}
            </div>
          </>
        )}

        {/* TAB 2: VECTOR-RADAR */}
        {activeTab === 'radar' && (
          <div className="space-y-3">
            <div className="rts-subpanel p-3">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="font-semibold text-[#E6DEC8]">
                  Zero-Sum Z-Score Balans (Tijdperk {AGE_ROMAN[selectedAge]})
                </span>
                <span className="font-mono text-[10px] text-[#D9AE5F] tabular-nums">
                  0.70× – 1.40×
                </span>
              </div>
              <ZScoreRadar multipliers={ageData.multipliers} accent={teamColor} />
              <div className="text-center text-[10px] font-mono text-[#9A907D] tabular-nums">
                Weging: Pos0 (3) · Pos1 (2) · Pos2 ({4 * ageData.latentWeightFactor})
              </div>
            </div>

            <div className="rts-subpanel p-3 space-y-2.5">
              {CORE_BASES.map((base) => {
                const mult = ageData.multipliers[base];
                const pct = ((mult - 0.7) / (1.4 - 0.7)) * 100;
                const delta = Math.round((mult - 1) * 100);
                return (
                  <div key={base} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#E6DEC8] font-medium truncate">
                        <span
                          className="font-mono font-bold mr-1.5"
                          style={{ color: BASE_META[base].color }}
                        >
                          {base}
                        </span>
                        {BASE_META[base].name}
                        <span className="text-[#857C6C]"> · {BASE_META[base].focus}</span>
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold whitespace-nowrap ${
                          delta > 6 ? 'text-emerald-400' : delta < -6 ? 'text-rose-400' : 'text-[#C7BFA9]'
                        }`}
                      >
                        {mult.toFixed(2)}× ({delta >= 0 ? `+${delta}%` : `${delta}%`})
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#07090C] border border-[#3E311B]/60 overflow-hidden relative">
                      <div
                        className="absolute top-0 bottom-0 left-[42.8%] w-px bg-[#B8893E]/55"
                        aria-hidden="true"
                      />
                      <div
                        className="h-full transition-all duration-150"
                        style={{
                          width: `${Math.max(4, Math.min(100, pct))}%`,
                          backgroundColor: BASE_META[base].color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: ARSENAAL & GEBOUWEN */}
        {activeTab === 'arsenaal' && (
          <div className="space-y-2.5">
            {/* Compact Sub-Toggle: Eenheden vs Gebouwen */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setArsenalView('units')}
                className={`py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  arsenalView === 'units'
                    ? 'rts-subpanel-active text-[#F5D692]'
                    : 'rts-btn text-[#9A907D]'
                }`}
              >
                Eenheden (5)
              </button>
              <button
                type="button"
                onClick={() => setArsenalView('buildings')}
                className={`py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  arsenalView === 'buildings'
                    ? 'rts-subpanel-active text-[#F5D692]'
                    : 'rts-btn text-[#9A907D]'
                }`}
              >
                Gebouwen (5)
              </button>
            </div>

            {arsenalView === 'units' ? (
              <div className="space-y-2">
                {UNIT_ORDER.map((uc) => {
                  const u = ageData.units[uc];
                  const locked = selectedAge < u.unlockAge;
                  return (
                    <div
                      key={uc}
                      className={`rts-subpanel p-2.5 flex items-center gap-3 ${locked ? 'opacity-65' : ''}`}
                    >
                      <div className="rts-subpanel p-1 shrink-0 bg-[#080A0E]">
                        <SpriteCanvas surface={sprites.units[uc]} size={46} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#F0EADC] truncate">{u.name}</span>
                          <span className="text-[10px] font-mono text-[#D9AE5F] whitespace-nowrap">
                            {u.roleLabel} · T{AGE_ROMAN[u.unlockAge]}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#9A907D] truncate">{u.countersText}</div>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pt-1 border-t border-[#5C4724]/30 text-[10px] font-mono tabular-nums text-[#D5CBB8]">
                          <span>HP {u.hp}</span>
                          <span>DPS {u.dps}</span>
                          <span>Arm {u.armor}</span>
                          <span>Spd {u.speed}</span>
                          <span>Rng {u.range}</span>
                        </div>
                        <div className="flex items-center justify-between pt-0.5">
                          <ResourceCostInline cost={u.cost} showZero={false} compact />
                          <span className="text-[10px] font-mono text-[#B8893E] tabular-nums">
                            PI {u.powerIndex.toFixed(2)} ({u.costMultiplier.toFixed(2)}×)
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                {BUILDING_ORDER.map((bc) => {
                  const b = ageData.buildings[bc];
                  const locked = selectedAge < b.unlockAge;
                  return (
                    <div
                      key={bc}
                      className={`rts-subpanel p-2.5 flex items-center gap-3 ${locked ? 'opacity-65' : ''}`}
                    >
                      <div className="rts-subpanel p-1 shrink-0 bg-[#080A0E]">
                        <SpriteCanvas surface={sprites.buildings[bc]} size={46} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#F0EADC] truncate">{b.name}</span>
                          <span className="text-[10px] font-mono text-[#D9AE5F] whitespace-nowrap">
                            {b.roleLabel} · T{AGE_ROMAN[b.unlockAge]}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pt-1 border-t border-[#5C4724]/30 text-[10px] font-mono tabular-nums text-[#D5CBB8]">
                          <span>HP {b.hp}</span>
                          <span>Arm {b.armor}</span>
                          <span>Bouw {b.buildTime}s</span>
                          <span>LOS {b.vision}</span>
                          {b.attackDamage > 0 ? (
                            <span className="text-[#E8C074]">Atk {b.attackDamage}</span>
                          ) : b.populationProvided > 0 ? (
                            <span className="text-emerald-300">Pop +{b.populationProvided}</span>
                          ) : null}
                        </div>
                        <div className="pt-0.5">
                          <ResourceCostInline cost={b.cost} showZero={false} compact />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ============================================================================
   IN-GAME DNA SCANNER (Relic Bronze & Obsidian Overlay)
   ============================================================================ */

export interface InGameDnaScannerProps {
  open: boolean;
  onClose: () => void;
  participants: MatchParticipant[];
  decryptedCodonsByFaction: Record<string, boolean[]>;
  enemyIntelByFaction: Record<string, HudEnemyIntelSummary>;
  playerAge: AgeTier;
}

export function InGameDnaScanner({
  open,
  onClose,
  participants,
  decryptedCodonsByFaction,
  enemyIntelByFaction,
  playerAge,
}: InGameDnaScannerProps) {
  const [selectedFactionId, setSelectedFactionId] = useState<string>(
    () => participants.find((p) => p.isPlayer)?.id ?? participants[0]?.id ?? 'player'
  );
  const [fullModalOpen, setFullModalOpen] = useState(false);
  const [modalAge, setModalAge] = useState<AgeTier>(playerAge);

  const selected =
    participants.find((p) => p.id === selectedFactionId) ?? participants[0];

  useEffect(() => {
    setModalAge(playerAge);
  }, [playerAge]);

  if (!open || !selected) return null;

  const mask = selected.isPlayer
    ? undefined
    : decryptedCodonsByFaction[selected.id] ?? Array.from({ length: 16 }, () => false);
  const decodedCount = mask ? mask.filter(Boolean).length : 16;
  const c1Decoded = mask ? mask.slice(0, 4).filter(Boolean).length : 4;
  const c3Decoded = mask ? mask.slice(8, 12).filter(Boolean).length : 4;
  const c4Decoded = mask ? mask.slice(12, 16).filter(Boolean).length : 4;
  const intel = enemyIntelByFaction[selected.id];
  const displayAge: AgeTier = selected.isPlayer ? playerAge : (intel?.age ?? 1);
  const dnaDisplay = formatMaskedDnaString(selected.profile, mask);

  return (
    <>
      <aside
        aria-label="In-game DNA Scanner"
        className="pointer-events-auto absolute top-14 right-3 bottom-50 z-30 flex w-[410px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rts-panel-elevated shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#5C4724]/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Dna className="h-4 w-4 text-[#D9AE5F] shrink-0" />
            <span className="font-display text-sm font-bold tracking-wide text-[#F0EADC] truncate">
              DNA Scanner
            </span>
            <span className="text-[11px] font-mono text-[#9A907D] whitespace-nowrap">(G)</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setModalAge(displayAge);
                setFullModalOpen(true);
              }}
              title="Open volledig DNA-dossier"
              className="rts-btn inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3 text-[#D9AE5F]" />
              Dossier
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Sluit DNA Scanner"
              className="rts-btn p-1.5 text-[#9A907D] hover:text-[#F0EADC] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Faction Tabs */}
        <div className="flex items-center gap-1.5 border-b border-[#5C4724]/45 bg-[#090B0F] px-2.5 py-2 overflow-x-auto">
          {participants.map((p) => {
            const pMask = decryptedCodonsByFaction[p.id];
            const count = p.isPlayer ? 16 : (pMask ? pMask.filter(Boolean).length : 0);
            const active = p.id === selected.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedFactionId(p.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  active ? 'rts-subpanel-active text-[#F5D692]' : 'rts-subpanel text-[#9A907D] hover:text-[#E6DEC8]'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0"
                  style={{ backgroundColor: p.teamColor }}
                />
                <span>{p.isPlayer ? 'Jouw DNA' : p.label}</span>
                <span className="font-mono text-[10px] tabular-nums text-[#9A907D]">{count}/16</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Live DNA Body */}
        <div className="flex-1 overflow-y-auto rts-scroll p-3 space-y-3">
          <div className="rts-subpanel p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <HeraldicCrest profile={selected.profile} teamColor={selected.teamColor} size={36} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#9A907D]">
                    <span className="font-semibold text-[#E6DEC8]">{selected.label}</span>
                    <span aria-hidden="true">·</span>
                    <span>Tijdperk {AGE_ROMAN[displayAge]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c4Decoded >= 1 ? selected.profile.aiPersonality.label : 'Doctrine ???'}</span>
                  </div>
                  <div className="font-display text-sm font-bold text-[#F0EADC] truncate mt-0.5">
                    {selected.isPlayer || intel?.spotted
                      ? selected.profile.factionName
                      : `Onbekend Volk (${selected.label})`}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-[#D9AE5F] whitespace-nowrap">
                {decodedCount === 16 ? <Eye className="h-3 w-3 text-emerald-400" /> : <Lock className="h-3 w-3 text-[#B8893E]" />}
                {decodedCount}/16
              </span>
            </div>

            <div className="bg-[#07090C] border border-[#5C4724]/50 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[#E8C074] break-all">
              {dnaDisplay}
            </div>

            {!selected.isPlayer && (
              <div className="space-y-1.5 pt-0.5">
                <div className="h-1.5 w-full overflow-hidden bg-[#07090C] border border-[#5C4724]/50">
                  <div
                    className="h-full bg-[#B8893E] transition-all duration-300"
                    style={{ width: `${Math.round((decodedCount / 16) * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#9A907D]">
                  <span>
                    Contact: {intel?.spotted ? 'Gespot' : 'Ongezien'} · Gevecht {intel?.combatSeconds ?? 0}s
                  </span>
                  <span>Verslagen: {intel?.killsAgainst ?? 0}</span>
                </div>
              </div>
            )}
          </div>

          <ChromosomeMatrix
            profile={selected.profile}
            selectedAge={displayAge}
            decryptedCodons={mask}
            compact
          />

          <div className="rts-subpanel p-3 space-y-2.5">
            <div>
              <div className="text-[11px] font-semibold text-[#E6DEC8] mb-1">
                Cross-Chromosoom Resonanties (C2 ↔ C3)
              </div>
              {selected.profile.resonances.length === 0 ? (
                <p className="text-[11px] text-[#807768]">Geen resonanties aanwezig.</p>
              ) : (
                <div className="space-y-1.5">
                  {selected.profile.resonances.map((r) => {
                    const codonOffset = Math.floor(r.relativeIndex / 3);
                    const unlocked =
                      !mask || (mask[4 + codonOffset] && mask[8 + codonOffset]);
                    return (
                      <div key={r.id} className="border-t border-[#5C4724]/30 pt-1.5">
                        {unlocked ? (
                          <>
                            <div className="text-[11px] font-semibold text-emerald-300">
                              {r.base}+{r.base} · {r.name}
                            </div>
                            <div className="text-[11px] text-[#A89E8B]">{r.description}</div>
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#807768]">
                            <Lock className="h-3 w-3 shrink-0" />
                            <span>?+? · Versleuteld (decodeer C2 &amp; C3)</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#5C4724]/40">
              <div className="text-[11px] font-semibold text-[#E6DEC8] mb-1">
                Apex Unieke Eigenschap
              </div>
              {c3Decoded >= 2 ? (
                <div>
                  <div className="text-[11px] font-semibold text-[#F5D692]">
                    {selected.profile.apexTrait.name} · {selected.profile.apexTrait.title}
                  </div>
                  <div className="text-[11px] text-[#A89E8B]">{selected.profile.apexTrait.description}</div>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#807768]">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>Versleuteld — decodeer ≥ 2 Krijgs-codons (C3)</span>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#5C4724]/40 flex items-center justify-between text-[11px] text-[#9A907D]">
              <span>
                Chassis: {c1Decoded >= 1 ? CHASSIS_NL[selected.profile.morphology.chassis] : '???'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setModalAge(displayAge);
                  setFullModalOpen(true);
                }}
                className="inline-flex items-center gap-0.5 text-[#E8C074] hover:text-[#F5D692] cursor-pointer"
              >
                Volledige stats <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Full-View Modal Reusing Tabbed DnaInspector */}
      {fullModalOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#06080B]/85 p-4 backdrop-blur-sm"
          onClick={() => setFullModalOpen(false)}
        >
          <div
            className="relative max-h-[88vh] w-full max-w-4xl flex flex-col overflow-hidden rts-panel-elevated shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#5C4724]/60 bg-[#0B0D11]/95 px-4 py-3">
              <div className="flex items-center gap-2">
                <Dna className="h-4 w-4 text-[#D9AE5F]" />
                <span className="font-display text-base font-bold text-[#F0EADC]">
                  DNA Dossier — {selected.label} ({decodedCount}/16 gedecodeerd)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFullModalOpen(false)}
                className="rts-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Sluiten
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto rts-scroll p-3">
              <DnaInspector
                profile={selected.profile}
                teamColor={selected.teamColor}
                roleLabel={selected.label}
                selectedAge={modalAge}
                onAgeChange={setModalAge}
                decryptedCodons={mask}
                modalMode
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
