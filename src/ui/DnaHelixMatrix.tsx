import { useMemo } from 'react';
import {
  AGE_LABELS,
  AGE_ROMAN,
  AgeTier,
  FactionProfile,
  GeneSymbol,
  ParsedCodon,
  ResonanceTrait,
} from '../dna/genomeTypes';

export interface DnaHelixMatrixProps {
  profile: FactionProfile;
  selectedAge: AgeTier;
  selectedCodonIndex: number | null;
  onSelectCodon: (idx: number) => void;
  decryptedCodons?: boolean[];
  compact?: boolean;
}

/* ============================================================================
   1. CHROMOSOME LANES, 16 DUTCH LOCI & BASE DEFINITIONS (100% CIV-48)
   ============================================================================ */

interface ChromosomeLaneTheme {
  id: 1 | 2 | 3 | 4;
  shortTitle: string;
  subtitle: string;
  accent: string;
  accentBright: string;
  accentMuted: string;
  laneBg: string;
  laneBorder: string;
  capsuleBg: string;
  capsuleBorder: string;
  decodeHint: string;
}

const CHROMOSOME_LANES: readonly ChromosomeLaneTheme[] = [
  {
    id: 1,
    shortTitle: 'C1 Morf.',
    subtitle: 'Morfologie & Textuur',
    accent: '#14B8A6',
    accentBright: '#2DD4BF',
    accentMuted: 'rgba(20, 184, 166, 0.24)',
    laneBg:
      'linear-gradient(90deg, rgba(20, 184, 166, 0.16) 0%, rgba(16, 48, 52, 0.28) 28%, rgba(10, 16, 26, 0.82) 100%)',
    laneBorder: 'rgba(20, 184, 166, 0.42)',
    capsuleBg: 'linear-gradient(180deg, rgba(13, 30, 36, 0.94) 0%, rgba(8, 16, 24, 0.96) 100%)',
    capsuleBorder: 'rgba(45, 212, 191, 0.36)',
    decodeHint: 'Visueel contact met eenheden',
  },
  {
    id: 2,
    shortTitle: 'C2 Econ.',
    subtitle: 'Economie & Ketens',
    accent: '#D99B26',
    accentBright: '#F5B942',
    accentMuted: 'rgba(217, 155, 38, 0.24)',
    laneBg:
      'linear-gradient(90deg, rgba(217, 155, 38, 0.16) 0%, rgba(56, 40, 16, 0.28) 28%, rgba(12, 15, 24, 0.82) 100%)',
    laneBorder: 'rgba(217, 155, 38, 0.44)',
    capsuleBg: 'linear-gradient(180deg, rgba(34, 26, 15, 0.94) 0%, rgba(15, 14, 18, 0.96) 100%)',
    capsuleBorder: 'rgba(245, 185, 66, 0.36)',
    decodeHint: 'Verken gebouwen & grondstofketens',
  },
  {
    id: 3,
    shortTitle: 'C3 Krijg.',
    subtitle: 'Krijgsleer & Defensie',
    accent: '#E11D48',
    accentBright: '#FB7185',
    accentMuted: 'rgba(225, 29, 72, 0.24)',
    laneBg:
      'linear-gradient(90deg, rgba(225, 29, 72, 0.16) 0%, rgba(58, 18, 30, 0.28) 28%, rgba(12, 14, 24, 0.82) 100%)',
    laneBorder: 'rgba(225, 29, 72, 0.44)',
    capsuleBg: 'linear-gradient(180deg, rgba(36, 15, 24, 0.94) 0%, rgba(15, 12, 20, 0.96) 100%)',
    capsuleBorder: 'rgba(251, 113, 133, 0.36)',
    decodeHint: 'Gevechtscontact & uitschakelingen',
  },
  {
    id: 4,
    shortTitle: 'C4 Doctr.',
    subtitle: 'Doctrine & Cultuur',
    accent: '#8B5CF6',
    accentBright: '#A78BFA',
    accentMuted: 'rgba(139, 92, 246, 0.24)',
    laneBg:
      'linear-gradient(90deg, rgba(139, 92, 246, 0.16) 0%, rgba(36, 22, 64, 0.28) 28%, rgba(11, 14, 24, 0.82) 100%)',
    laneBorder: 'rgba(139, 92, 246, 0.44)',
    capsuleBg: 'linear-gradient(180deg, rgba(24, 18, 42, 0.94) 0%, rgba(12, 12, 22, 0.96) 100%)',
    capsuleBorder: 'rgba(167, 139, 250, 0.36)',
    decodeHint: 'Tijdperk-overgang & Fort-scan',
  },
] as const;

const LOCUS_META: readonly { name: string; domainEffect: string }[] = [
  // C1: Morfologie & Textuur (0..3)
  { name: 'Exoskelet & Huid', domainEffect: 'pantsertextuur & huidstructuur' },
  { name: 'Chitine-Matrix', domainEffect: 'chassis-symmetrie & draagframe' },
  { name: 'Spier-Metabolisme', domainEffect: 'biologische herstel- & massa-dichtheid' },
  { name: 'Optische Kern', domainEffect: 'sensoriek, aura & lichtspectrum' },
  // C2: Economie & Ketens (4..7)
  { name: 'Grondstof-Extractie', domainEffect: 'oogstsnelheid & mijn-opbrengst' },
  { name: 'Handels-Logistiek', domainEffect: 'draagcapaciteit & aanvoerketens' },
  { name: 'Verwerkings-Gilde', domainEffect: 'bouwtempo & werkplaats-efficiëntie' },
  { name: 'Productie-Aura', domainEffect: 'bevolkingsgroei & kostenbalans' },
  // C3: Krijgsleer & Defensie (8..11)
  { name: 'Frontlinie-Pantser', domainEffect: 'melee-weerstand & levenspunten' },
  { name: 'Tactische Slagkracht', domainEffect: 'vuursnelheid, bereik & trefferkans' },
  { name: 'Vesting-Weerstand', domainEffect: 'toren-, muur- & garnizoenskracht' },
  { name: 'Apex-Mutatie', domainEffect: 'elite-evolutie & kritieke piekkracht' },
  // C4: Doctrine & Cultuur (12..15)
  { name: 'Sociale Orde', domainEffect: 'beschavingsentropie & stabiliteit' },
  { name: 'Stads-Cyclus', domainEffect: 'stadhuis-uitbouw & tijdperkkosten' },
  { name: 'Expansie-Drang', domainEffect: 'AI-strategie & terreincontrole' },
  { name: 'Evolutie-Doctrine', domainEffect: 'late-game ontwaking & top-vectorbonus' },
];

interface SymbolVisualMeta {
  label: string;
  statShort: string;
  color: string;
  bg: string;
  border: string;
  cluster: 'armor' | 'bio' | 'tech' | 'aggro' | 'catalyst';
}

const SYMBOL_META: Record<GeneSymbol, SymbolVisualMeta> = {
  F: {
    label: 'Ferro',
    statShort: 'Pantser & Melee',
    color: '#CBD5E1',
    bg: 'rgba(148, 163, 184, 0.16)',
    border: 'rgba(203, 213, 225, 0.45)',
    cluster: 'armor',
  },
  V: {
    label: 'Vita',
    statShort: 'Regen & Biomassa',
    color: '#4ADE80',
    bg: 'rgba(34, 197, 94, 0.17)',
    border: 'rgba(74, 222, 128, 0.48)',
    cluster: 'bio',
  },
  A: {
    label: 'Aether',
    statShort: 'Bereik & Tech',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.18)',
    border: 'rgba(56, 189, 248, 0.50)',
    cluster: 'tech',
  },
  K: {
    label: 'Kinetis',
    statShort: 'Snelheid & Aanval',
    color: '#FBBF24',
    bg: 'rgba(245, 158, 11, 0.18)',
    border: 'rgba(251, 191, 36, 0.50)',
    cluster: 'aggro',
  },
  S: {
    label: 'Structura',
    statShort: 'Bouw & Defensie',
    color: '#E5B869',
    bg: 'rgba(229, 184, 105, 0.18)',
    border: 'rgba(229, 184, 105, 0.50)',
    cluster: 'armor',
  },
  X: {
    label: 'Chaos',
    statShort: 'Crit & Agressie',
    color: '#FB7185',
    bg: 'rgba(244, 63, 94, 0.18)',
    border: 'rgba(251, 113, 133, 0.50)',
    cluster: 'aggro',
  },
  O: {
    label: 'Oikos',
    statShort: 'Oogst & Handel',
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.17)',
    border: 'rgba(45, 212, 191, 0.48)',
    cluster: 'bio',
  },
  N: {
    label: 'Nox',
    statShort: 'Zicht & Stealth',
    color: '#A78BFA',
    bg: 'rgba(139, 92, 246, 0.19)',
    border: 'rgba(167, 139, 250, 0.50)',
    cluster: 'tech',
  },
  '!': {
    label: 'Overdrive',
    statShort: '+40% Impuls',
    color: '#FB923C',
    bg: 'rgba(251, 146, 60, 0.22)',
    border: 'rgba(251, 146, 60, 0.62)',
    cluster: 'catalyst',
  },
  '?': {
    label: 'Anomalie',
    statShort: 'Mutatie & Crit',
    color: '#E879F9',
    bg: 'rgba(217, 70, 239, 0.20)',
    border: 'rgba(232, 121, 249, 0.58)',
    cluster: 'catalyst',
  },
};

function getPosActivationPct(pos: 0 | 1 | 2, age: AgeTier): number {
  if (pos === 0) return 100;
  if (pos === 1) return age === 1 ? 0 : age === 2 ? 50 : 100;
  return age <= 3 ? 0 : age === 4 ? 50 : 100;
}

function computeHarmonicSync(
  profile: FactionProfile,
  decryptedCodons?: boolean[]
): { pct: number; knownPairs: number } {
  const c2 = profile.chromosomes[1];
  const c3 = profile.chromosomes[2];
  let score = 0;
  let knownPairs = 0;

  for (let col = 0; col < 4; col++) {
    const c2Known = !decryptedCodons || Boolean(decryptedCodons[4 + col]);
    const c3Known = !decryptedCodons || Boolean(decryptedCodons[8 + col]);
    if (!c2Known || !c3Known) continue;
    knownPairs += 1;

    const r2 = c2[col].resolved;
    const r3 = c3[col].resolved;
    for (let pos = 0; pos < 3; pos++) {
      const b2 = r2[pos];
      const b3 = r3[pos];
      if (b2 === b3) {
        score += 1;
      } else if (SYMBOL_META[b2].cluster === SYMBOL_META[b3].cluster) {
        score += 0.55;
      }
    }
  }

  if (knownPairs === 0) return { pct: 0, knownPairs: 0 };
  const pct = Math.min(100, Math.round((score / (knownPairs * 3)) * 100));
  return { pct, knownPairs };
}

/* ============================================================================
   2. VECTOR SVG SYMBOLS: 10 GENE GLYPHS + 16 LOCUS EMBLEMS + HELIX STRANDS
   ============================================================================ */

function KeycapGeneIcon({
  symbol,
  size = 12,
  dimmed = false,
}: {
  symbol: GeneSymbol;
  size?: number;
  dimmed?: boolean;
}) {
  const color = dimmed ? '#64748B' : SYMBOL_META[symbol].color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      {symbol === 'F' && (
        <>
          <rect
            x="2.4"
            y="2.4"
            width="11.2"
            height="11.2"
            rx="1.6"
            stroke={color}
            strokeWidth="1.5"
            fill={color}
            fillOpacity="0.18"
          />
          <circle cx="5.2" cy="5.2" r="1.05" fill={color} />
          <circle cx="10.8" cy="5.2" r="1.05" fill={color} />
          <circle cx="5.2" cy="10.8" r="1.05" fill={color} />
          <circle cx="10.8" cy="10.8" r="1.05" fill={color} />
        </>
      )}
      {symbol === 'V' && (
        <>
          <path
            d="M8 1.8C11.4 4.1 13 7.5 11.7 11.3C10.5 13.1 8.8 13.9 8 14.1C7.2 13.9 5.5 13.1 4.3 11.3C3 7.5 4.6 4.1 8 1.8Z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.45"
          />
          <path d="M8 4.4V12.2M8 7.5L10.2 6.1M8 9.6L5.8 8.2" stroke={color} strokeWidth="1.1" strokeLinecap="round" />
        </>
      )}
      {symbol === 'A' && (
        <>
          <path
            d="M8 1.5L13.5 8L8 14.5L2.5 8L8 1.5Z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.45"
          />
          <path d="M8 4.6L10.7 8L8 11.4L5.3 8L8 4.6Z" fill={color} fillOpacity="0.55" />
        </>
      )}
      {symbol === 'K' && (
        <path
          d="M2.6 10.6L8 4L13.4 10.6M4.4 13L8 8.4L11.6 13"
          stroke={color}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {symbol === 'S' && (
        <>
          <rect
            x="2.4"
            y="2.4"
            width="11.2"
            height="11.2"
            rx="1.2"
            stroke={color}
            strokeWidth="1.45"
            fill={color}
            fillOpacity="0.16"
          />
          <path d="M2.4 8H13.6M8 2.4V13.6" stroke={color} strokeWidth="1.25" />
        </>
      )}
      {symbol === 'X' && (
        <path
          d="M3 3L13 13M13 3L3 13"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
      {symbol === 'O' && (
        <>
          <circle
            cx="8"
            cy="8"
            r="5.4"
            stroke={color}
            strokeWidth="1.5"
            fill={color}
            fillOpacity="0.16"
          />
          <circle cx="8" cy="8" r="2.2" fill={color} />
        </>
      )}
      {symbol === 'N' && (
        <>
          <path
            d="M8 2.2L13.6 13H2.4L8 2.2Z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.45"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="9.6" r="1.4" fill={color} />
        </>
      )}
      {symbol === '!' && (
        <path
          d="M9.6 1.5L4.1 8.8H8.1L6.4 14.5L11.9 7.2H7.9L9.6 1.5Z"
          fill={color}
        />
      )}
      {symbol === '?' && (
        <>
          <path
            d="M5.3 5.5C5.5 3.9 6.7 2.9 8.2 2.9C9.8 2.9 10.9 3.9 10.9 5.3C10.9 6.6 9.8 7.3 8.8 7.9C8.2 8.3 8 8.8 8 9.6"
            stroke={color}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="8" cy="12.6" r="1.15" fill={color} />
        </>
      )}
    </svg>
  );
}

/** 16 distinct sharp biogenetic/RTS locus emblems + padlock for encrypted codons */
function LocusEmblemSvg({
  flatIndex,
  color,
  size = 20,
  locked = false,
}: {
  flatIndex: number;
  color: string;
  size?: number;
  locked?: boolean;
}) {
  if (locked) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="5"
          y="10.5"
          width="14"
          height="10"
          rx="2"
          fill="#0F172A"
          stroke="#64748B"
          strokeWidth="1.6"
        />
        <path
          d="M8.5 10.5V7.5C8.5 5.6 10.1 4 12 4C13.9 4 15.5 5.6 15.5 7.5V10.5"
          stroke="#64748B"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="12" cy="15.2" r="1.5" fill="#94A3B8" />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {/* C1-0: Exoskelet & Huid (Organische cel/membraan) */}
      {flatIndex === 0 && (
        <>
          <path
            d="M15.6 4.4C18.8 5.2 20.4 8.5 19.2 12.1C18.1 15.5 14.5 19.6 9.8 19.6C5.6 19.6 3.7 16.4 4.8 12.5C5.9 8.7 11.4 3.4 15.6 4.4Z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.5"
          />
          <circle cx="13.5" cy="9.5" r="2.1" fill={color} fillOpacity="0.55" />
          <circle cx="9.2" cy="14.5" r="1.3" fill={color} />
          <circle cx="15.2" cy="14" r="0.9" fill="#E2E8F0" />
        </>
      )}

      {/* C1-1: Chitine-Matrix (Skelet / pantser-ribstructuur) */}
      {flatIndex === 1 && (
        <>
          <path
            d="M5 18L19 6M8 10L11 13M11.5 7.5L15 11M13 14.5L16.5 11"
            stroke={color}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M4.5 15.5L8.5 19.5M15.5 4.5L19.5 8.5"
            stroke={color}
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="2.2" fill={color} fillOpacity="0.3" stroke={color} strokeWidth="1.2" />
        </>
      )}

      {/* C1-2: Spier-Metabolisme (Honingraat bio-schild) */}
      {flatIndex === 2 && (
        <>
          <path
            d="M12 3L19 6.2V12.5C19 16.8 16 19.8 12 21C8 19.8 5 16.8 5 12.5V6.2L12 3Z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.5"
          />
          <path
            d="M12 7L15 8.8V12.4L12 14.2L9 12.4V8.8L12 7Z"
            fill={color}
            fillOpacity="0.45"
            stroke={color}
            strokeWidth="1.1"
          />
          <path d="M12 14.2V18" stroke={color} strokeWidth="1.2" />
        </>
      )}

      {/* C1-3: Optische Kern (Sensor-antenne & golven) */}
      {flatIndex === 3 && (
        <>
          <circle cx="12" cy="10.5" r="2.2" fill={color} />
          <path d="M12 12.7L8.5 20M12 12.7L15.5 20M9.8 17H14.2" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M7.5 6.8C5.8 8.8 5.8 12.2 7.5 14.2M16.5 6.8C18.2 8.8 18.2 12.2 16.5 14.2" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M4.8 4.8C2.4 8 2.4 13 4.8 16.2M19.2 4.8C21.6 8 21.6 13 19.2 16.2" stroke={color} strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}

      {/* C2-0: Grondstof-Extractie (Aambeeld & smeedhamer) */}
      {flatIndex === 4 && (
        <>
          <path
            d="M4 11.5H19.5C19.5 14 17.5 15.5 15.2 15.5H14.2L15.5 19H7.5L8.8 15.5H6.5C5 15.5 4 13.8 4 11.5Z"
            fill={color}
            fillOpacity="0.28"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M9 5.5L15 8.5M12.5 4.2L15.8 5.9L14.3 8.8L11 7.1L12.5 4.2Z" fill={color} stroke={color} strokeWidth="1.1" />
        </>
      )}

      {/* C2-1: Handels-Logistiek (Gilde-weegschaal) */}
      {flatIndex === 5 && (
        <>
          <path d="M12 4V19M8 19H16M5.5 7.5H18.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M5.5 7.5L3.5 13H7.5L5.5 7.5Z" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M18.5 7.5L16.5 13H20.5L18.5 7.5Z" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="12" cy="4.5" r="1.3" fill={color} />
        </>
      )}

      {/* C2-2: Verwerkings-Gilde (Werkplaats & tandwiel) */}
      {flatIndex === 6 && (
        <>
          <path
            d="M4 19V9.5L8 12V9.5L12 12V6H14.5V19H4Z"
            fill={color}
            fillOpacity="0.24"
            stroke={color}
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <circle cx="17.2" cy="15.2" r="3.1" fill="#0B0F1A" stroke={color} strokeWidth="1.5" />
          <circle cx="17.2" cy="15.2" r="1.1" fill={color} />
          <path d="M17.2 10.8V12M17.2 18.4V19.6M12.8 15.2H14M20.4 15.2H21.6" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}

      {/* C2-3: Productie-Aura (Kristal-cluster) */}
      {flatIndex === 7 && (
        <>
          <path
            d="M12 3.2L15.6 9.5L14.2 19.5H9.8L8.4 9.5L12 3.2Z"
            fill={color}
            fillOpacity="0.32"
            stroke={color}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M6.4 8.2L9 12.2L8.2 19.5H5L4.4 13.5L6.4 8.2Z"
            fill={color}
            fillOpacity="0.18"
            stroke={color}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M17.6 8.2L19.6 13.5L19 19.5H15.8L15 12.2L17.6 8.2Z"
            fill={color}
            fillOpacity="0.18"
            stroke={color}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </>
      )}

      {/* C3-0: Frontlinie-Pantser (Krijgsschild + kling) */}
      {flatIndex === 8 && (
        <>
          <path
            d="M12 3L19 5.8V11.8C19 16.4 15.9 19.6 12 21C8.1 19.6 5 16.4 5 11.8V5.8L12 3Z"
            fill={color}
            fillOpacity="0.22"
            stroke={color}
            strokeWidth="1.5"
          />
          <path d="M7.5 16.5L16.5 7.5" stroke="#F8FAFC" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M13.5 7.5H16.5V10.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}

      {/* C3-1: Tactische Slagkracht (Precisie-vizier) */}
      {flatIndex === 9 && (
        <>
          <circle cx="12" cy="12" r="7" stroke={color} strokeWidth="1.5" fill={color} fillOpacity="0.14" />
          <circle cx="12" cy="12" r="3" stroke={color} strokeWidth="1.3" />
          <circle cx="12" cy="12" r="1" fill="#F8FAFC" />
          <path d="M12 2.5V6.5M12 17.5V21.5M2.5 12H6.5M17.5 12H21.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}

      {/* C3-2: Vesting-Weerstand (Kasteeltoren / bastion) */}
      {flatIndex === 10 && (
        <>
          <path
            d="M5 19.5V8.5H7.5V5H10V7.5H14V5H16.5V8.5H19V19.5H5Z"
            fill={color}
            fillOpacity="0.25"
            stroke={color}
            strokeWidth="1.45"
            strokeLinejoin="round"
          />
          <path d="M10.2 19.5V14.5C10.2 13.5 11 12.8 12 12.8C13 12.8 13.8 13.5 13.8 14.5V19.5" fill="#0B0F1A" stroke={color} strokeWidth="1.2" />
        </>
      )}

      {/* C3-3: Apex-Mutatie (Kinetische explosie / apex-ster) */}
      {flatIndex === 11 && (
        <>
          <path
            d="M12 2.8L14.2 8.4L20 6.5L16.2 11.4L21 15.2L14.8 14.8L14 20.6L10.8 15.5L5.2 17.8L8.4 12.6L3.6 8.6L9.6 8.8L12 2.8Z"
            fill={color}
            fillOpacity="0.28"
            stroke={color}
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2" fill="#F8FAFC" />
        </>
      )}

      {/* C4-0: Sociale Orde (Waakzaam oog van orde) */}
      {flatIndex === 12 && (
        <>
          <path
            d="M2.8 12C5.2 7.8 8.3 6 12 6C15.7 6 18.8 7.8 21.2 12C18.8 16.2 15.7 18 12 18C8.3 18 5.2 16.2 2.8 12Z"
            fill={color}
            fillOpacity="0.2"
            stroke={color}
            strokeWidth="1.5"
          />
          <circle cx="12" cy="12" r="3.2" stroke={color} strokeWidth="1.5" fill={color} fillOpacity="0.32" />
          <circle cx="12" cy="12" r="1.2" fill="#F8FAFC" />
        </>
      )}

      {/* C4-1: Stads-Cyclus (Klassieke citadel / raadhuis) */}
      {flatIndex === 13 && (
        <>
          <path d="M4 9L12 4L20 9H4Z" fill={color} fillOpacity="0.28" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M6.5 9V17.5M10.2 9V17.5M13.8 9V17.5M17.5 9V17.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M3.5 19H20.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}

      {/* C4-2: Expansie-Drang (Gekruiste DNA-expansievector) */}
      {flatIndex === 14 && (
        <>
          <path d="M5 19L19 5M5 5L19 19" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M15 5H19V9M5 9V5H9M19 15V19H15M9 19H5V15" stroke={color} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="2.4" fill="#0B0F1A" stroke={color} strokeWidth="1.5" />
        </>
      )}

      {/* C4-3: Evolutie-Doctrine (Stijgende evolutiekroon) */}
      {flatIndex === 15 && (
        <>
          <path d="M4.5 18.5H19.5" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
          <rect x="5.5" y="14" width="2.8" height="4.5" fill={color} fillOpacity="0.35" stroke={color} strokeWidth="1.1" />
          <rect x="10.4" y="11" width="2.8" height="7.5" fill={color} fillOpacity="0.48" stroke={color} strokeWidth="1.1" />
          <rect x="15.3" y="7.5" width="2.8" height="11" fill={color} fillOpacity="0.65" stroke={color} strokeWidth="1.1" />
          <path d="M5.5 11.5L11 7.8L17.8 4.2M14.8 4L18.1 4.1L17.3 7.2" stroke="#F8FAFC" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

/** Tiny decorative DNA mini-helix glyph beneath each locus emblem */
function MiniHelixIndicator({ color }: { color: string }) {
  return (
    <svg width="26" height="8" viewBox="0 0 26 8" fill="none" aria-hidden="true">
      <path
        d="M1 2C4 2 5 6 8 6C11 6 12 2 15 2C18 2 19 6 22 6C24 6 25 4.2 25.5 3.5"
        stroke={color}
        strokeWidth="1.1"
        strokeOpacity="0.85"
      />
      <path
        d="M1 6C4 6 5 2 8 2C11 2 12 6 15 6C18 6 19 2 22 2C24 2 25 3.8 25.5 4.5"
        stroke={color}
        strokeWidth="1.1"
        strokeOpacity="0.45"
      />
      <path
        d="M4.5 2.5V5.5M11.5 2.5V5.5M18.5 2.5V5.5"
        stroke={color}
        strokeWidth="0.9"
        strokeOpacity="0.55"
      />
    </svg>
  );
}

/** Continuous full-width vector double-helix strand bridging all 4 codon capsules */
function LaneDoubleHelixSvg({
  accent,
  accentBright,
  laneIndex,
}: {
  accent: string;
  accentBright: string;
  laneIndex: number;
}) {
  const { pathA, pathB, rungs } = useMemo(() => {
    const width = 800;
    const midY = 24;
    const amp = 13.5;
    const cycles = 11.5;
    const phase = laneIndex * 0.65;
    const step = 8;

    const ptsA: string[] = [];
    const ptsB: string[] = [];
    const rungList: Array<{ x: number; y1: number; y2: number; opacity: number }> = [];

    for (let x = 0; x <= width; x += step) {
      const t = (x / width) * Math.PI * 2 * cycles + phase;
      const s = Math.sin(t);
      const yA = midY + amp * s;
      const yB = midY - amp * s;
      ptsA.push(`${x === 0 ? 'M' : 'L'}${x} ${yA.toFixed(1)}`);
      ptsB.push(`${x === 0 ? 'M' : 'L'}${x} ${yB.toFixed(1)}`);

      if (x % 16 === 0 && Math.abs(s) > 0.28) {
        rungList.push({
          x,
          y1: yA,
          y2: yB,
          opacity: 0.22 + Math.abs(s) * 0.42,
        });
      }
    }

    return {
      pathA: ptsA.join(' '),
      pathB: ptsB.join(' '),
      rungs: rungList,
    };
  }, [laneIndex]);

  return (
    <svg
      viewBox="0 0 800 48"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {/* Vertical base-pair rungs */}
      {rungs.map((r, i) => (
        <line
          key={i}
          x1={r.x}
          y1={r.y1}
          x2={r.x}
          y2={r.y2}
          stroke={accentBright}
          strokeWidth="1.25"
          strokeOpacity={r.opacity}
        />
      ))}
      {/* Soft ambient glow strands */}
      <path d={pathA} fill="none" stroke={accent} strokeWidth="4.5" strokeOpacity="0.16" />
      <path d={pathB} fill="none" stroke={accentBright} strokeWidth="4.5" strokeOpacity="0.12" />
      {/* Primary intertwined sine backbones */}
      <path d={pathA} fill="none" stroke={accentBright} strokeWidth="1.8" strokeOpacity="0.72" />
      <path d={pathB} fill="none" stroke={accent} strokeWidth="1.5" strokeOpacity="0.54" />
    </svg>
  );
}

/** Circular SVG ring progress meter for Pos0 / Pos1 / Pos2 base activation */
function ActivationRingMeter({
  label,
  symbol,
  pct,
  color,
  locked = false,
}: {
  label: string;
  symbol: string;
  pct: number;
  color: string;
  locked?: boolean;
}) {
  const r = 8.5;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - pct / 100);
  const strokeColor = locked || pct === 0 ? '#475569' : color;

  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <svg width="21" height="21" viewBox="0 0 22 22" className="shrink-0 -rotate-90" aria-hidden="true">
        <circle
          cx="11"
          cy="11"
          r={r}
          fill="none"
          stroke="rgba(148, 163, 184, 0.2)"
          strokeWidth="2.4"
        />
        <circle
          cx="11"
          cy="11"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray={circ.toFixed(2)}
          strokeDashoffset={dashOffset.toFixed(2)}
        />
      </svg>
      <span className="font-mono text-[10.5px] tabular-nums text-[#B8C0CC]">
        {label}:{' '}
        <strong style={{ color: locked || pct === 0 ? '#64748B' : color }}>
          {locked ? '?' : symbol}
        </strong>{' '}
        <span className="text-[#94A3B8]">({locked ? '—' : `${pct}%`})</span>
      </span>
    </div>
  );
}

/** Compact vector spectrum bars driven by the codon's real age multipliers */
function MiniFrequencyWave({
  profile,
  selectedAge,
  codon,
  accent,
}: {
  profile: FactionProfile;
  selectedAge: AgeTier;
  codon: ParsedCodon;
  accent: string;
}) {
  const mults = profile.ages[selectedAge].multipliers;
  const bars = [
    mults[codon.resolved[0]],
    (mults[codon.resolved[0]] + mults[codon.resolved[1]]) * 0.5,
    mults[codon.resolved[1]],
    (mults[codon.resolved[1]] + mults[codon.resolved[2]]) * 0.5,
    mults[codon.resolved[2]],
    mults[codon.dominantBase],
    (mults[codon.resolved[0]] + mults[codon.dominantBase]) * 0.5,
    mults[codon.resolved[1]],
    mults[codon.resolved[2]],
  ];

  return (
    <svg
      width="44"
      height="18"
      viewBox="0 0 44 18"
      className="shrink-0 hidden sm:block"
      aria-hidden="true"
    >
      <rect x="0.5" y="0.5" width="43" height="17" rx="2" fill="#090D16" stroke="rgba(148,163,184,0.22)" />
      {bars.map((val, i) => {
        const norm = Math.max(0.18, Math.min(1, (val - 0.65) / 0.78));
        const h = Math.round(norm * 12);
        return (
          <rect
            key={i}
            x={4 + i * 4.2}
            y={15.5 - h}
            width="2.4"
            height={h}
            rx="0.6"
            fill={i % 2 === 0 ? accent : '#38BDF8'}
            fillOpacity={0.65 + norm * 0.35}
          />
        );
      })}
    </svg>
  );
}

/* ============================================================================
   3. RESONANCE HARMONICS WAVE CHANNEL (BETWEEN C2 & C3)
   ============================================================================ */

function ResonanceHarmonicChannel({
  syncPct,
  knownPairs,
  resonances,
  resonantByCol,
  compact,
}: {
  syncPct: number;
  knownPairs: number;
  resonances: ResonanceTrait[];
  resonantByCol: Map<number, ResonanceTrait>;
  compact: boolean;
}) {
  const { cyanPath, goldPath } = useMemo(() => {
    const w = 800;
    const mid = 14;
    const pCyan: string[] = [];
    const pGold: string[] = [];

    for (let x = 0; x <= w; x += 6) {
      const n = x / w;
      // Smooth standing-wave envelope pinched subtly in the center for the label
      const centerDip = 0.35 + 0.65 * Math.min(1, Math.abs(n - 0.5) * 4.2);
      const env = Math.sin(n * Math.PI) * centerDip;
      const yC = mid + Math.sin(n * Math.PI * 12) * 8.5 * env;
      const yG = mid + Math.cos(n * Math.PI * 10 + 0.6) * 7.8 * env;
      pCyan.push(`${x === 0 ? 'M' : 'L'}${x} ${yC.toFixed(1)}`);
      pGold.push(`${x === 0 ? 'M' : 'L'}${x} ${yG.toFixed(1)}`);
    }
    return { cyanPath: pCyan.join(' '), goldPath: pGold.join(' ') };
  }, []);

  const primaryRes = resonances[0];
  const centerSubtext =
    knownPairs === 0
      ? '[VERSLEUTELD]'
      : primaryRes
      ? `[${syncPct}% SYNCHRONISATIE · ${primaryRes.name.toUpperCase()}]`
      : `[${syncPct}% SYNCHRONISATIE]`;

  if (compact) {
    return (
      <div className="relative h-8 w-full overflow-hidden rounded-[4px] border border-sky-400/25 bg-[#080E1A]/90 flex items-center justify-center px-2">
        <svg
          viewBox="0 0 800 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <path d={cyanPath} fill="none" stroke="#22D3EE" strokeWidth="1.6" strokeOpacity="0.65" />
          <path d={goldPath} fill="none" stroke="#F5B942" strokeWidth="1.5" strokeOpacity="0.6" />
        </svg>
        <div className="relative z-10 bg-[#080E1A]/90 px-2 py-0.5 text-center leading-tight">
          <div className="font-display text-[9px] font-bold tracking-[0.12em] text-[#F2CF8A]">
            RESONANTIE HARMONIEK
          </div>
          <div className="font-mono text-[8.5px] tabular-nums text-sky-300 truncate max-w-[300px]">
            {centerSubtext}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex items-center h-[26px] select-none">
      {/* Left rail spacer aligned with chromosome title column */}
      <div className="w-[104px] xl:w-[116px] shrink-0 flex items-center pr-2">
        <div className="h-px w-full bg-gradient-to-r from-transparent via-sky-400/30 to-sky-400/50" />
      </div>

      {/* Interference wave + resonant column beacons aligned over the 4 codon columns */}
      <div className="relative flex-1 h-full flex items-center justify-center">
        <svg
          viewBox="0 0 800 28"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          aria-hidden="true"
        >
          <line x1="8" y1="14" x2="792" y2="14" stroke="rgba(148,163,184,0.16)" strokeWidth="1" />
          <path d={cyanPath} fill="none" stroke="#22D3EE" strokeWidth="3.8" strokeOpacity="0.16" />
          <path d={goldPath} fill="none" stroke="#F5B942" strokeWidth="3.8" strokeOpacity="0.14" />
          <path d={cyanPath} fill="none" stroke="#38BDF8" strokeWidth="1.55" strokeOpacity="0.88" />
          <path d={goldPath} fill="none" stroke="#F2CF8A" strokeWidth="1.4" strokeOpacity="0.85" />
        </svg>

        {/* Vertical energy beacons on columns with active C2 <-> C3 resonance */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-4 gap-2.5 xl:gap-4 px-2">
          {[0, 1, 2, 3].map((col) => {
            const res = resonantByCol.get(col);
            return (
              <div key={col} className="relative flex items-center justify-center">
                {res && (
                  <div
                    className="pointer-events-auto relative h-[38px] w-7 flex items-center justify-center"
                    title={`Resonantie ${res.base}+${res.base} · ${res.name}: ${res.description}`}
                  >
                    <svg
                      viewBox="0 0 28 38"
                      className="h-full w-full overflow-visible"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id={`res-beam-${col}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#F5B942" />
                          <stop offset="50%" stopColor="#38BDF8" />
                          <stop offset="100%" stopColor="#FB7185" />
                        </linearGradient>
                      </defs>
                      {/* Soft outer glow */}
                      <line
                        x1="14"
                        y1="2"
                        x2="14"
                        y2="36"
                        stroke="#38BDF8"
                        strokeWidth="6"
                        strokeOpacity="0.22"
                      />
                      {/* Vertical beam */}
                      <line
                        x1="14"
                        y1="3"
                        x2="14"
                        y2="35"
                        stroke={`url(#res-beam-${col})`}
                        strokeWidth="1.8"
                      />
                      {/* Up & down energy arrowheads */}
                      <path d="M10.5 6.5L14 2L17.5 6.5" fill="none" stroke="#F5B942" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M10.5 31.5L14 36L17.5 31.5" fill="none" stroke="#FB7185" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      {/* Center harmonic node */}
                      <path d="M14 14.5L18 19L14 23.5L10 19L14 14.5Z" fill="#09111E" stroke="#7DD3FC" strokeWidth="1.3" />
                      <circle cx="14" cy="19" r="1.6" fill="#F2CF8A" />
                    </svg>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Center Harmonic Title Overlay */}
        <div className="relative z-10 px-2.5 py-0.5 rounded-[3px] bg-[#0B0F1A]/92 border border-[#E5B869]/22 text-center leading-none">
          <div className="font-display text-[9px] font-bold tracking-[0.14em] text-[#F2CF8A] whitespace-nowrap">
            RESONANTIE HARMONIEK
          </div>
          <div className="font-mono text-[8.5px] tabular-nums text-sky-300/95 mt-0.5 whitespace-nowrap">
            {centerSubtext}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   4. CODON CAPSULE (3 GENE KEYCAPS + LOCUS EMBLEM + SELECTION RETICLE)
   ============================================================================ */

function CodonCapsule({
  codon,
  flatIdx,
  lane,
  selectedAge,
  isSelected,
  isKnown,
  isResonant,
  compact,
  onSelect,
}: {
  codon: ParsedCodon;
  flatIdx: number;
  lane: ChromosomeLaneTheme;
  selectedAge: AgeTier;
  isSelected: boolean;
  isKnown: boolean;
  isResonant: boolean;
  compact: boolean;
  onSelect: () => void;
}) {
  const locus = LOCUS_META[flatIdx];
  const p0 = getPosActivationPct(0, selectedAge);
  const p1 = getPosActivationPct(1, selectedAge);
  const p2 = getPosActivationPct(2, selectedAge);
  const expressionRatio = (p0 + p1 + p2) / 300;
  const barColor = codon.isTriplet || codon.hasOverdrive ? '#F2CF8A' : lane.accentBright;

  return (
    <button
      type="button"
      onClick={onSelect}
      title={
        isKnown
          ? `C${lane.id} · ${locus.name} (${codon.raw}) — ${locus.domainEffect}`
          : `Versleuteld codon · ${lane.decodeHint}`
      }
      style={{
        background: isKnown
          ? lane.capsuleBg
          : 'linear-gradient(180deg, rgba(11, 15, 24, 0.96) 0%, rgba(7, 10, 16, 0.98) 100%)',
        borderColor: isSelected
          ? '#F2CF8A'
          : isResonant && isKnown
          ? 'rgba(56, 189, 248, 0.65)'
          : isKnown
          ? lane.capsuleBorder
          : 'rgba(100, 116, 139, 0.35)',
        boxShadow: isSelected
          ? `0 0 12px rgba(242, 207, 138, 0.32), inset 0 0 10px ${lane.accentMuted}`
          : isResonant && isKnown
          ? '0 0 8px rgba(56, 189, 248, 0.2)'
          : 'inset 0 1px 0 rgba(255,255,255,0.04)',
      }}
      className={`group relative z-10 w-full rounded-[5px] border text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F2CF8A] ${
        compact ? 'px-1.5 py-1.5' : 'px-1.5 pt-1 pb-1'
      }`}
    >
      {/* Active Selection Targeting Corner Brackets [ ] */}
      {isSelected && (
        <span className="pointer-events-none absolute -inset-[3px] z-20" aria-hidden="true">
          <span className="absolute top-0 left-0 h-2 w-2 border-t-[1.75px] border-l-[1.75px] border-[#F2CF8A]" />
          <span className="absolute top-0 right-0 h-2 w-2 border-t-[1.75px] border-r-[1.75px] border-[#F2CF8A]" />
          <span className="absolute bottom-0 left-0 h-2 w-2 border-b-[1.75px] border-l-[1.75px] border-[#F2CF8A]" />
          <span className="absolute bottom-0 right-0 h-2 w-2 border-b-[1.75px] border-r-[1.75px] border-[#F2CF8A]" />
        </span>
      )}

      {/* Top Row: Left 3 Keycaps + Right Locus Emblem */}
      <div className="flex items-center justify-between gap-1.5">
        {/* 3 Square Gene Keycap Tiles */}
        <div className="flex items-start gap-[3px] min-w-0">
          {([0, 1, 2] as const).map((pos) => {
            if (!isKnown) {
              return (
                <div key={pos} className="flex flex-col items-center">
                  <div
                    className={`flex items-center justify-center rounded-[3px] border border-slate-700/60 bg-[#0D1320] ${
                      compact ? 'w-[19px] h-[19px]' : 'w-[18px] h-[18px] xl:w-[20px] xl:h-[20px]'
                    }`}
                  >
                    <span className="font-mono text-[9px] font-bold text-slate-600">?</span>
                  </div>
                  <span className="font-mono text-[8px] font-bold leading-none mt-[2px] text-slate-600">
                    ?
                  </span>
                </div>
              );
            }

            const sym = codon.symbols[pos];
            const meta = SYMBOL_META[sym];
            const pct = getPosActivationPct(pos, selectedAge);
            const isDormant = pct === 0;
            const isHalf = pct === 50;

            return (
              <div
                key={pos}
                className="flex flex-col items-center"
                style={{ opacity: isDormant ? 0.38 : isHalf ? 0.8 : 1 }}
              >
                <div
                  className={`flex items-center justify-center rounded-[3px] border transition-colors ${
                    compact ? 'w-[19px] h-[19px]' : 'w-[18px] h-[18px] xl:w-[20px] xl:h-[20px]'
                  }`}
                  style={{
                    backgroundColor: isDormant ? 'rgba(15, 23, 42, 0.85)' : meta.bg,
                    borderColor: isDormant ? 'rgba(71, 85, 105, 0.5)' : meta.border,
                    borderStyle: isHalf ? 'dashed' : 'solid',
                  }}
                >
                  <KeycapGeneIcon symbol={sym} size={compact ? 11 : 11} dimmed={isDormant} />
                </div>
                <span
                  className="font-mono text-[8px] font-bold leading-none mt-[2px]"
                  style={{ color: isDormant ? '#64748B' : meta.color }}
                >
                  {sym}
                </span>
              </div>
            );
          })}
        </div>

        {/* Right Half: Sharp Vector Locus Emblem + Mini Helix */}
        <div className="flex flex-col items-center justify-center shrink-0">
          <div className="relative flex items-center justify-center">
            <LocusEmblemSvg
              flatIndex={flatIdx}
              color={isSelected ? '#F2CF8A' : lane.accentBright}
              size={compact ? 18 : 19}
              locked={!isKnown}
            />
            {isKnown && (codon.isTriplet || codon.hasOverdrive || codon.hasAnomaly) && (
              <span
                className="absolute -top-0.5 -right-1 font-mono text-[8px] font-bold leading-none"
                style={{
                  color: codon.isTriplet
                    ? '#F2CF8A'
                    : codon.hasOverdrive
                    ? '#FB923C'
                    : '#E879F9',
                }}
                title={
                  codon.isTriplet
                    ? 'Homozygoot Triplet'
                    : codon.hasOverdrive
                    ? 'Overdrive (!)'
                    : 'Anomalie (?)'
                }
              >
                {codon.isTriplet ? '★' : codon.hasOverdrive ? '!' : '?'}
              </span>
            )}
          </div>
          {isKnown && <MiniHelixIndicator color={lane.accentBright} />}
        </div>
      </div>

      {/* Bottom Row: Dutch Locus Name + Subtle Activity Progress Line */}
      <div className="mt-[2px] flex items-center justify-between gap-1.5">
        <span
          className={`truncate font-medium leading-tight ${
            compact ? 'text-[9px]' : 'text-[8.5px] xl:text-[9px]'
          } ${isKnown ? 'text-[#CBD5E1] group-hover:text-[#F8FAFC]' : 'text-slate-500'}`}
        >
          {isKnown ? locus.name : 'Versleuteld'}
        </span>
      </div>
      <div className="mt-[2px] h-[2px] w-full overflow-hidden rounded-full bg-slate-800/90">
        <div
          className="h-full rounded-full transition-all duration-200"
          style={{
            width: isKnown ? `${Math.round(expressionRatio * 100)}%` : '12%',
            backgroundColor: isKnown ? barColor : '#475569',
          }}
        />
      </div>
    </button>
  );
}

/* ============================================================================
   5. GAMEPLAY EFFECT DESCRIPTION HELPER (100% REAL CIV-48 DATA)
   ============================================================================ */

function buildGameplaySummary(
  codon: ParsedCodon,
  profile: FactionProfile,
  selectedAge: AgeTier
): string {
  const mults = profile.ages[selectedAge].multipliers;
  const parts = ([0, 1, 2] as const).map((pos) => {
    const rawSym = codon.symbols[pos];
    const resolvedBase = codon.resolved[pos];
    const pct = getPosActivationPct(pos, selectedAge);
    const mult = mults[resolvedBase];
    const deltaPct = Math.round((mult - 1) * 100);
    const sign = deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`;
    const baseMeta = SYMBOL_META[resolvedBase];

    if (rawSym === '!') {
      return `Pos${pos} Overdrive→${baseMeta.label} (${pct === 0 ? 'slapend' : `${sign}`})`;
    }
    if (rawSym === '?') {
      return `Pos${pos} Anomalie→${baseMeta.label} (${pct === 0 ? 'slapend' : `${sign}`})`;
    }
    if (pct === 0) {
      return `Pos${pos} ${baseMeta.label} (slapend)`;
    }
    if (pct === 50) {
      return `Pos${pos} ${baseMeta.label} 50% (${sign} ${baseMeta.statShort.split(' ')[0]})`;
    }
    return `Pos${pos} ${baseMeta.label} (${sign} ${baseMeta.statShort.split(' ')[0]})`;
  });

  const specials: string[] = [];
  if (codon.isTriplet && codon.tripletBase) {
    specials.push(`Homozygoot Triplet ${codon.tripletBase}×3 (Apex-synergie)`);
  }
  if (codon.hasOverdrive) {
    specials.push('! Overdrive (+40% impuls / -15% tegenpool)');
  }
  if (codon.hasAnomaly) {
    specials.push('? Anomalie (+crit & mutatie-afwijking)');
  }

  return specials.length > 0
    ? `${parts.join(' · ')} — ${specials.join(' · ')}`
    : parts.join(' · ');
}

/* ============================================================================
   6. MAIN EXPORTED COMPONENT: DnaHelixMatrix
   ============================================================================ */

export function DnaHelixMatrix({
  profile,
  selectedAge,
  selectedCodonIndex,
  onSelectCodon,
  decryptedCodons,
  compact = false,
}: DnaHelixMatrixProps) {
  // Map active resonances from C2 <-> C3 to codon columns (0..3), respecting Genetic Fog of War
  const resonantByCol = useMemo(() => {
    const map = new Map<number, ResonanceTrait>();
    for (const r of profile.resonances) {
      const col = Math.floor(r.relativeIndex / 3);
      const c2Known = !decryptedCodons || Boolean(decryptedCodons[4 + col]);
      const c3Known = !decryptedCodons || Boolean(decryptedCodons[8 + col]);
      if (c2Known && c3Known && !map.has(col)) {
        map.set(col, r);
      }
    }
    return map;
  }, [profile.resonances, decryptedCodons]);

  const visibleResonances = useMemo(() => Array.from(resonantByCol.values()), [resonantByCol]);

  const { pct: syncPct, knownPairs } = useMemo(
    () => computeHarmonicSync(profile, decryptedCodons),
    [profile, decryptedCodons]
  );

  const activeFlatIdx = selectedCodonIndex ?? 0;
  const activeChr = Math.floor(activeFlatIdx / 4);
  const activeCol = activeFlatIdx % 4;
  const activeCodon = profile.chromosomes[activeChr]?.[activeCol];
  const activeLane = CHROMOSOME_LANES[activeChr] ?? CHROMOSOME_LANES[0];
  const activeLocus = LOCUS_META[activeFlatIdx] ?? LOCUS_META[0];
  const activeDecrypted = !decryptedCodons || Boolean(decryptedCodons[activeFlatIdx]);

  const gameplaySummary = useMemo(() => {
    if (!activeCodon || !activeDecrypted) return '';
    return buildGameplaySummary(activeCodon, profile, selectedAge);
  }, [activeCodon, activeDecrypted, profile, selectedAge]);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-1'}>
      {/* 4 Color-Coded Chromosome Lanes + Resonance Harmonics Wave between C2 and C3 */}
      <div className={compact ? 'space-y-1.5' : 'space-y-[4px]'}>
        {profile.chromosomes.map((codons, cIdx) => {
          const lane = CHROMOSOME_LANES[cIdx];

          return (
            <div key={lane.id} className={compact ? 'space-y-1.5' : 'space-y-[3px]'}>
              {/* Single Chromosome Lane */}
              <div
                style={{
                  background: lane.laneBg,
                  borderColor: lane.laneBorder,
                }}
                className={`relative overflow-hidden rounded-[5px] border ${
                  compact ? 'p-1.5 pl-2.5' : 'flex items-center min-h-[48px]'
                }`}
              >
                {/* Glowing Left Accent Bar */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 left-0 w-[3px]"
                  style={{
                    backgroundColor: lane.accentBright,
                    boxShadow: `0 0 10px ${lane.accent}`,
                  }}
                />

                {/* Lane Title Column / Header */}
                {compact ? (
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className="font-display text-[11px] font-bold tracking-wide"
                      style={{ color: lane.accentBright }}
                    >
                      {lane.shortTitle}
                    </span>
                    <span className="text-[10px] text-[#94A3B8] truncate">{lane.subtitle}</span>
                  </div>
                ) : (
                  <div className="w-[104px] xl:w-[116px] shrink-0 pl-2.5 pr-1.5 py-1 leading-tight">
                    <div
                      className="font-display text-[11px] font-bold tracking-wide whitespace-nowrap"
                      style={{ color: lane.accentBright }}
                    >
                      {lane.shortTitle}
                    </div>
                    <div className="text-[9px] text-[#B8C0CC] leading-[1.15] truncate">
                      {lane.subtitle}
                    </div>
                  </div>
                )}

                {/* Right Track: Continuous Double-Helix SVG + 4 Codon Capsules */}
                <div className={`relative flex-1 ${compact ? '' : 'py-[3px] px-2'}`}>
                  {!compact && (
                    <LaneDoubleHelixSvg
                      accent={lane.accent}
                      accentBright={lane.accentBright}
                      laneIndex={cIdx}
                    />
                  )}

                  <div
                    className={
                      compact
                        ? 'grid grid-cols-2 gap-1.5'
                        : 'relative z-10 grid grid-cols-4 gap-2.5 xl:gap-4'
                    }
                  >
                    {codons.map((codon, kIdx) => {
                      const flatIdx = cIdx * 4 + kIdx;
                      const isKnown = !decryptedCodons || Boolean(decryptedCodons[flatIdx]);
                      const isSelected = activeFlatIdx === flatIdx;
                      const isResonant = (cIdx === 1 || cIdx === 2) && resonantByCol.has(kIdx);

                      return (
                        <CodonCapsule
                          key={kIdx}
                          codon={codon}
                          flatIdx={flatIdx}
                          lane={lane}
                          selectedAge={selectedAge}
                          isSelected={isSelected}
                          isKnown={isKnown}
                          isResonant={isResonant}
                          compact={compact}
                          onSelect={() => onSelectCodon(flatIdx)}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Resonance Harmonics Wave Channel strictly between C2 (idx 1) and C3 (idx 2) */}
              {cIdx === 1 && (
                <ResonanceHarmonicChannel
                  syncPct={syncPct}
                  knownPairs={knownPairs}
                  resonances={visibleResonances}
                  resonantByCol={resonantByCol}
                  compact={compact}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom "ACTIEF CODON DETAIL" Telemetry Bar */}
      {activeCodon && (
        <div
          className={`rounded-[5px] border border-[#38BDF8]/25 bg-[#090F1B]/95 ${
            compact
              ? 'p-2 space-y-2'
              : 'mt-1.5 px-2.5 py-1.5 flex items-center justify-between gap-3'
          }`}
        >
          {/* Left: Holographic Icon + Title + Real Gameplay Effect */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {/* Framed Holographic SVG Box */}
            <div
              className="relative flex h-9 w-11 shrink-0 items-center justify-center rounded-[4px] border bg-[#06111F]"
              style={{
                borderColor: activeDecrypted ? `${activeLane.accentBright}55` : 'rgba(100,116,139,0.4)',
                boxShadow: activeDecrypted
                  ? `inset 0 0 12px ${activeLane.accentMuted}`
                  : 'none',
              }}
            >
              <span className="pointer-events-none absolute top-0.5 left-0.5 h-1.5 w-1.5 border-t border-l border-sky-300/70" />
              <span className="pointer-events-none absolute bottom-0.5 right-0.5 h-1.5 w-1.5 border-b border-r border-sky-300/70" />
              <LocusEmblemSvg
                flatIndex={activeFlatIdx}
                color={activeDecrypted ? activeLane.accentBright : '#64748B'}
                size={22}
                locked={!activeDecrypted}
              />
            </div>

            <div className="min-w-0 flex-1 leading-tight">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-[9px] font-semibold tracking-[0.1em] text-[#94A3B8] whitespace-nowrap">
                  ACTIEF CODON DETAIL:
                </span>
                <span
                  className="font-display text-[11.5px] font-bold truncate"
                  style={{ color: activeDecrypted ? activeLane.accentBright : '#94A3B8' }}
                >
                  C{activeLane.id} · {activeDecrypted ? activeLocus.name : 'Versleuteld Locus'}
                </span>
                <span className="font-mono text-[11px] font-bold tracking-wider whitespace-nowrap text-[#E2E8F0]">
                  [{' '}
                  {activeDecrypted
                    ? activeCodon.symbols.map((sym, idx) => (
                        <span
                          key={idx}
                          style={{ color: SYMBOL_META[sym].color }}
                          className={idx < 2 ? 'mr-1' : ''}
                        >
                          {sym}
                        </span>
                      ))
                    : '? ? ?'}
                  {' '}]
                </span>
              </div>

              <div className="mt-0.5 text-[10px] text-[#B8C0CC] truncate" title={gameplaySummary}>
                {activeDecrypted
                  ? gameplaySummary
                  : `Versleuteld gen-segment · Ontcijfer via: ${activeLane.decodeHint}`}
              </div>
            </div>
          </div>

          {/* Right: BASE-ACTIVATIE 3 SVG Ring Meters + Mini Frequency Wave */}
          <div
            className={
              compact
                ? 'pt-1.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2'
                : 'shrink-0 pl-3 border-l border-slate-700/60 flex flex-col items-end justify-center gap-0.5'
            }
          >
            <div className="font-mono text-[8.5px] tracking-[0.1em] text-[#94A3B8] uppercase">
              BASE-ACTIVATIE · T{AGE_ROMAN[selectedAge]} ({AGE_LABELS[selectedAge]})
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              {([0, 1, 2] as const).map((pos) => {
                const sym = activeCodon.symbols[pos];
                const resolved = activeCodon.resolved[pos];
                const pct = getPosActivationPct(pos, selectedAge);
                const ringColor = SYMBOL_META[sym].color;
                const displayLetter = sym === '!' || sym === '?' ? `${sym}${resolved}` : sym;

                return (
                  <ActivationRingMeter
                    key={pos}
                    label={`Pos${pos}`}
                    symbol={displayLetter}
                    pct={pct}
                    color={ringColor}
                    locked={!activeDecrypted}
                  />
                );
              })}

              {!compact && activeDecrypted && (
                <MiniFrequencyWave
                  profile={profile}
                  selectedAge={selectedAge}
                  codon={activeCodon}
                  accent={activeLane.accentBright}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
