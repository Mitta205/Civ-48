import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Dna, Eye, Lock, Maximize2, ShieldAlert, X } from 'lucide-react';
import {
  AGE_GENE_STATUS,
  AGE_LABELS,
  AGE_ROMAN,
  AGE_TIERS,
  AgeTier,
  BaseVectorMap,
  BuildingClass,
  ChassisType,
  CORE_BASES,
  CoreBase,
  FactionProfile,
  GeneSymbol,
  MatchParticipant,
  ResourceCost,
  UnitClass,
} from '../dna/genomeTypes';
import {
  PORTRAIT_DIR,
  SpriteSurface,
  UnitAnimFrame,
  UnitDirection,
  blitSpriteToCanvas,
  drawBuilding25D,
  drawUnit25D,
  getDnaSwatchCanvas,
} from '../dna/spriteBaker';
import { HudEnemyIntelSummary } from '../engine/gameState';
import {
  OBLIQUE_Y_SCALE,
  mixColors,
  shadeColor,
  withAlpha,
} from '../render/isoProjector';

export type ShowcaseViewMode = 'settlement' | 'closeup';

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

const CHASSIS_NL: Record<ChassisType, string> = {
  bipedal: 'Tweebenig',
  insectoid: 'Insectoide',
  hover: 'Zwevend',
  tracked: 'Rupsband',
};

const CHROM_TITLES = [
  'C1 · Morfologie & Textuur',
  'C2 · Economie & Volk',
  'C3 · Krijgsleer',
  'C4 · Doctrine & Stadhuis',
] as const;

const CHROM_SHORT = ['C1 Morf.', 'C2 Econ.', 'C3 Krijg', 'C4 Doctr.'] as const;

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
    textureLabel: string;
    color: string;
    terrain: string;
    glow: string;
  }
> = {
  F: {
    name: 'Ferro',
    focus: 'Pantser & Melee',
    textureLabel: 'Gehamerd staal & klinknagels',
    color: '#CBD5E1',
    terrain: '#232A36',
    glow: '#E5B869',
  },
  V: {
    name: 'Vita',
    focus: 'Regen & Biomassa',
    textureLabel: 'Organische bladnerven & schubben',
    color: '#4ADE80',
    terrain: '#192E24',
    glow: '#4ADE80',
  },
  A: {
    name: 'Aether',
    focus: 'Bereik & Tech',
    textureLabel: 'Luminous ley-circuits',
    color: '#38BDF8',
    terrain: '#18263A',
    glow: '#38BDF8',
  },
  K: {
    name: 'Kinetis',
    focus: 'Snelheid & Aanval',
    textureLabel: 'Aerodynamische chevrons',
    color: '#FBBF24',
    terrain: '#2F271B',
    glow: '#FBBF24',
  },
  S: {
    name: 'Structura',
    focus: 'Bouw & Defensie',
    textureLabel: 'Symmetrisch gilde-metselwerk',
    color: '#E5B869',
    terrain: '#2B2822',
    glow: '#E5B869',
  },
  X: {
    name: 'Chaos',
    focus: 'Crit & Agressie',
    textureLabel: 'Oorlogstrepen & obsidiaan',
    color: '#FB7185',
    terrain: '#2D1B23',
    glow: '#FB7185',
  },
  O: {
    name: 'Oikos',
    focus: 'Oogst & Handel',
    textureLabel: 'Handelsruiten & koperfiligraan',
    color: '#2DD4BF',
    terrain: '#1A2D2B',
    glow: '#2DD4BF',
  },
  N: {
    name: 'Nox',
    focus: 'Zicht & Stealth',
    textureLabel: 'Gelaagde schaduwmantel',
    color: '#A78BFA',
    terrain: '#211D32',
    glow: '#A78BFA',
  },
};

export function formatMaskedDnaString(
  profile: FactionProfile,
  decryptedCodons?: boolean[]
): string {
  if (!decryptedCodons) return profile.dna;
  return profile.chromosomes
    .map((chr, cIdx) =>
      chr
        .map((codon, kIdx) => {
          const flatIdx = cIdx * 4 + kIdx;
          return decryptedCodons[flatIdx] ? codon.raw : '???';
        })
        .join('.')
    )
    .join(':');
}

/* ============================================================================
   1. SHARED VISUAL HELPERS (Resource Icons, DNA Base Glyph, Texture Swatch)
   ============================================================================ */

export type ResourceKind = 'biomass' | 'ore' | 'aether' | 'pop';

export function ResourceIcon({
  kind,
  className = 'w-4 h-4',
}: {
  kind: ResourceKind;
  className?: string;
}) {
  if (kind === 'biomass') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M13.2 2.8C9.2 2.6 5.4 4.3 3.9 7.8C3.2 9.4 3.4 11.1 4.4 12.1C5.4 13.1 7.1 13.3 8.7 12.6C12.2 11.1 13.9 7.3 13.7 3.3L13.2 2.8Z"
          fill="#246B48"
          stroke="#6EE7B7"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path
          d="M3.2 13.2C5.4 10.9 8.1 8.4 11.5 5.4"
          stroke="#A7F3D0"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === 'ore') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M2.5 11.6L5.1 4.4L10.6 3.1L13.8 6.9L12.3 12.6L6.2 13.4L2.5 11.6Z"
          fill="#4A5568"
          stroke="#E2E8F0"
          strokeWidth="1.15"
          strokeLinejoin="round"
        />
        <path
          d="M5.1 4.4L8.6 8.2L13.8 6.9M8.6 8.2L6.2 13.4"
          stroke="#CBD5E1"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'aether') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
        <path
          d="M8 1.5L13 8L8 14.5L3 8L8 1.5Z"
          fill="#0369A1"
          stroke="#7DD3FC"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M8 3.8L10.6 8L8 12.2L5.4 8L8 3.8Z" fill="#BAE6FD" fillOpacity="0.4" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="5.2" r="2.6" fill="#E5B869" />
      <path
        d="M3.2 13.5C3.5 10.4 5.5 8.8 8 8.8C10.5 8.8 12.5 10.4 12.8 13.5"
        fill="#E5B869"
        fillOpacity="0.88"
      />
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

  const items: Array<{
    kind: 'biomass' | 'ore' | 'aether';
    value: number;
    okClass: string;
    label: string;
  }> = [
    { kind: 'biomass', value: cost.biomass, okClass: 'text-emerald-300', label: 'Biomassa' },
    { kind: 'ore', value: cost.ore, okClass: 'text-[#E2E8F0]', label: 'Erts' },
    { kind: 'aether', value: cost.aether, okClass: 'text-sky-300', label: 'Aether' },
  ];

  return (
    <div
      className={`flex items-center flex-wrap ${
        compact ? 'gap-1.5' : 'gap-2.5'
      } font-mono tabular-nums ${textSize}`}
    >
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

/** Crisp geometric SVG glyph for each DNA symbol (F,V,A,K,S,X,O,N,!,?) */
function GeneSymbolGlyph({
  symbol,
  size = 13,
  active = true,
}: {
  symbol: GeneSymbol | '?';
  size?: number;
  active?: boolean;
}) {
  const color =
    symbol === '!'
      ? '#FB923C'
      : symbol === '?'
      ? '#E879F9'
      : BASE_META[symbol].color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={`shrink-0 transition-opacity ${active ? 'opacity-100' : 'opacity-35'}`}
      aria-hidden="true"
    >
      {symbol === 'F' && (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke={color} strokeWidth="1.5" fill={withAlpha(color, 0.22)} />
          <circle cx="5.2" cy="5.2" r="1" fill={color} />
          <circle cx="10.8" cy="10.8" r="1" fill={color} />
        </>
      )}
      {symbol === 'V' && (
        <path
          d="M8 2C11.5 4.2 13 7.5 11.8 11.2C10.5 13 8.8 13.8 8 14C7.2 13.8 5.5 13 4.2 11.2C3 7.5 4.5 4.2 8 2Z"
          fill={withAlpha(color, 0.28)}
          stroke={color}
          strokeWidth="1.4"
        />
      )}
      {symbol === 'A' && (
        <path
          d="M8 1.6L13.4 8L8 14.4L2.6 8L8 1.6Z"
          fill={withAlpha(color, 0.26)}
          stroke={color}
          strokeWidth="1.45"
        />
      )}
      {symbol === 'K' && (
        <path
          d="M2.5 11.5L8 4L13.5 11.5M5 12.5L8 8.2L11 12.5"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {symbol === 'S' && (
        <>
          <rect x="2.5" y="2.5" width="11" height="11" stroke={color} strokeWidth="1.4" fill={withAlpha(color, 0.16)} />
          <path d="M2.5 8H13.5M8 2.5V8" stroke={color} strokeWidth="1.2" />
        </>
      )}
      {symbol === 'X' && (
        <path
          d="M3 3L13 13M13 3L3 13"
          stroke={color}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
      {symbol === 'O' && (
        <>
          <circle cx="8" cy="8" r="5.3" stroke={color} strokeWidth="1.5" fill={withAlpha(color, 0.2)} />
          <circle cx="8" cy="8" r="1.9" fill={color} />
        </>
      )}
      {symbol === 'N' && (
        <path
          d="M8 2.2L13.6 13H2.4L8 2.2Z"
          fill={withAlpha(color, 0.25)}
          stroke={color}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      )}
      {symbol === '!' && (
        <path
          d="M9.5 1.8L4.2 8.8H8.2L6.5 14.2L11.8 7.2H7.8L9.5 1.8Z"
          fill={color}
        />
      )}
      {symbol === '?' && (
        <path
          d="M5.4 5.5C5.6 3.9 6.7 3 8.2 3C9.8 3 10.9 4 10.9 5.3C10.9 6.6 9.8 7.3 8.8 7.9C8.2 8.3 8 8.7 8 9.6M8 12.6V13"
          stroke={color}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** Renders the procedural DNA micro-texture swatch tile cleanly inside a small canvas */
function DnaTextureSwatch({
  base,
  primary,
  accent,
  age,
  size = 36,
}: {
  base: CoreBase;
  primary: string;
  accent: string;
  age: AgeTier;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const tile = getDnaSwatchCanvas(base, primary, accent, age, 24);
    const pat = ctx.createPattern(tile as CanvasImageSource, 'repeat');
    ctx.clearRect(0, 0, size, size);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, size, size);
    }
  }, [base, primary, accent, age, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="shrink-0 rounded-xs border border-[#E5B869]/45"
      style={{ width: size, height: size }}
    />
  );
}

/* ============================================================================
   2. PROCEDURAL HERALDIC COAT OF ARMS
   ============================================================================ */

export function HeraldicCrest({
  profile,
  teamColor,
  size = 42,
}: {
  profile: FactionProfile;
  teamColor: string;
  size?: number;
}) {
  const dom = profile.dominantBase;
  const sec = profile.secondaryBase;
  const domColor = BASE_META[dom].color;
  const secColor = BASE_META[sec].color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M24 3L41 9.5V23.5C41 34.4 33.4 41.8 24 45.2C14.6 41.8 7 34.4 7 23.5V9.5L24 3Z"
        fill="#131926"
        stroke="#E5B869"
        strokeWidth="1.6"
      />
      <path
        d="M24 6L38 11.4V23.2C38 32.1 31.8 38.4 24 41.4V6Z"
        fill={withAlpha(teamColor, 0.34)}
      />
      <path
        d="M24 6L10 11.4V23.2C10 32.1 16.2 38.4 24 41.4V6Z"
        fill={withAlpha(domColor, 0.24)}
      />
      <circle cx="24" cy="22" r="9.5" fill="#0B0E14" stroke={secColor} strokeWidth="1.3" />
      <text
        x="24"
        y="26.5"
        textAnchor="middle"
        fill="#F3F4F6"
        fontSize="12"
        fontWeight="700"
        fontFamily="'Space Grotesk', sans-serif"
      >
        {dom}
      </text>
    </svg>
  );
}

/* ============================================================================
   3. SPRITE CANVAS & 2.5D ENTITY PORTRAIT (Uses spriteBaker directly!)
   ============================================================================ */

export function SpriteCanvas({
  surface,
  size = 64,
  className = '',
}: {
  surface: SpriteSurface;
  size?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = size;
    canvas.height = size;
    blitSpriteToCanvas(surface, canvas);
  }, [surface, size]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size }}
    />
  );
}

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    // Subtle studio vignette backing
    const bg = ctx.createRadialGradient(size * 0.5, size * 0.45, 4, size * 0.5, size * 0.55, size * 0.65);
    bg.addColorStop(0, withAlpha(BASE_META[profile.dominantBase].terrain, 0.9));
    bg.addColorStop(1, '#090C12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    if (stealthed) {
      ctx.globalAlpha = 0.58;
    }

    if (unitClass) {
      drawUnit25D(ctx, size, unitClass, profile, teamColor, age, PORTRAIT_DIR, 0);
    } else if (buildingClass) {
      if (!isConstructed) {
        ctx.globalAlpha = 0.45 + 0.55 * Math.max(0.15, buildProgress);
      }
      drawBuilding25D(ctx, size, buildingClass, profile, teamColor, age);
    }
    ctx.restore();
  }, [profile, teamColor, age, unitClass, buildingClass, isConstructed, buildProgress, stealthed, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className={`block shrink-0 rounded-xs border border-[#E5B869]/30 bg-[#090C12] ${className}`}
    />
  );
}

/* ============================================================================
   4. LIVE 2.5D VOLK & NEDERZETTING SHOWCASE (Fixes empty black War-Room canvas!)
   ============================================================================ */

interface SettlementWalker {
  kind: UnitClass;
  waypoints: Array<{ x: number; y: number }>;
  speed: number;
  phase: number;
}

const WALKERS: SettlementWalker[] = [
  {
    kind: 'worker',
    waypoints: [
      { x: -0.02, y: 0.08 },
      { x: -0.34, y: 0.22 },
      { x: -0.26, y: 0.34 },
      { x: 0.06, y: 0.16 },
    ],
    speed: 0.13,
    phase: 0.1,
  },
  {
    kind: 'worker',
    waypoints: [
      { x: 0.04, y: 0.06 },
      { x: 0.34, y: 0.18 },
      { x: 0.22, y: 0.32 },
      { x: -0.04, y: 0.18 },
    ],
    speed: 0.11,
    phase: 0.55,
  },
  {
    kind: 'vanguard',
    waypoints: [
      { x: -0.18, y: 0.38 },
      { x: 0.18, y: 0.38 },
      { x: 0.28, y: 0.26 },
      { x: -0.12, y: 0.28 },
    ],
    speed: 0.09,
    phase: 0.3,
  },
  {
    kind: 'ranged',
    waypoints: [
      { x: 0.26, y: -0.1 },
      { x: 0.4, y: 0.05 },
      { x: 0.28, y: 0.2 },
    ],
    speed: 0.08,
    phase: 0.72,
  },
];

function samplePath(
  pts: Array<{ x: number; y: number }>,
  tNorm: number
): { x: number; y: number; dx: number; dy: number } {
  const n = pts.length;
  const scaled = ((tNorm % 1) + 1) % 1 * n;
  const i = Math.floor(scaled) % n;
  const j = (i + 1) % n;
  const f = scaled - Math.floor(scaled);
  const a = pts[i];
  const b = pts[j];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    dx: b.x - a.x,
    dy: b.y - a.y,
  };
}

function drawFocusPulseRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
  elapsed: number,
  label: string
) {
  const pulse = 0.65 + 0.35 * Math.sin(elapsed * 4.5);
  ctx.save();
  ctx.strokeStyle = withAlpha(color, 0.85 * pulse);
  ctx.lineWidth = 2.2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.ellipse(x, y, rx * (1 + 0.04 * pulse), ry * (1 + 0.04 * pulse), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = withAlpha('#0B0E14', 0.86);
  ctx.strokeStyle = withAlpha(color, 0.75);
  ctx.lineWidth = 1;
  ctx.font = '600 10px "JetBrains Mono", monospace';
  const tw = ctx.measureText(label).width;
  const bx = x - tw * 0.5 - 7;
  const by = y + ry + 6;
  ctx.beginPath();
  ctx.roundRect(bx, by, tw + 14, 18, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#F3F4F6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, by + 9.5);
  ctx.restore();
}

export function BaseDioramaCanvas({
  profile,
  teamColor,
  selectedAge,
  focusedChromosome,
  viewMode = 'settlement',
  className = '',
}: {
  profile: FactionProfile;
  teamColor: string;
  selectedAge: AgeTier;
  focusedChromosome: number | null;
  viewMode?: ShowcaseViewMode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const meta = BASE_META[profile.dominantBase];
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let width = 640;
    let height = 340;
    let rafId = 0;
    const startTs = performance.now();

    const drawSettlement = (elapsed: number) => {
      const cx = width * 0.5;
      const cy = height * 0.54;
      const scale = Math.min(width / 560, height / 310);

      // 1. Atmospheric slate-obsidian sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, '#0B0E14');
      sky.addColorStop(0.5, mixColors('#101724', meta.terrain, 0.45));
      sky.addColorStop(1, '#090C12');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Soft zenith glow behind Stadhuis
      const horizonGlow = ctx.createRadialGradient(
        cx,
        cy - 40 * scale,
        12,
        cx,
        cy,
        Math.max(width, height) * 0.52
      );
      horizonGlow.addColorStop(0, withAlpha(meta.glow, 0.16));
      horizonGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 0, width, height);

      // 2. 2.5D Isometric DNA Terrain Island / Valley Plateau
      const islandRx = 248 * scale;
      const islandRy = 122 * scale;

      // Cliff underside
      ctx.save();
      ctx.fillStyle = shadeColor(meta.terrain, -0.45);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 16 * scale, islandRx, islandRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Top fertile DNA ground
      const groundGrad = ctx.createRadialGradient(
        cx - 45 * scale,
        cy - 32 * scale,
        14 * scale,
        cx,
        cy,
        islandRx
      );
      groundGrad.addColorStop(0, shadeColor(meta.terrain, 0.25));
      groundGrad.addColorStop(0.75, meta.terrain);
      groundGrad.addColorStop(1, shadeColor(meta.terrain, -0.25));
      ctx.fillStyle = groundGrad;
      ctx.strokeStyle = withAlpha('#E5B869', 0.34);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, islandRx, islandRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Subtle DNA soil texture overlay inside the plateau
      const tile = getDnaSwatchCanvas(
        profile.dominantBase,
        meta.terrain,
        meta.color,
        selectedAge,
        24
      );
      const pat = ctx.createPattern(tile as CanvasImageSource, 'repeat');
      if (pat) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, islandRx - 2, islandRy - 2, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = pat;
        ctx.fillRect(cx - islandRx, cy - islandRy, islandRx * 2, islandRy * 2);
        ctx.restore();
      }
      ctx.restore();

      // 3. Era-Evolving Road Network (mud -> gravel -> cobble -> iron-paved -> lit transit)
      const roadColor =
        selectedAge === 1
          ? '#6E563B'
          : selectedAge === 2
          ? '#968265'
          : selectedAge === 3
          ? '#7B8491'
          : selectedAge === 4
          ? '#4E5868'
          : '#334155';
      const roadBorder =
        selectedAge === 5 ? withAlpha(meta.glow, 0.72) : withAlpha('#0B0E14', 0.55);

      const hub = { x: cx, y: cy - 8 * scale };
      const nodes = [
        { x: cx - 132 * scale, y: cy + 28 * scale }, // House
        { x: cx + 132 * scale, y: cy + 24 * scale }, // Barracks/Workshop
        { x: cx + 110 * scale, y: cy - 42 * scale }, // Tower
        { x: cx - 115 * scale, y: cy - 38 * scale }, // West House / Fort
        { x: cx, y: cy + 72 * scale }, // South plaza
      ];

      ctx.save();
      ctx.lineCap = 'round';
      for (const n of nodes) {
        ctx.strokeStyle = roadBorder;
        ctx.lineWidth = (selectedAge >= 3 ? 13 : 10) * scale;
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();

        ctx.strokeStyle = roadColor;
        ctx.lineWidth = (selectedAge >= 3 ? 9.5 : 7) * scale;
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();

        if (selectedAge === 5) {
          ctx.strokeStyle = withAlpha(meta.glow, 0.78);
          ctx.lineWidth = 1.6 * scale;
          ctx.setLineDash([7 * scale, 6 * scale]);
          ctx.beginPath();
          ctx.moveTo(hub.x, hub.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      // Central village plaza circle
      ctx.fillStyle = roadColor;
      ctx.strokeStyle = roadBorder;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.ellipse(hub.x, hub.y + 8 * scale, 42 * scale, 22 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 4. Depth-sorted 2.5D Buildings & Moving Citizens/Soldiers!
      type DrawItem = { y: number; draw: () => void };
      const items: DrawItem[] = [];

      const bSize = Math.round(118 * scale);
      const buildings: Array<{
        cls: BuildingClass;
        x: number;
        y: number;
        s: number;
      }> = [
        { cls: 'nexus', x: cx, y: cy - 16 * scale, s: Math.round(bSize * 1.18) },
        { cls: 'house', x: cx - 134 * scale, y: cy + 20 * scale, s: Math.round(bSize * 0.86) },
        {
          cls: selectedAge >= 3 ? 'fort' : 'house',
          x: cx - 118 * scale,
          y: cy - 42 * scale,
          s: Math.round(bSize * (selectedAge >= 3 ? 0.92 : 0.8)),
        },
        { cls: 'barracks', x: cx + 132 * scale, y: cy + 16 * scale, s: Math.round(bSize * 0.96) },
        { cls: 'tower', x: cx + 114 * scale, y: cy - 46 * scale, s: Math.round(bSize * 0.88) },
      ];

      for (const b of buildings) {
        items.push({
          y: b.y,
          draw: () => {
            ctx.save();
            ctx.translate(b.x - b.s * 0.5, b.y - b.s * 0.69);
            drawBuilding25D(ctx, b.s, b.cls, profile, teamColor, selectedAge);
            ctx.restore();
          },
        });
      }

      // Animated walking burgers & guards
      const unitSize = Math.round(62 * scale);
      for (const w of WALKERS) {
        const pos = samplePath(w.waypoints, w.phase + (reducedMotion ? 0 : elapsed * w.speed));
        const wx = cx + pos.x * islandRx * 1.35;
        const wy = cy + pos.y * islandRy * 1.35;
        const dir: UnitDirection = pos.dx >= 0 ? 6 : 0;
        const frameIdx: UnitAnimFrame = reducedMotion
          ? 0
          : ((Math.floor(elapsed * 5 + w.phase * 10) % 2) + 1) as UnitAnimFrame;

        items.push({
          y: wy,
          draw: () => {
            ctx.save();
            ctx.translate(wx - unitSize * 0.5, wy - unitSize * 0.8);
            drawUnit25D(ctx, unitSize, w.kind, profile, teamColor, selectedAge, dir, frameIdx);
            ctx.restore();
          },
        });
      }

      // Add an Apex Champion hero standing proudly near plaza from T3+
      if (selectedAge >= 3) {
        const ax = cx - 42 * scale;
        const ay = cy + 52 * scale;
        const aSize = Math.round(74 * scale);
        items.push({
          y: ay,
          draw: () => {
            ctx.save();
            ctx.translate(ax - aSize * 0.5, ay - aSize * 0.8);
            drawUnit25D(ctx, aSize, 'apex', profile, teamColor, selectedAge, PORTRAIT_DIR, 0);
            ctx.restore();
          },
        });
      }

      items.sort((a, b) => a.y - b.y);
      for (const it of items) it.draw();

      // 5. Interactive Chromosome Focus Highlight Ring
      if (focusedChromosome === 0) {
        drawFocusPulseRing(
          ctx,
          cx - 30 * scale,
          cy + 44 * scale,
          56 * scale,
          28 * scale,
          '#E5B869',
          elapsed,
          `C1 · ${meta.name} Textuur`
        );
      } else if (focusedChromosome === 1) {
        drawFocusPulseRing(
          ctx,
          cx - 134 * scale,
          cy + 20 * scale,
          52 * scale,
          28 * scale,
          '#4ADE80',
          elapsed,
          'C2 · Volk & Economie'
        );
      } else if (focusedChromosome === 2) {
        drawFocusPulseRing(
          ctx,
          cx + 128 * scale,
          cy + 6 * scale,
          62 * scale,
          36 * scale,
          '#FB7185',
          elapsed,
          'C3 · Krijgsleer & Garnizoen'
        );
      } else if (focusedChromosome === 3) {
        drawFocusPulseRing(
          ctx,
          cx,
          cy - 12 * scale,
          64 * scale,
          34 * scale,
          '#38BDF8',
          elapsed,
          'C4 · Stadhuis & Doctrine'
        );
      }
    };

    const drawCloseup = (elapsed: number) => {
      // Studio-lit 3-Pedestal Close-Up Showcase: Burger/Werker | Krijger | Hoofdgebouw
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#0D121D');
      bg.addColorStop(0.65, mixColors('#111827', meta.terrain, 0.35));
      bg.addColorStop(1, '#080B11');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural floor horizon
      const floorY = height * 0.72;
      ctx.fillStyle = withAlpha('#05070B', 0.65);
      ctx.fillRect(0, floorY, width, height - floorY);
      ctx.strokeStyle = withAlpha('#E5B869', 0.25);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, floorY);
      ctx.lineTo(width, floorY);
      ctx.stroke();

      const scale = Math.min(width / 560, height / 285);
      const slots: Array<{
        x: number;
        title: string;
        sub: string;
        kind: 'worker' | 'vanguard' | 'nexus';
        highlightChrom: number;
      }> = [
        {
          x: width * 0.2,
          title: 'Burger / Werker',
          sub:
            selectedAge === 1
              ? 'Stenen bijl & huiden'
              : selectedAge === 2
              ? 'Bronzen pikhouweel'
              : selectedAge === 3
              ? 'Gildehamer & tuniek'
              : selectedAge === 4
              ? 'Stoomsleutel & bril'
              : 'Laser-extractor & pak',
          kind: 'worker',
          highlightChrom: 1,
        },
        {
          x: width * 0.5,
          title: 'Krijger (Vanguard)',
          sub:
            selectedAge === 1
              ? 'Houten schild & speer'
              : selectedAge === 2
              ? 'Bronzen pantser & helm'
              : selectedAge === 3
              ? 'Stalen schild & hellebaard'
              : selectedAge === 4
              ? 'Klinknagel-pantser'
              : 'Composiet-schild & glaive',
          kind: 'vanguard',
          highlightChrom: 2,
        },
        {
          x: width * 0.8,
          title: 'Stadhuis (Nexus)',
          sub: `${AGE_LABELS[selectedAge]} · ${meta.name}-stijl`,
          kind: 'nexus',
          highlightChrom: 3,
        },
      ];

      const animFrame: UnitAnimFrame = reducedMotion
        ? 0
        : (Math.floor(elapsed * 2.1) % 4) as UnitAnimFrame;

      for (const slot of slots) {
        const py = height * 0.72;
        const rx = 68 * scale;
        const ry = 22 * scale;
        const isHighlighted =
          focusedChromosome === slot.highlightChrom ||
          (focusedChromosome === 0 && slot.kind !== 'nexus');

        // Spotlight cone
        const spot = ctx.createRadialGradient(slot.x, py - 68 * scale, 8, slot.x, py - 40 * scale, 110 * scale);
        spot.addColorStop(0, withAlpha(isHighlighted ? '#E5B869' : meta.glow, isHighlighted ? 0.24 : 0.12));
        spot.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = spot;
        ctx.beginPath();
        ctx.arc(slot.x, py - 55 * scale, 110 * scale, 0, Math.PI * 2);
        ctx.fill();

        // Pedestal disc
        ctx.save();
        ctx.fillStyle = '#182030';
        ctx.strokeStyle = isHighlighted ? '#E5B869' : withAlpha('#E5B869', 0.35);
        ctx.lineWidth = isHighlighted ? 2.2 : 1.2;
        ctx.beginPath();
        ctx.ellipse(slot.x, py + 5 * scale, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = mixColors('#1D2638', meta.terrain, 0.45);
        ctx.beginPath();
        ctx.ellipse(slot.x, py, rx * 0.94, ry * 0.86, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Large high-detail 2.5D Render!
        if (slot.kind === 'nexus') {
          const bSize = Math.round(182 * scale);
          ctx.save();
          ctx.translate(slot.x - bSize * 0.5, py - bSize * 0.67);
          drawBuilding25D(ctx, bSize, 'nexus', profile, teamColor, selectedAge);
          ctx.restore();
        } else {
          const uSize = Math.round((slot.kind === 'vanguard' ? 168 : 158) * scale);
          ctx.save();
          ctx.translate(slot.x - uSize * 0.5, py - uSize * 0.78);
          drawUnit25D(ctx, uSize, slot.kind, profile, teamColor, selectedAge, PORTRAIT_DIR, animFrame);
          ctx.restore();
        }

        // Clean high-contrast studio caption below pedestal
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = `700 ${Math.max(11, Math.round(12.5 * scale))}px "Space Grotesk", sans-serif`;
        ctx.fillStyle = '#F3F4F6';
        ctx.fillText(slot.title, slot.x, py + 34 * scale);

        ctx.font = `500 ${Math.max(10, Math.round(10.5 * scale))}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = '#B8C0CC';
        ctx.fillText(slot.sub, slot.x, py + 50 * scale);
        ctx.restore();
      }
    };

    const drawFrame = (elapsed: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (viewMode === 'closeup') {
        drawCloseup(elapsed);
      } else {
        drawSettlement(elapsed);
      }

      // Corner DNA Material Swatch Badge (subtle, informative, non-pill)
      const sw = 26;
      const sx = width - sw - 12;
      const sy = 10;
      const swatchTile = getDnaSwatchCanvas(
        profile.dominantBase,
        profile.morphology.primaryColor,
        profile.morphology.accentColor,
        selectedAge,
        24
      );
      ctx.save();
      ctx.fillStyle = withAlpha('#0B0E14', 0.82);
      ctx.strokeStyle = withAlpha('#E5B869', 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(sx - 124, sy - 2, 124 + sw + 6, sw + 4, 4);
      ctx.fill();
      ctx.stroke();

      ctx.drawImage(swatchTile as CanvasImageSource, sx, sy, sw, sw);
      ctx.strokeStyle = withAlpha('#F3F4F6', 0.35);
      ctx.strokeRect(sx, sy, sw, sw);

      ctx.textAlign = 'right';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#E5B869';
      ctx.fillText(`DNA ${profile.dominantBase} · ${meta.name}`, sx - 8, sy + 10);
      ctx.font = '500 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#B8C0CC';
      ctx.fillText(AGE_LABELS[selectedAge] + ' · ' + AGE_GENE_STATUS[selectedAge], sx - 8, sy + 22);
      ctx.restore();

      ctx.restore();
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(320, Math.floor(rect.width));
      height = Math.max(240, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      drawFrame((performance.now() - startTs) / 1000);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const tick = (now: number) => {
      drawFrame((now - startTs) / 1000);
      if (!reducedMotion) {
        rafId = requestAnimationFrame(tick);
      }
    };
    if (!reducedMotion) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [profile, teamColor, selectedAge, focusedChromosome, viewMode]);

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 min-h-[260px] w-full overflow-hidden bg-[#090C12] ${className}`}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />
    </div>
  );
}

/* ============================================================================
   5. VISUELE DNA-HELIX / GENOOM-BALK (With SVG Resonance Arcs & Codon Focus)
   ============================================================================ */

export function ChromosomeMatrix({
  profile,
  selectedAge,
  selectedCodonIndex,
  onSelectCodon,
  decryptedCodons,
  compact = false,
}: {
  profile: FactionProfile;
  selectedAge: AgeTier;
  selectedCodonIndex: number | null;
  onSelectCodon: (idx: number) => void;
  decryptedCodons?: boolean[];
  compact?: boolean;
}) {
  const pos1Active = selectedAge >= 2;
  const pos1Full = selectedAge >= 3;
  const pos2Active = selectedAge >= 4;
  const pos2Full = selectedAge >= 5;

  // Map C2 <-> C3 resonant relative indices (0..11) to codon column (0..3)
  const resonantCols = useMemo(() => {
    const map = new Map<number, { base: CoreBase; name: string }>();
    for (const r of profile.resonances) {
      const col = Math.floor(r.relativeIndex / 3);
      if (!map.has(col)) map.set(col, { base: r.base, name: r.name });
    }
    return map;
  }, [profile.resonances]);

  const activeFlatIdx = selectedCodonIndex ?? 0;
  const activeChr = Math.floor(activeFlatIdx / 4);
  const activeCol = activeFlatIdx % 4;
  const activeCodon = profile.chromosomes[activeChr]?.[activeCol];
  const activeDecrypted = !decryptedCodons || Boolean(decryptedCodons[activeFlatIdx]);

  return (
    <div className="space-y-2.5">
      {/* Visual 4-Strand Genome Matrix with SVG Resonance Arcs between C2 & C3 */}
      <div className="relative space-y-1.5">
        {profile.chromosomes.map((codons, cIdx) => {
          const isBetweenC2C3 = cIdx === 1 && resonantCols.size > 0;
          return (
            <div key={cIdx} className="space-y-1">
              <div className="grid grid-cols-[76px_repeat(4,minmax(0,1fr))] items-center gap-1.5">
                {/* Chromosome Track Label */}
                <div className="text-[11px] font-semibold text-[#B8C0CC] truncate">
                  {compact ? CHROM_SHORT[cIdx] : CHROM_SHORT[cIdx]}
                </div>

                {/* 4 Clickable Visual Codon Nodes */}
                {codons.map((codon, kIdx) => {
                  const flatIdx = cIdx * 4 + kIdx;
                  const isKnown = !decryptedCodons || Boolean(decryptedCodons[flatIdx]);
                  const isSelected = selectedCodonIndex === flatIdx;
                  const isResonant =
                    (cIdx === 1 || cIdx === 2) && isKnown && resonantCols.has(kIdx);

                  return (
                    <button
                      key={kIdx}
                      type="button"
                      onClick={() => onSelectCodon(flatIdx)}
                      title={
                        isKnown
                          ? `${CHROM_TITLES[cIdx]} · Codon ${kIdx + 1} (${codon.raw})`
                          : `Versleuteld codon (${CHROM_DECODE_HINTS[cIdx]})`
                      }
                      className={`group relative flex items-center justify-between gap-1 px-2 py-1.5 rounded-xs border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1D2536] border-[#E5B869] shadow-[0_0_0_1px_rgba(229,184,105,0.45)]'
                          : isResonant
                          ? 'bg-[#16202F] border-[#38BDF8]/55 hover:border-[#E5B869]/75'
                          : 'bg-[#101520] border-[#E5B869]/20 hover:border-[#E5B869]/55 hover:bg-[#161D2C]'
                      }`}
                    >
                      {!isKnown ? (
                        <span className="w-full flex items-center justify-center gap-1 text-[10px] font-mono text-[#7C8798]">
                          <Lock className="w-3 h-3" />
                          <span>???</span>
                        </span>
                      ) : (
                        <>
                          <div className="flex items-center gap-1">
                            {codon.symbols.map((sym, pos) => {
                              const active =
                                pos === 0 ||
                                (pos === 1 && pos1Active) ||
                                (pos === 2 && pos2Active);
                              const half =
                                (pos === 1 && pos1Active && !pos1Full) ||
                                (pos === 2 && pos2Active && !pos2Full);
                              const symColor =
                                sym === '!'
                                  ? '#FB923C'
                                  : sym === '?'
                                  ? '#E879F9'
                                  : BASE_META[sym].color;

                              return (
                                <span
                                  key={pos}
                                  className="inline-flex flex-col items-center leading-none"
                                >
                                  <GeneSymbolGlyph
                                    symbol={sym}
                                    size={compact ? 11 : 13}
                                    active={active}
                                  />
                                  <span
                                    className="font-mono text-[9px] font-bold mt-0.5"
                                    style={{
                                      color: active ? symColor : '#64748B',
                                      opacity: half ? 0.72 : 1,
                                    }}
                                  >
                                    {sym}
                                  </span>
                                </span>
                              );
                            })}
                          </div>

                          {/* Triplet / Overdrive micro marker */}
                          {codon.isTriplet && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-[#E5B869] shrink-0"
                              title="Homozygoot Triplet"
                            />
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Curved SVG Resonance Arcs directly linking matching C2 <-> C3 loci */}
              {isBetweenC2C3 && (
                <div className="grid grid-cols-[76px_repeat(4,minmax(0,1fr))] items-center gap-1.5 h-3.5">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-sky-300/90 truncate">
                    Resonantie
                  </span>
                  {[0, 1, 2, 3].map((col) => {
                    const res = resonantCols.get(col);
                    return (
                      <div key={col} className="h-full flex items-center justify-center">
                        {res ? (
                          <svg viewBox="0 0 80 16" className="w-full h-3.5 overflow-visible" aria-hidden="true">
                            <path
                              d="M 16 1 C 28 14, 52 14, 64 1"
                              fill="none"
                              stroke={BASE_META[res.base].color}
                              strokeWidth="1.6"
                              strokeOpacity="0.9"
                            />
                            <path
                              d="M 16 15 C 28 2, 52 2, 64 15"
                              fill="none"
                              stroke={BASE_META[res.base].color}
                              strokeWidth="1.6"
                              strokeOpacity="0.55"
                              strokeDasharray="3 2"
                            />
                            <circle cx="40" cy="8" r="2.6" fill={BASE_META[res.base].color} />
                          </svg>
                        ) : (
                          <span className="h-px w-full bg-[#E5B869]/12" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Concise Interactive Locus-Analyse Strip */}
      {activeCodon && (
        <div className="rts-subpanel px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
          {!activeDecrypted ? (
            <div className="flex items-center gap-2 text-[#B8C0CC]">
              <Lock className="w-3.5 h-3.5 text-[#E5B869]" />
              <span>
                {CHROM_TITLES[activeChr]} · Versleuteld ({CHROM_DECODE_HINTS[activeChr]})
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display font-bold text-[#E5B869] whitespace-nowrap">
                  {CHROM_TITLES[activeChr]}
                </span>
                <span className="text-[#64748B]" aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-[#F3F4F6] whitespace-nowrap">
                  {activeCodon.raw}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#B8C0CC]">
                <span>
                  Pos0:{' '}
                  <strong style={{ color: BASE_META[activeCodon.resolved[0]].color }}>
                    {activeCodon.resolved[0]}
                  </strong>{' '}
                  (100%)
                </span>
                <span className="text-[#475569]" aria-hidden="true">·</span>
                <span>
                  Pos1:{' '}
                  <strong
                    style={{
                      color: pos1Active ? BASE_META[activeCodon.resolved[1]].color : '#64748B',
                    }}
                  >
                    {activeCodon.resolved[1]}
                  </strong>{' '}
                  ({selectedAge === 1 ? '0%' : selectedAge === 2 ? '50%' : '100%'})
                </span>
                <span className="text-[#475569]" aria-hidden="true">·</span>
                <span>
                  Pos2:{' '}
                  <strong
                    style={{
                      color: pos2Active ? BASE_META[activeCodon.resolved[2]].color : '#64748B',
                    }}
                  >
                    {activeCodon.resolved[2]}
                  </strong>{' '}
                  ({selectedAge <= 3 ? '0%' : selectedAge === 4 ? '50%' : '100%'})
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
   6. TACTICAL 3-TAB DNA INSPECTOR DOSSIER
   ============================================================================ */

const UNIT_ORDER: readonly UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
const BUILDING_ORDER: readonly BuildingClass[] = ['nexus', 'house', 'barracks', 'tower', 'fort'];

function VectorStrengthBars({ multipliers }: { multipliers: BaseVectorMap }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
      {CORE_BASES.map((b) => {
        const val = multipliers[b];
        const pct = Math.max(8, Math.min(100, ((val - 0.7) / 0.7) * 100));
        const meta = BASE_META[b];
        return (
          <div key={b} className="space-y-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[#F3F4F6] font-medium truncate">
                <GeneSymbolGlyph symbol={b} size={11} />
                <span>{meta.name}</span>
              </span>
              <span className="font-mono tabular-nums text-[10px] text-[#B8C0CC]">
                {Math.round(val * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#090C12] rounded-xs overflow-hidden">
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: meta.color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DnaInspector({
  profile,
  teamColor,
  roleLabel,
  selectedAge,
  onAgeChange,
  decryptedCodons,
  modalMode = false,
}: DnaInspectorProps) {
  const [tab, setTab] = useState<'overview' | 'units' | 'buildings'>('overview');
  const [modalCodon, setModalCodon] = useState<number | null>(0);
  const ageData = profile.ages[selectedAge];
  const domMeta = BASE_META[profile.dominantBase];

  return (
    <aside className="rts-panel flex flex-col h-full min-h-0 overflow-hidden">
      {/* Header + 3-Tab Switcher */}
      <div className="px-3.5 pt-3 pb-2 border-b border-[#E5B869]/25 bg-[#0D1119] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[#B8C0CC] truncate">
              <span style={{ color: teamColor }} className="font-semibold">
                {roleLabel}
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                Tijdperk {AGE_ROMAN[selectedAge]} ({AGE_LABELS[selectedAge]})
              </span>
            </div>
            <h2 className="font-display text-sm font-bold text-[#F3F4F6] truncate mt-0.5">
              Volk &amp; Genoom-Dossier
            </h2>
          </div>

          {modalMode && (
            <div className="flex items-center gap-1 shrink-0">
              {AGE_TIERS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onAgeChange(a)}
                  className={`px-2 py-1 text-[11px] font-mono font-bold cursor-pointer ${
                    selectedAge === a
                      ? 'rts-subpanel-active text-[#E5B869]'
                      : 'rts-btn text-[#B8C0CC]'
                  }`}
                >
                  {AGE_ROMAN[a]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5" role="tablist">
          {(
            [
              ['overview', 'Overzicht'],
              ['units', 'Eenheden'],
              ['buildings', 'Gebouwen'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                tab === id
                  ? 'rts-subpanel-active text-[#E5B869]'
                  : 'rts-btn text-[#B8C0CC] hover:text-[#F3F4F6]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto rts-scroll p-3.5 space-y-3">
        {modalMode && (
          <div className="rts-subpanel p-3">
            <ChromosomeMatrix
              profile={profile}
              selectedAge={selectedAge}
              selectedCodonIndex={modalCodon}
              onSelectCodon={setModalCodon}
              decryptedCodons={decryptedCodons}
              compact
            />
          </div>
        )}

        {tab === 'overview' && (
          <>
            {/* DNA Material & Morphology Summary */}
            <div className="rts-subpanel p-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <DnaTextureSwatch
                  base={profile.dominantBase}
                  primary={profile.morphology.primaryColor}
                  accent={profile.morphology.accentColor}
                  age={selectedAge}
                  size={44}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-[#B8C0CC]">
                    Dominant DNA · {domMeta.name} ({profile.dominantBase})
                  </div>
                  <div className="font-display text-sm font-bold text-[#F3F4F6] truncate">
                    {domMeta.textureLabel}
                  </div>
                  <div className="text-[11px] text-[#B8C0CC] font-mono tabular-nums">
                    Chassis: {CHASSIS_NL[profile.morphology.chassis]} · Secundair:{' '}
                    {BASE_META[profile.secondaryBase].name}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#E5B869]/18 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono tabular-nums text-[#B8C0CC]">
                <span>Oogst {Math.round(ageData.gatherRateMult * 100)}%</span>
                <span aria-hidden="true">·</span>
                <span>Bouw {Math.round(ageData.buildSpeedMult * 100)}%</span>
                <span aria-hidden="true">·</span>
                <span>Entropie {profile.culture.entropy.toFixed(2)}</span>
              </div>
            </div>

            {/* Culture & AI Doctrine */}
            <div className="rts-subpanel p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-display font-bold text-[#F3F4F6]">
                  {profile.culture.label}
                </span>
                <span className="font-mono text-[11px] text-[#E5B869]">
                  {profile.aiPersonality.label}
                </span>
              </div>
              <p className="text-xs text-[#B8C0CC] leading-relaxed">
                {profile.culture.summary}
              </p>
            </div>

            {/* Apex Trait & Cross-Chromosome Resonances */}
            <div className="rts-subpanel p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#E5B869]">
                  Apex-Eigenschap · {profile.apexTrait.name}
                </span>
                <span className="text-[10px] font-mono text-[#B8C0CC]">
                  {profile.apexTrait.title}
                </span>
              </div>
              <p className="text-xs text-[#F3F4F6]/90 leading-relaxed">
                {profile.apexTrait.description}
              </p>

              {profile.resonances.length > 0 && (
                <div className="pt-2 border-t border-[#E5B869]/18 space-y-1.5">
                  <div className="text-[11px] font-semibold text-sky-300">
                    C2 ↔ C3 Resonantie-Synergie
                  </div>
                  {profile.resonances.map((r) => (
                    <div key={r.id} className="text-xs text-[#B8C0CC] leading-snug">
                      <span className="font-mono font-bold text-[#F3F4F6]">
                        {r.base}+{r.base}
                      </span>{' '}
                      <span className="font-semibold text-[#F3F4F6]">{r.name}:</span>{' '}
                      {r.description}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 8 Genetic Vectors */}
            <div className="rts-subpanel p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-bold text-[#F3F4F6]">
                  Genetische Vectoren
                </span>
                <span className="font-mono text-[10px] text-[#E5B869]">
                  {AGE_GENE_STATUS[selectedAge]}
                </span>
              </div>
              <VectorStrengthBars multipliers={ageData.multipliers} />
            </div>
          </>
        )}

        {tab === 'units' && (
          <div className="space-y-2">
            {UNIT_ORDER.map((uc) => {
              const bp = ageData.units[uc];
              const locked = bp.unlockAge > selectedAge;
              return (
                <div
                  key={uc}
                  className={`rts-subpanel p-2.5 flex items-start gap-3 ${
                    locked ? 'opacity-65' : ''
                  }`}
                >
                  <EntityPortrait25D
                    profile={profile}
                    teamColor={teamColor}
                    age={selectedAge}
                    unitClass={uc}
                    size={64}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs font-bold text-[#F3F4F6] truncate">
                        {bp.name}
                      </span>
                      <span className="text-[10px] font-mono text-[#E5B869] whitespace-nowrap">
                        {locked ? `Tijdperk ${AGE_ROMAN[bp.unlockAge]}` : bp.roleLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#B8C0CC]">
                      <span>HP {bp.hp}</span>
                      <span aria-hidden="true">·</span>
                      <span>DPS {bp.dps}</span>
                      <span aria-hidden="true">·</span>
                      <span>Pantser {bp.armor}</span>
                      <span aria-hidden="true">·</span>
                      <span>Snel {bp.speed}</span>
                    </div>

                    <ResourceCostInline cost={bp.cost} compact />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'buildings' && (
          <div className="space-y-2">
            {BUILDING_ORDER.map((bc) => {
              const bp = ageData.buildings[bc];
              const locked = bp.unlockAge > selectedAge;
              return (
                <div
                  key={bc}
                  className={`rts-subpanel p-2.5 flex items-start gap-3 ${
                    locked ? 'opacity-65' : ''
                  }`}
                >
                  <EntityPortrait25D
                    profile={profile}
                    teamColor={teamColor}
                    age={selectedAge}
                    buildingClass={bc}
                    size={64}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs font-bold text-[#F3F4F6] truncate">
                        {bp.name}
                      </span>
                      <span className="text-[10px] font-mono text-[#E5B869] whitespace-nowrap">
                        {locked ? `Tijdperk ${AGE_ROMAN[bp.unlockAge]}` : bp.roleLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#B8C0CC]">
                      <span>HP {bp.hp}</span>
                      <span aria-hidden="true">·</span>
                      <span>Pantser {bp.armor}</span>
                      {bp.attackDamage > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Aanval {bp.attackDamage}</span>
                        </>
                      )}
                      {bp.populationProvided > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>+{bp.populationProvided} Pop</span>
                        </>
                      )}
                    </div>

                    <ResourceCostInline cost={bp.cost} compact />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

/* ============================================================================
   7. IN-GAME DNA SCANNER DRAWER (Overlay above Battlefield Canvas)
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
  const [selectedCodonIdx, setSelectedCodonIdx] = useState<number | null>(0);

  const selected =
    participants.find((p) => p.id === selectedFactionId) ?? participants[0];

  useEffect(() => {
    setModalAge(playerAge);
  }, [playerAge]);

  if (!open || !selected) return null;

  const mask = selected.isPlayer ? undefined : decryptedCodonsByFaction[selected.id];
  const intel = enemyIntelByFaction[selected.id];
  const decodedCount = selected.isPlayer ? 16 : (mask ? mask.filter(Boolean).length : 0);
  const displayAge: AgeTier = selected.isPlayer ? playerAge : (intel?.age ?? 1);

  return (
    <>
      <aside className="rts-panel-elevated fixed top-16 right-3 bottom-3 w-[380px] max-w-[calc(100vw-24px)] z-30 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[#E5B869]/30 bg-[#0D1119] px-3.5 py-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Dna className="h-4 w-4 text-[#E5B869] shrink-0" />
            <h2 className="font-display text-sm font-bold text-[#F3F4F6] truncate">
              Genoom-Scanner
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setModalAge(displayAge);
                setFullModalOpen(true);
              }}
              className="rts-btn inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3 text-[#E5B869]" />
              Dossier
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Sluit DNA Scanner"
              className="rts-btn p-1.5 text-[#B8C0CC] hover:text-[#F3F4F6] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Faction Selector Tabs */}
        <div className="flex items-center gap-1.5 border-b border-[#E5B869]/20 bg-[#090C12] px-2.5 py-2 overflow-x-auto shrink-0">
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
                  active
                    ? 'rts-subpanel-active text-[#E5B869]'
                    : 'rts-subpanel text-[#B8C0CC] hover:text-[#F3F4F6]'
                }`}
              >
                <span className="h-2 w-2 shrink-0" style={{ backgroundColor: p.teamColor }} />
                <span>{p.isPlayer ? 'Jouw DNA' : p.label}</span>
                <span className="font-mono text-[10px] tabular-nums text-[#B8C0CC]">
                  {count}/16
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Decoded Genome Body */}
        <div className="flex-1 overflow-y-auto rts-scroll p-3 space-y-3">
          <div className="rts-subpanel p-3 space-y-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <HeraldicCrest profile={selected.profile} teamColor={selected.teamColor} size={36} />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-[#B8C0CC] flex items-center gap-1.5">
                  <span className="font-semibold text-[#F3F4F6]">{selected.label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#E5B869]">
                    Tijdperk {AGE_ROMAN[displayAge]} ({AGE_LABELS[displayAge]})
                  </span>
                </div>
                <div className="font-display text-sm font-bold text-[#F3F4F6] truncate">
                  {selected.profile.factionName}
                </div>
              </div>
            </div>

            {!selected.isPlayer && (
              <div className="flex items-center justify-between text-[11px] text-[#B8C0CC] pt-1.5 border-t border-[#E5B869]/18">
                <span className="inline-flex items-center gap-1">
                  {decodedCount > 0 ? (
                    <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  Ontcijferd: {decodedCount}/16 codons
                </span>
                <span className="font-mono tabular-nums">
                  Gevecht {intel?.combatSeconds ?? 0}s
                </span>
              </div>
            )}
          </div>

          <ChromosomeMatrix
            profile={selected.profile}
            selectedAge={displayAge}
            selectedCodonIndex={selectedCodonIdx}
            onSelectCodon={setSelectedCodonIdx}
            decryptedCodons={mask}
            compact
          />

          <div className="rts-subpanel p-2.5 font-mono text-[10.5px] leading-relaxed text-[#E5B869] break-all">
            {formatMaskedDnaString(selected.profile, mask)}
          </div>

          <button
            type="button"
            onClick={() => {
              setModalAge(displayAge);
              setFullModalOpen(true);
            }}
            className="rts-btn w-full py-2 px-3 flex items-center justify-between text-xs font-semibold text-[#F3F4F6] cursor-pointer"
          >
            <span>Open Volledig Volk-Dossier</span>
            <ChevronRight className="w-4 h-4 text-[#E5B869]" />
          </button>
        </div>
      </aside>

      {/* Full Modal Dossier */}
      {fullModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070B]/80 backdrop-blur-xs p-4"
        >
          <div className="relative w-full max-w-[640px] h-[82vh] flex flex-col">
            <button
              type="button"
              onClick={() => setFullModalOpen(false)}
              aria-label="Sluit volledig dossier"
              className="rts-btn absolute -top-2 -right-2 z-10 p-1.5 text-[#F3F4F6] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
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
      )}
    </>
  );
}
