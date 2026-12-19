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
  UnitClass,
} from '../dna/genomeTypes';
import { bakeFactionSprites, blitSpriteToCanvas, SpriteSurface } from '../dna/spriteBaker';
import { HudEnemyIntelSummary } from '../engine/gameState';

export interface DnaInspectorProps {
  profile: FactionProfile;
  teamColor: string;
  roleLabel: string;
  selectedAge: AgeTier;
  onAgeChange: (age: AgeTier) => void;
  /** Optional 16-entry mask for in-game Genetic Fog of War */
  decryptedCodons?: boolean[];
}

const AGE_ROMAN: Record<AgeTier, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const CHASSIS_NL: Record<ChassisType, string> = {
  bipedal: 'Tweebenig',
  insectoid: 'Insectoïde',
  hover: 'Zwevend',
  tracked: 'Rupsband',
};
const CHROM_TITLES = [
  'Chromosoom 1 · Morfologie',
  'Chromosoom 2 · Economie',
  'Chromosoom 3 · Krijgsleer',
  'Chromosoom 4 · Doctrine & AI',
] as const;
const CHROM_DECODE_HINTS = [
  'Visueel contact',
  'Spot gebouwen / economie',
  'Gevechtscontact / kills',
  'Tijdperk-overgang / Fort',
] as const;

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

function ChromosomeMatrix({
  profile,
  selectedAge,
  decryptedCodons,
  compact = false,
}: {
  profile: FactionProfile;
  selectedAge: AgeTier;
  decryptedCodons?: boolean[];
  compact?: boolean;
}) {
  return (
    <div
      id={compact ? undefined : 'genoom'}
      className={compact ? 'space-y-2.5' : 'pt-6 grid grid-cols-1 xl:grid-cols-2 gap-4'}
    >
      {profile.chromosomes.map((codons, cIdx) => {
        const chromDecodedCount = decryptedCodons
          ? codons.filter((_, kIdx) => decryptedCodons[cIdx * 4 + kIdx]).length
          : 4;
        return (
          <div
            key={cIdx}
            className={`bg-[#0B0F18] border border-slate-800/80 rounded-md ${
              compact ? 'p-2.5' : 'p-4'
            }`}
          >
            <div className={`flex items-center justify-between gap-2 ${compact ? 'mb-2' : 'mb-3'}`}>
              <h2 className="text-xs font-sans font-semibold text-slate-300 truncate">
                {CHROM_TITLES[cIdx]}
              </h2>
              <span className="text-[10px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                {decryptedCodons && chromDecodedCount < 4
                  ? `${chromDecodedCount}/4 · ${CHROM_DECODE_HINTS[cIdx]}`
                  : `Loci ${cIdx * 12}–${cIdx * 12 + 11}`}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {codons.map((codon, kIdx) => {
                const globalIdx = cIdx * 4 + kIdx;
                const masked = decryptedCodons ? !decryptedCodons[globalIdx] : false;
                return (
                  <div
                    key={kIdx}
                    className={`${compact ? 'px-1.5 py-1.5' : 'px-2 py-2'} rounded border text-center font-mono ${
                      codon.isTriplet && !masked
                        ? 'bg-amber-500/10 border-amber-500/40'
                        : masked
                        ? 'bg-[#090C12] border-slate-800/70'
                        : 'bg-[#111622] border-slate-800'
                    }`}
                  >
                    {masked ? (
                      <span className="text-xs tracking-widest text-slate-600">???</span>
                    ) : (
                      <div
                        className={`flex items-center justify-center gap-0.5 ${
                          compact ? 'text-xs' : 'text-sm'
                        } font-semibold tracking-wider`}
                      >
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
                              title={
                                pos === 0
                                  ? 'Pos0 Dominant (Tijdperk I, w=3)'
                                  : pos === 1
                                  ? 'Pos1 Modulator (Tijdperk II, w=2)'
                                  : 'Pos2 Latent (Tijdperk III 50%, IV 100%, w=4)'
                              }
                              className={
                                isCat
                                  ? 'text-rose-400'
                                  : latentAwake
                                  ? 'text-amber-300'
                                  : active
                                  ? 'text-slate-100'
                                  : 'text-slate-600'
                              }
                            >
                              {sym}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <div className="mt-0.5 text-[10px] text-slate-500 truncate">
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
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
const BASE_META: Record<CoreBase, { name: string; focus: string; color: string }> = {
  F: { name: 'Ferro', focus: 'Pantser & Melee', color: '#94A3B8' },
  V: { name: 'Vita', focus: 'Regen & Biomassa', color: '#4ADE80' },
  A: { name: 'Aether', focus: 'Bereik & Tech', color: '#38BDF8' },
  K: { name: 'Kinetiek', focus: 'Snelheid & Charge', color: '#FBBF24' },
  S: { name: 'Structuur', focus: 'Gebouw-HP & Symmetrie', color: '#E2B46D' },
  X: { name: 'Chaos', focus: 'Crits & Stekels', color: '#FB7185' },
  O: { name: 'Oikos', focus: 'Oogst & Kosten', color: '#2DD4BF' },
  N: { name: 'Nox', focus: 'Zicht & Hinderlaag', color: '#A78BFA' },
};

const UNIT_ORDER: UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
const BUILDING_ORDER: BuildingClass[] = ['nexus', 'house', 'barracks', 'tower', 'fort'];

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

function ZScoreRadar({ multipliers, accent }: { multipliers: BaseVectorMap; accent: string }) {
  const cx = 115;
  const cy = 115;
  const maxR = 82;
  const pointAt = (idx: number, mult: number) => {
    const angle = (idx / 8) * Math.PI * 2 - Math.PI / 2;
    const norm = (mult - 0.55) / (1.45 - 0.55);
    const r = Math.max(10, norm * maxR);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r] as const;
  };
  const poly = (vals: number[]) =>
    vals.map((v, i) => pointAt(i, v).map((n) => n.toFixed(1)).join(',')).join(' ');

  return (
    <svg viewBox="0 0 230 230" className="w-full max-w-[230px] mx-auto" aria-label="Z-score radar">
      {[0.7, 1.0, 1.2, 1.4].map((ring) => (
        <polygon
          key={ring}
          points={poly(CORE_BASES.map(() => ring))}
          fill="none"
          stroke={ring === 1.0 ? '#475569' : '#1E293B'}
          strokeDasharray={ring === 1.0 ? '3 3' : undefined}
          strokeWidth={ring === 1.0 ? 1.2 : 1}
        />
      ))}
      {CORE_BASES.map((b, i) => {
        const [x2, y2] = pointAt(i, 1.45);
        const [lx, ly] = pointAt(i, 1.6);
        return (
          <g key={b}>
            <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#1E293B" strokeWidth={1} />
            <text
              x={lx}
              y={ly + 4}
              textAnchor="middle"
              className="fill-slate-300 text-[11px] font-mono font-semibold"
            >
              {b}
            </text>
          </g>
        );
      })}
      <polygon
        points={poly(CORE_BASES.map((b) => multipliers[b]))}
        fill={`${accent}30`}
        stroke={accent}
        strokeWidth={2}
      />
    </svg>
  );
}

export function DnaInspector({
  profile,
  teamColor,
  roleLabel,
  selectedAge,
  onAgeChange,
  decryptedCodons,
}: DnaInspectorProps) {
  const ageData = profile.ages[selectedAge];
  const sprites = useMemo(
    () => bakeFactionSprites(profile, teamColor, 120),
    [profile, teamColor]
  );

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

  return (
    <div className="space-y-8">
      {/* Faction Identity & Age Progression Bar */}
      <section className="bg-[#111622] border border-slate-800/90 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-800/80">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-slate-200">{roleLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{totalDecoded >= 8 ? profile.culture.label : 'Cultuur versleuteld'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {totalDecoded >= 8 ? `H = ${profile.culture.entropy.toFixed(2)}` : 'H = ?.??'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{c1Decoded >= 1 ? CHASSIS_NL[profile.morphology.chassis] : 'Chassis ???'}</span>
              <span aria-hidden="true">·</span>
              <span>{c1Decoded >= 2 ? symmetryLabel : 'Morfologie ???'}</span>
              <span aria-hidden="true">·</span>
              <span>AI: {c4Decoded >= 1 ? profile.aiPersonality.label : 'Onbekende doctrine'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
              {profile.factionName}
            </h1>
            <p className="text-sm text-slate-400">
              {totalDecoded >= 8
                ? profile.culture.summary
                : `Genetische Fog of War actief (${totalDecoded}/16 codons gedecodeerd).`}
            </p>
            {isPartiallyMasked && (
              <div className="pt-1 font-mono text-xs text-cyan-300/90 break-all">
                {maskedDnaText}
              </div>
            )}
          </div>

          <div className="w-full lg:w-[340px] shrink-0 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Simulatie-tijdperk</span>
              <span className="font-mono tabular-nums text-amber-400 font-medium">
                Tijdperk {AGE_ROMAN[selectedAge]} · Latent Pos2:{' '}
                {Math.round(ageData.latentWeightFactor * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={4}
              step={1}
              value={selectedAge}
              aria-label="Kies Tijdperk I tot en met IV"
              onChange={(e) => onAgeChange(Number(e.target.value) as AgeTier)}
              className="age-slider w-full"
            />
            <div className="grid grid-cols-4 gap-1">
              {([1, 2, 3, 4] as AgeTier[]).map((age) => (
                <button
                  key={age}
                  type="button"
                  onClick={() => onAgeChange(age)}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    selectedAge === age
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                      : 'bg-[#0B0F18] text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  Tijdperk {AGE_ROMAN[age]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 4 Chromosomes Matrix */}
        <ChromosomeMatrix
          profile={profile}
          selectedAge={selectedAge}
          decryptedCodons={decryptedCodons}
        />

        {/* Mutations & Resonances Strip */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4 pt-5 border-t border-slate-800/80">
          <div>
            <div className="text-xs text-slate-400 mb-1">
              Apex Unieke Eigenschap ({profile.apexTrait.source === 'triplet' ? 'Homozygoot Triplet' : 'Chromosoom 3'})
            </div>
            {c3Decoded >= 2 ? (
              <>
                <div className="text-sm font-semibold text-amber-300">
                  {profile.apexTrait.name} · {profile.apexTrait.title}
                </div>
                <p className="text-xs text-slate-400 mt-1">{profile.apexTrait.description}</p>
              </>
            ) : (
              <p className="text-xs text-slate-500 font-mono">
                Versleuteld — decodeer ≥ 2 Krijgs-codons (C3) door gevechtscontact.
              </p>
            )}
          </div>

          <div>
            <div className="text-xs text-slate-400 mb-1">Cross-Chromosoom Resonanties (C2 ↔ C3)</div>
            {profile.resonances.length === 0 ? (
              <p className="text-xs text-slate-500">
                Geen directe locus-resonantie tussen Chromosoom 2 en 3.
              </p>
            ) : (
              <div className="space-y-1.5">
                {profile.resonances.map((r) => {
                  const codonOffset = Math.floor(r.relativeIndex / 3);
                  const unlocked =
                    !decryptedCodons ||
                    (decryptedCodons[4 + codonOffset] && decryptedCodons[8 + codonOffset]);
                  return (
                    <div key={r.id}>
                      {unlocked ? (
                        <>
                          <div className="text-xs font-semibold text-slate-100">
                            {r.base}+{r.base} · {r.name}
                          </div>
                          <div className="text-xs text-slate-400">{r.description}</div>
                        </>
                      ) : (
                        <div className="text-xs font-mono text-slate-500">
                          ?+? · Versleutelde resonantie (decodeer C2 &amp; C3)
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="text-xs text-slate-400 mb-1">Katalysatoren &amp; Economie-Factoren</div>
            {!isPartiallyMasked ? (
              <div className="text-xs text-slate-200 font-mono tabular-nums space-y-1">
                <div>
                  Oogst: {Math.round(ageData.gatherRateMult * 100)}% · Bouwsnelheid:{' '}
                  {Math.round(ageData.buildSpeedMult * 100)}%
                </div>
                <div>
                  Tijdperk-kosten: {Math.round(ageData.ageUpgradeCostMult * 100)}% · Kritieke bonus: +
                  {Math.round(ageData.anomalyCritBonus * 100)}%
                </div>
                <div className="text-slate-400">
                  Overdrive (!): {profile.overdriveCount} (-{Math.round(ageData.overdrivePenalty * 100)}% tegenstat) · Anomalie (?): {profile.anomalyCount}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 font-mono">
                Volledige economische vectoren worden ontgrendeld bij 16/16 gedecodeerde codons.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Z-Score Vector Normalization Section */}
      <section id="balans" className="bg-[#111622] border border-slate-800/90 rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
          <h2 className="text-lg font-semibold text-slate-100">
            Zero-Sum Z-Score Vectorbalans (Tijdperk {AGE_ROMAN[selectedAge]})
          </h2>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            Begrenzing: 0.70× – 1.40× · Pos0 (3) / Pos1 (2) / Pos2 ({4 * ageData.latentWeightFactor})
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-4">
            <ZScoreRadar multipliers={ageData.multipliers} accent={teamColor} />
          </div>
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            {CORE_BASES.map((base) => {
              const mult = ageData.multipliers[base];
              const pct = ((mult - 0.7) / (1.4 - 0.7)) * 100;
              const delta = Math.round((mult - 1) * 100);
              return (
                <div key={base} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium">
                      <span className="font-mono font-semibold mr-1.5" style={{ color: BASE_META[base].color }}>
                        {base}
                      </span>
                      {BASE_META[base].name}{' '}
                      <span className="text-slate-500">· {BASE_META[base].focus}</span>
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        delta > 6 ? 'text-emerald-400' : delta < -6 ? 'text-rose-400' : 'text-slate-300'
                      }`}
                    >
                      {mult.toFixed(2)}× ({delta >= 0 ? `+${delta}%` : `${delta}%`})
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#090C12] rounded overflow-hidden relative">
                    <div
                      className="h-full transition-all duration-150"
                      style={{ width: `${Math.max(4, Math.min(100, pct))}%`, backgroundColor: BASE_META[base].color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Baked Units Grid */}
      <section id="eenheden" className="bg-[#111622] border border-slate-800/90 rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
          <h2 className="text-lg font-semibold text-slate-100">
            Eenheden & Lanchester Kostprijs-Balans
          </h2>
          <span className="text-xs text-slate-400">
            Live Canvas-sprites (Chromosoom 1) · Kostenschaal: PowerIndex^0.65 [0.80×–1.45×]
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {UNIT_ORDER.map((uc) => {
            const u = ageData.units[uc];
            const locked = selectedAge < u.unlockAge;
            return (
              <div
                key={uc}
                className={`bg-[#0B0F18] border rounded-md p-4 flex flex-col justify-between ${
                  locked ? 'border-slate-800/60 opacity-75' : 'border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                    <span>{u.roleLabel}</span>
                    <span className="font-mono">Tijdperk {AGE_ROMAN[u.unlockAge]}</span>
                  </div>
                  <div className="bg-[#090C12] border border-slate-800/70 rounded flex items-center justify-center py-3 mb-3">
                    <SpriteCanvas surface={sprites.units[uc]} size={88} />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100 truncate">{u.name}</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{u.countersText}</p>

                  <dl className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-2 gap-y-1.5 text-xs font-mono tabular-nums">
                    <dt className="text-slate-500">HP / Regen</dt>
                    <dd className="text-right text-slate-200">{u.hp} (+{u.hpRegen})</dd>
                    <dt className="text-slate-500">DPS / Crit</dt>
                    <dd className="text-right text-slate-200">{u.dps} ({Math.round(u.critChance * 100)}%)</dd>
                    <dt className="text-slate-500">Pantser</dt>
                    <dd className="text-right text-slate-200">{u.armor}</dd>
                    <dt className="text-slate-500">Snelheid</dt>
                    <dd className="text-right text-slate-200">{u.speed}</dd>
                    <dt className="text-slate-500">Bereik</dt>
                    <dd className="text-right text-slate-200">{u.range}</dd>
                    <dt className="text-slate-500">Power / Kost</dt>
                    <dd className="text-right text-amber-300">
                      {u.powerIndex.toFixed(2)} / {u.costMultiplier.toFixed(2)}×
                    </dd>
                  </dl>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-emerald-400">B {u.cost.biomass}</span>
                  <span className="text-slate-300">E {u.cost.ore}</span>
                  <span className="text-sky-400">A {u.cost.aether}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Baked Buildings Grid */}
      <section id="gebouwen" className="bg-[#111622] border border-slate-800/90 rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
          <h2 className="text-lg font-semibold text-slate-100">Gebouwen & Infrastructuur</h2>
          <span className="text-xs text-slate-400">
            Architectuur gevormd door Chromosoom 1 & Structuur-vector (S)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {BUILDING_ORDER.map((bc) => {
            const b = ageData.buildings[bc];
            return (
              <div
                key={bc}
                className="bg-[#0B0F18] border border-slate-800 rounded-md p-4 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                    <span>{b.roleLabel}</span>
                    <span className="font-mono">Tijdperk {AGE_ROMAN[b.unlockAge]}</span>
                  </div>
                  <div className="bg-[#090C12] border border-slate-800/70 rounded flex items-center justify-center py-3 mb-3">
                    <SpriteCanvas surface={sprites.buildings[bc]} size={92} />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{b.name}</h3>

                  <dl className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-2 gap-y-1.5 text-xs font-mono tabular-nums">
                    <dt className="text-slate-500">HP / Pantser</dt>
                    <dd className="text-right text-slate-200">{b.hp} / {b.armor}</dd>
                    <dt className="text-slate-500">Bouwtijd</dt>
                    <dd className="text-right text-slate-200">{b.buildTime}s</dd>
                    <dt className="text-slate-500">Zicht (LOS)</dt>
                    <dd className="text-right text-slate-200">{b.vision}</dd>
                    {b.attackDamage > 0 ? (
                      <>
                        <dt className="text-slate-500">Aanval</dt>
                        <dd className="text-right text-amber-300">
                          {b.attackDamage} ({b.attackRange}r)
                        </dd>
                      </>
                    ) : (
                      <>
                        <dt className="text-slate-500">Populatie</dt>
                        <dd className="text-right text-slate-200">
                          {b.populationProvided > 0 ? `+${b.populationProvided}` : '—'}
                        </dd>
                      </>
                    )}
                  </dl>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-emerald-400">B {b.cost.biomass}</span>
                  <span className="text-slate-300">E {b.cost.ore}</span>
                  <span className="text-sky-400">A {b.cost.aether}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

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
        className="pointer-events-auto absolute top-14 right-3 bottom-50 z-30 flex w-[410px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-md border border-slate-700/90 bg-[#0B0F18]/96 shadow-2xl backdrop-blur"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Dna className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="font-display text-sm font-bold tracking-wide text-slate-100 truncate">
              DNA Scanner
            </span>
            <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
              (G)
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setModalAge(displayAge);
                setFullModalOpen(true);
              }}
              title="Open volledig DNA-dossier"
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#121826] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-400/60 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="h-3 w-3 text-cyan-400" />
              Dossier
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Sluit DNA Scanner"
              className="rounded border border-slate-800 bg-[#121826] p-1 text-slate-400 hover:text-slate-100 hover:border-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Faction Tabs (Player + All NPC Enemies) */}
        <div className="flex items-center gap-1 border-b border-slate-800/90 bg-[#090C12] px-2.5 py-2 overflow-x-auto">
          {participants.map((p) => {
            const pMask = decryptedCodonsByFaction[p.id];
            const count = p.isPlayer ? 16 : (pMask ? pMask.filter(Boolean).length : 0);
            const active = p.id === selected.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedFactionId(p.id)}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-slate-50'
                    : 'border-slate-800 bg-[#111622] text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-xs shrink-0"
                  style={{ backgroundColor: p.teamColor }}
                />
                <span>{p.isPlayer ? 'Jouw DNA' : p.label}</span>
                <span className="font-mono text-[10px] tabular-nums text-slate-400">
                  {count}/16
                </span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Live DNA Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Identity & Masked CIV-48 Sequence */}
          <div className="rounded border border-slate-800 bg-[#111622] p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-200">{selected.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>Tijdperk {AGE_ROMAN[displayAge]}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {c4Decoded >= 1 ? selected.profile.aiPersonality.label : 'Doctrine ???'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-50 truncate mt-0.5">
                  {selected.isPlayer || intel?.spotted
                    ? selected.profile.factionName
                    : `Onbekend Volk (${selected.label})`}
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums whitespace-nowrap ${
                  decodedCount === 16
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                }`}
              >
                {decodedCount === 16 ? <Eye className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {decodedCount}/16
              </span>
            </div>

            {/* Live Masked/Active CIV-48 String */}
            <div className="rounded border border-slate-800 bg-[#090C12] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-cyan-200 break-all">
              {dnaDisplay}
            </div>

            {/* Enemy Decryption Progress & Combat Intel */}
            {!selected.isPlayer && (
              <div className="space-y-1.5 pt-0.5">
                <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-300"
                    style={{ width: `${Math.round((decodedCount / 16) * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                  <span>
                    Contact: {intel?.spotted ? 'Gespot' : 'Ongezien'} · Gevecht {intel?.combatSeconds ?? 0}s
                  </span>
                  <span>Verslagen: {intel?.killsAgainst ?? 0}</span>
                </div>
              </div>
            )}
          </div>

          {/* 4-Chromosome Live Codon Matrix (Reused from DnaInspector) */}
          <ChromosomeMatrix
            profile={selected.profile}
            selectedAge={displayAge}
            decryptedCodons={mask}
            compact
          />

          {/* Active Resonances & Apex Trait */}
          <div className="rounded border border-slate-800 bg-[#111622] p-3 space-y-2.5">
            <div>
              <div className="text-[11px] font-semibold text-slate-300 mb-1">
                Cross-Chromosoom Resonanties (C2 ↔ C3)
              </div>
              {selected.profile.resonances.length === 0 ? (
                <p className="text-[11px] text-slate-500">Geen resonanties aanwezig.</p>
              ) : (
                <div className="space-y-1.5">
                  {selected.profile.resonances.map((r) => {
                    const codonOffset = Math.floor(r.relativeIndex / 3);
                    const unlocked =
                      !mask || (mask[4 + codonOffset] && mask[8 + codonOffset]);
                    return (
                      <div
                        key={r.id}
                        className="rounded border border-slate-800/80 bg-[#0B0F18] px-2.5 py-1.5"
                      >
                        {unlocked ? (
                          <>
                            <div className="text-[11px] font-semibold text-emerald-300">
                              {r.base}+{r.base} · {r.name}
                            </div>
                            <div className="text-[11px] text-slate-400">{r.description}</div>
                          </>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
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

            <div className="pt-2 border-t border-slate-800/80">
              <div className="text-[11px] font-semibold text-slate-300 mb-1">
                Apex Unieke Eigenschap
              </div>
              {c3Decoded >= 2 ? (
                <div className="rounded border border-amber-500/25 bg-amber-500/5 px-2.5 py-1.5">
                  <div className="text-[11px] font-semibold text-amber-300">
                    {selected.profile.apexTrait.name} · {selected.profile.apexTrait.title}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {selected.profile.apexTrait.description}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>Versleuteld — decodeer ≥ 2 Krijgs-codons (C3)</span>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                Chassis: {c1Decoded >= 1 ? CHASSIS_NL[selected.profile.morphology.chassis] : '???'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setModalAge(displayAge);
                  setFullModalOpen(true);
                }}
                className="inline-flex items-center gap-0.5 text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                Volledige stats <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Full-View Modal Reusing Full DnaInspector */}
      {fullModalOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#06090F]/85 p-4 backdrop-blur-sm"
          onClick={() => setFullModalOpen(false)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-lg border border-slate-700 bg-[#090C12] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 mb-4 flex items-center justify-between border-b border-slate-800 bg-[#090C12]/95 pb-3 backdrop-blur">
              <div className="flex items-center gap-2">
                <Dna className="h-4 w-4 text-cyan-400" />
                <span className="font-display text-base font-bold text-slate-100">
                  DNA Dossier — {selected.label} ({decodedCount}/16 gedecodeerd)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setFullModalOpen(false)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#111622] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1B2335] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Sluiten
              </button>
            </div>
            <DnaInspector
              profile={selected.profile}
              teamColor={selected.teamColor}
              roleLabel={selected.label}
              selectedAge={modalAge}
              onAgeChange={setModalAge}
              decryptedCodons={mask}
            />
          </div>
        </div>
      )}
    </>
  );
}
