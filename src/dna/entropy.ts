import {
  CATALYSTS,
  CIV48String,
  CORE_BASES,
  GeneSymbol,
} from './genomeTypes';

/**
 * Exact probability distribution using rejection sampling (zero modulo bias):
 * - 800 uniform slots total
 * - 776 slots (97.00%) split evenly across 8 core bases (97 slots each)
 * - 24 slots  (3.00%)  split evenly across 2 catalysts (12 slots each)
 */
const TOTAL_SLOTS = 800;
const CORE_SLOTS = 776;
const SLOTS_PER_CORE = 97;
const SLOTS_PER_CATALYST = 12;
const UINT16_RANGE = 65536;
const REJECTION_LIMIT = Math.floor(UINT16_RANGE / TOTAL_SLOTS) * TOTAL_SLOTS; // 64800

const DNA_REGEX =
  /^([FVAKSXON!?]{3}\.){3}[FVAKSXON!?]{3}(:([FVAKSXON!?]{3}\.){3}[FVAKSXON!?]{3}){3}$/;

function drawUnbiasedSlot(): number {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto API (crypto.getRandomValues) is niet beschikbaar in deze omgeving.');
  }

  const buffer = new Uint16Array(16);
  while (true) {
    cryptoObj.getRandomValues(buffer);
    for (let i = 0; i < buffer.length; i++) {
      const sample = buffer[i];
      if (sample < REJECTION_LIMIT) {
        return sample % TOTAL_SLOTS;
      }
    }
  }
}

function slotToSymbol(slot: number): GeneSymbol {
  if (slot < CORE_SLOTS) {
    const baseIdx = Math.floor(slot / SLOTS_PER_CORE);
    return CORE_BASES[baseIdx];
  }
  const catIdx = Math.floor((slot - CORE_SLOTS) / SLOTS_PER_CATALYST);
  return CATALYSTS[catIdx];
}

/**
 * Generates an unpredictable, cryptographically uniform CIV-48 string
 * matching XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX.
 */
export function generateUnpredictableDNA(): CIV48String {
  const chromosomes: string[] = [];

  for (let c = 0; c < 4; c++) {
    const codons: string[] = [];
    for (let k = 0; k < 4; k++) {
      const s0 = slotToSymbol(drawUnbiasedSlot());
      const s1 = slotToSymbol(drawUnbiasedSlot());
      const s2 = slotToSymbol(drawUnbiasedSlot());
      codons.push(`${s0}${s1}${s2}`);
    }
    chromosomes.push(codons.join('.'));
  }

  return chromosomes.join(':');
}

export interface DnaValidationResult {
  valid: boolean;
  normalized: CIV48String;
  error?: string;
}

export function validateCIV48(input: string): DnaValidationResult {
  const normalized = input.trim().toUpperCase().replace(/\s+/g, '');

  if (normalized.length === 0) {
    return { valid: false, normalized, error: 'Voer een CIV-48 DNA-string in.' };
  }

  const chroms = normalized.split(':');
  if (chroms.length !== 4) {
    return {
      valid: false,
      normalized,
      error: `Verwacht 4 chromosomen gescheiden door ':', gevonden: ${chroms.length}.`,
    };
  }

  for (let c = 0; c < 4; c++) {
    const codons = chroms[c].split('.');
    if (codons.length !== 4) {
      return {
        valid: false,
        normalized,
        error: `Chromosoom ${c + 1} moet 4 codons bevatten gescheiden door '.' (gevonden: ${codons.length}).`,
      };
    }
    for (let k = 0; k < 4; k++) {
      if (codons[k].length !== 3) {
        return {
          valid: false,
          normalized,
          error: `Codon ${c + 1}.${k + 1} moet exact 3 tekens hebben.`,
        };
      }
    }
  }

  if (!DNA_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Alleen basen F, V, A, K, S, X, O, N en katalysatoren ! of ? zijn toegestaan.',
    };
  }

  return { valid: true, normalized };
}
