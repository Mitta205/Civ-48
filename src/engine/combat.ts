import {
  AgeModifiers,
  AgeTier,
  MatchParticipant,
  ResonanceTrait,
  UnitBlueprint,
  UnitClass,
} from '../dna/genomeTypes';
import { TILE_SIZE, findNearestWalkableTile, tileToWorldCenter, worldToTile } from './mapGen';
import { findPathAStar } from './pathfinding';
import {
  BuildingEntity,
  FogState,
  GameWorldState,
  ProjectileEntity,
  UnitEntity,
  getFogAtWorld,
} from './gameState';
import { areFactionsAtWar, triggerDiplomaticAttackIncident } from './diplomacyAndTrade';
import { nextSeededRandom } from './seededRandom';

const CHROM_CODON_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Morfologie-Codon',
  2: 'Economie-Codon',
  3: 'Krijgs-Codon',
  4: 'Doctrine-Codon',
};

function getFaction(state: GameWorldState, factionId: string): MatchParticipant | undefined {
  return state.factions.find((f) => f.id === factionId);
}

function getAgeMod(state: GameWorldState, factionId: string): AgeModifiers | null {
  const f = getFaction(state, factionId);
  const rt = state.factionRuntime[factionId];
  if (!f || !rt) return null;
  return f.profile.ages[rt.age];
}

function getResonance(faction: MatchParticipant | undefined, effectKey: string): ResonanceTrait | undefined {
  return faction?.profile.resonances.find((r) => r.effectKey === effectKey);
}

function isRangedUnit(
  unitClass: UnitClass,
  faction: MatchParticipant | undefined,
  bp: UnitBlueprint
): boolean {
  if (unitClass === 'ranged') return true;
  if (unitClass === 'apex' && faction) {
    const ab = faction.profile.apexTrait.base;
    return ab === 'A' || ab === 'N' || bp.range >= 3.0;
  }
  return false;
}

function getAttackRangePx(rangeTiles: number, attackerRadius: number): number {
  return Math.max(attackerRadius + 16, rangeTiles * TILE_SIZE);
}

export function canFactionDetectUnit(
  state: GameWorldState,
  observerFactionId: string,
  target: UnitEntity
): boolean {
  if (!target.stealthed || target.factionId === observerFactionId) return true;
  const detectUnitDist = TILE_SIZE * 3.1;
  const detectTowerDist = TILE_SIZE * 4.8;

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.factionId !== observerFactionId || u.hp <= 0) continue;
    if (Math.hypot(u.x - target.x, u.y - target.y) <= detectUnitDist) return true;
  }
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.factionId !== observerFactionId || b.hp <= 0 || !b.isConstructed) continue;
    const rad = b.buildingClass === 'tower' || b.buildingClass === 'fort' ? detectTowerDist : detectUnitDist;
    if (Math.hypot(b.x - target.x, b.y - target.y) <= rad) return true;
  }
  return false;
}

export function isEnemyUnitVisibleToPlayer(state: GameWorldState, u: UnitEntity): boolean {
  if (u.factionId === state.playerFactionId) return true;
  if (getFogAtWorld(state, u.x, u.y) !== FogState.Visible) return false;
  return canFactionDetectUnit(state, state.playerFactionId, u);
}

function pushEffect(
  state: GameWorldState,
  partial: Omit<GameWorldState['combatEffects'][number], 'id' | 'age'>
): void {
  if (state.combatEffects.length > 140) state.combatEffects.shift();
  state.combatEffects.push({ id: state.nextEffectId++, age: 0, ...partial });
}

function pushMinimapAlert(state: GameWorldState, x: number, y: number): void {
  const alreadyNearby = state.minimapAlerts.some(
    (a) => Math.hypot(a.x - x, a.y - y) < 120 && a.age < 0.9
  );
  if (alreadyNearby) return;
  if (state.minimapAlerts.length >= 8) state.minimapAlerts.shift();
  state.minimapAlerts.push({ x, y, age: 0, duration: 1.6 });
}

function unblockBuildingFootprint(state: GameWorldState, b: BuildingEntity): void {
  if (b.footprint === 3) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = b.tileX + dx;
        const ty = b.tileY + dy;
        if (tx >= 0 && ty >= 0 && tx < state.mapWidth && ty < state.mapHeight) {
          state.map.blocked[ty * state.mapWidth + tx] = 0;
        }
      }
    }
  } else {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const tx = b.tileX + dx;
        const ty = b.tileY + dy;
        if (tx >= 0 && ty >= 0 && tx < state.mapWidth && ty < state.mapHeight) {
          state.map.blocked[ty * state.mapWidth + tx] = 0;
        }
      }
    }
  }
}

function recalcFactionPop(state: GameWorldState, factionId: string): void {
  const runtime = state.factionRuntime[factionId];
  const faction = getFaction(state, factionId);
  if (!runtime || !faction) return;
  const ageMod = faction.profile.ages[runtime.age];

  let popUsed = 0;
  for (const u of state.units) {
    if (u.factionId === factionId && u.hp > 0) popUsed++;
  }
  let popCap = 0;
  for (const b of state.buildings) {
    if (b.factionId !== factionId || b.hp <= 0 || !b.isConstructed) continue;
    const bp = ageMod.buildings[b.buildingClass];
    if (b.buildingClass === 'nexus') popCap += bp.populationProvided || 10;
    else if (b.buildingClass === 'house') popCap += bp.populationProvided || 5;
    else if (bp.populationProvided > 0) popCap += bp.populationProvided;
  }
  runtime.popUsed = popUsed;
  runtime.popCap = Math.min(200, popCap);
}

/**
 * Unlock the next encrypted codon inside a specific chromosome (1..4) for an enemy NPC
 * and enqueue a short HUD decode notification.
 */
function unlockNextCodon(
  state: GameWorldState,
  enemyFactionId: string,
  chromosome: 1 | 2 | 3 | 4,
  scanX?: number,
  scanY?: number
): boolean {
  if (enemyFactionId === state.playerFactionId) return false;
  const mask = state.decryptedCodonsByFaction[enemyFactionId];
  const faction = getFaction(state, enemyFactionId);
  if (!mask || !faction) return false;

  const baseIdx = (chromosome - 1) * 4;
  let slot = -1;
  for (let k = 0; k < 4; k++) {
    if (!mask[baseIdx + k]) {
      slot = k;
      break;
    }
  }
  if (slot === -1) return false;

  mask[baseIdx + slot] = true;
  const codon = faction.profile.chromosomes[chromosome - 1][slot];
  const raw = codon ? codon.raw : '???';
  const label = CHROM_CODON_LABELS[chromosome];

  const toast = {
    id: state.nextDecodeToastId++,
    factionId: faction.id,
    factionName: faction.profile.factionName,
    teamColor: faction.teamColor,
    message: `Vijandelijk ${label} gedecodeerd: ${raw}`,
    codonRaw: raw,
    chromosome,
    remaining: 4.0,
  };

  if (!state.decodeToast) {
    state.decodeToast = toast;
  } else {
    state.decodeToastQueue.push(toast);
  }

  if (scanX !== undefined && scanY !== undefined) {
    pushEffect(state, {
      kind: 'scan',
      x: scanX,
      y: scanY,
      color: '#38BDF8',
      radius: 30,
      duration: 0.75,
    });
  }
  return true;
}

function ensureChromosomeDecodedCount(
  state: GameWorldState,
  enemyFactionId: string,
  chromosome: 1 | 2 | 3 | 4,
  targetCount: number,
  scanX?: number,
  scanY?: number
): void {
  const mask = state.decryptedCodonsByFaction[enemyFactionId];
  if (!mask) return;
  const baseIdx = (chromosome - 1) * 4;
  let current = 0;
  for (let k = 0; k < 4; k++) {
    if (mask[baseIdx + k]) current++;
  }
  while (current < Math.min(4, targetCount)) {
    if (!unlockNextCodon(state, enemyFactionId, chromosome, scanX, scanY)) break;
    current++;
  }
}

export function onFactionAgeTransition(
  state: GameWorldState,
  factionId: string,
  newAge: AgeTier
): void {
  if (factionId === state.playerFactionId) return;
  const intel = state.enemyIntel[factionId];
  if (!intel) return;
  if (!intel.observedAges.includes(newAge)) {
    intel.observedAges.push(newAge);
    const enemyNexus = state.buildings.find((b) => b.factionId === factionId && b.hp > 0);
    unlockNextCodon(state, factionId, 4, enemyNexus?.x, enemyNexus?.y);
  }
}

/**
 * Rock-Paper-Scissors counter multiplier from SPEC_DNA_SYSTEM.md:
 * vanguard > flanker (+50%), flanker > ranged/apex (+50%), ranged > vanguard (+35%), apex > buildings (+80%).
 */
function getCounterMultiplier(
  attackerClass: UnitClass | 'tower' | 'fort' | 'nexus',
  attackerFaction: MatchParticipant | undefined,
  targetKind: 'unit' | 'building',
  targetUnitClass?: UnitClass
): number {
  if (targetKind === 'building') {
    if (attackerClass === 'apex') {
      const siegeBonus = attackerFaction?.profile.apexTrait.base === 'F' ? 2.0 : 1.8;
      return siegeBonus;
    }
    return 1.0;
  }

  if (attackerClass === 'vanguard' && targetUnitClass === 'flanker') return 1.5;
  if (attackerClass === 'flanker' && (targetUnitClass === 'ranged' || targetUnitClass === 'apex')) {
    return 1.5;
  }
  if (attackerClass === 'ranged' && targetUnitClass === 'vanguard') return 1.35;
  return 1.0;
}

function getEffectiveUnitArmor(state: GameWorldState, target: UnitEntity): number {
  const ageMod = getAgeMod(state, target.factionId);
  const faction = getFaction(state, target.factionId);
  let armor = ageMod ? ageMod.units[target.unitClass].armor : 0;

  // S Apex (Bastion-Strider): +20% armor aura to nearby friendly units
  if (faction?.profile.apexTrait.base === 'S') {
    const auraRadius = TILE_SIZE * 4.5;
    for (let i = 0; i < state.units.length; i++) {
      const ally = state.units[i];
      if (
        ally.factionId === target.factionId &&
        ally.unitClass === 'apex' &&
        ally.hp > 0 &&
        Math.hypot(ally.x - target.x, ally.y - target.y) <= auraRadius
      ) {
        armor = Math.round(armor * 1.2 + 2);
        break;
      }
    }
  }
  return armor;
}

function getEffectiveBuildingArmor(state: GameWorldState, target: BuildingEntity): number {
  const ageMod = getAgeMod(state, target.factionId);
  const faction = getFaction(state, target.factionId);
  let armor = ageMod ? ageMod.buildings[target.buildingClass].armor : 0;

  // S+S Resonance (Versterkte Wijk): Houses near constructed towers get +25% armor
  if (target.buildingClass === 'house' && getResonance(faction, 'house_tower_armor')) {
    const nearTower = state.buildings.some(
      (b) =>
        b.factionId === target.factionId &&
        b.buildingClass === 'tower' &&
        b.isConstructed &&
        b.hp > 0 &&
        Math.hypot(b.x - target.x, b.y - target.y) <= TILE_SIZE * 7
    );
    if (nearTower) {
      armor = Math.round(armor * 1.25 + 2);
    }
  }
  return armor;
}

function registerCombatContact(
  state: GameWorldState,
  attackerFactionId: string,
  victimFactionId: string,
  dtWeight: number
): void {
  if (attackerFactionId === state.playerFactionId && victimFactionId !== state.playerFactionId) {
    const intel = state.enemyIntel[victimFactionId];
    if (intel) intel.combatSeconds += dtWeight;
  } else if (victimFactionId === state.playerFactionId && attackerFactionId !== state.playerFactionId) {
    const intel = state.enemyIntel[attackerFactionId];
    if (intel) intel.combatSeconds += dtWeight;
  }
}

function handleUnitDeath(
  state: GameWorldState,
  victim: UnitEntity,
  killerFactionId: string
): void {
  victim.hp = 0;
  victim.selected = false;
  state.selectedUnitIds.delete(victim.id);
  state.fogDirty = true;

  const killerFaction = getFaction(state, killerFactionId);
  const killerRuntime = state.factionRuntime[killerFactionId];
  const victimFaction = getFaction(state, victim.factionId);
  const victimRuntime = state.factionRuntime[victim.factionId];

  if (killerFactionId !== victim.factionId) {
    const kStats = state.factionStats[killerFactionId];
    if (kStats) kStats.kills += 1;
  }
  const vStats = state.factionStats[victim.factionId];
  if (vStats) vStats.unitsLost += 1;

  // V+V Resonance (Parasitaire Oogst): +4 Food directly on enemy kill
  const bioRes = getResonance(killerFaction, 'biomass_on_kill');
  if (bioRes && killerRuntime) {
    killerRuntime.resources.food += bioRes.value;
    if (killerFactionId === state.playerFactionId) {
      pushEffect(state, {
        kind: 'floatText',
        x: victim.x,
        y: victim.y - 16,
        color: '#4ADE80',
        text: `+${bioRes.value} V`,
        duration: 0.9,
      });
    }
  }

  // F+F Resonance (Smeedijzeren Schroot): +3 Ore salvaged when own unit falls
  const oreSalvage = getResonance(victimFaction, 'ore_salvage');
  if (oreSalvage && victimRuntime) {
    victimRuntime.resources.ore += oreSalvage.value;
    if (victim.factionId === state.playerFactionId) {
      pushEffect(state, {
        kind: 'floatText',
        x: victim.x,
        y: victim.y - 14,
        color: '#CBD5E1',
        text: `+${oreSalvage.value} E`,
        duration: 0.85,
      });
    }
  }

  // X Apex (Chaos-Breker): Death Nova AoE on death
  if (victim.unitClass === 'apex' && victimFaction?.profile.apexTrait.base === 'X') {
    const novaRadius = 85;
    pushEffect(state, {
      kind: 'nova',
      x: victim.x,
      y: victim.y,
      color: '#FB7185',
      radius: novaRadius,
      duration: 0.55,
    });
    const nearby = state.unitHash.queryRadius(victim.x, victim.y, novaRadius);
    for (const enemy of nearby) {
      if (
        enemy.factionId === victim.factionId ||
        enemy.hp <= 0 ||
        !areFactionsAtWar(state, victim.factionId, enemy.factionId)
      ) {
        continue;
      }
      enemy.hp = Math.max(0, enemy.hp - 50);
      enemy.hitFlash = 1;
      if (enemy.hp <= 0) {
        handleUnitDeath(state, enemy, victim.factionId);
      }
    }
  }

  // Genetic Fog of War: Track kills against NPC faction
  if (killerFactionId === state.playerFactionId && victim.factionId !== state.playerFactionId) {
    const intel = state.enemyIntel[victim.factionId];
    if (intel) {
      intel.killsAgainst += 1;
      intel.combatSeconds += 1.5;
    }
  }

  pushEffect(state, {
    kind: 'impact',
    x: victim.x,
    y: victim.y,
    color: victimFaction?.teamColor ?? '#F43F5E',
    radius: victim.radius + 10,
    duration: 0.38,
  });

  recalcFactionPop(state, victim.factionId);
}

function handleBuildingDestroyed(
  state: GameWorldState,
  building: BuildingEntity,
  killerFactionId: string,
  killerClass: UnitClass | 'tower' | 'fort' | 'nexus'
): void {
  building.hp = 0;
  building.selected = false;
  if (state.selectedBuildingId === building.id) {
    state.selectedBuildingId = null;
  }
  unblockBuildingFootprint(state, building);
  state.fogDirty = true;

  const killerFaction = getFaction(state, killerFactionId);
  const killerRuntime = state.factionRuntime[killerFactionId];

  if (killerFactionId !== building.factionId) {
    const kStats = state.factionStats[killerFactionId];
    if (kStats) kStats.buildingsDestroyed += 1;
  }

  // V+V Resonance: Parasitaire Oogst also triggers on enemy structure destruction
  const bioRes = getResonance(killerFaction, 'biomass_on_kill');
  if (bioRes && killerRuntime) {
    killerRuntime.resources.food += bioRes.value;
  }

  // O Apex (Oikos-Reaver): Convert destroyed building into bonus resources
  if (
    killerClass === 'apex' &&
    killerFaction?.profile.apexTrait.base === 'O' &&
    killerRuntime
  ) {
    killerRuntime.resources.ore += 35;
    killerRuntime.resources.gold += 30;
    if (killerFactionId === state.playerFactionId) {
      pushEffect(state, {
        kind: 'floatText',
        x: building.x,
        y: building.y - 20,
        color: '#2DD4BF',
        text: '+35 E / +30 G',
        duration: 1.1,
      });
    }
  }

  if (killerFactionId === state.playerFactionId && building.factionId !== state.playerFactionId) {
    const intel = state.enemyIntel[building.factionId];
    if (intel) {
      intel.buildingsDestroyed += 1;
      intel.combatSeconds += 2;
      if (building.buildingClass === 'fort' || building.buildingClass === 'nexus') {
        unlockNextCodon(state, building.factionId, 4, building.x, building.y);
      }
    }
  }

  pushEffect(state, {
    kind: 'nova',
    x: building.x,
    y: building.y,
    color: '#F59E0B',
    radius: building.radius + 22,
    duration: 0.55,
  });

  recalcFactionPop(state, building.factionId);
}

function applyDamageToUnit(
  state: GameWorldState,
  attackerFactionId: string,
  attackerClass: UnitClass | 'tower' | 'fort' | 'nexus',
  attackerUnit: UnitEntity | null,
  target: UnitEntity,
  rawDamage: number,
  armorPierce: number,
  isCrit: boolean,
  isAmbush: boolean,
  isMelee: boolean
): void {
  if (target.hp <= 0) return;

  const attackerFaction = getFaction(state, attackerFactionId);
  const counterMult = getCounterMultiplier(attackerClass, attackerFaction, 'unit', target.unitClass);
  const armor = getEffectiveUnitArmor(state, target) * (1 - Math.max(0, Math.min(0.85, armorPierce)));
  const finalDmg = Math.max(2, rawDamage * counterMult - armor);

  target.hp = Math.max(0, target.hp - finalDmg);
  target.hitFlash = 1.0;
  target.stealthed = false;
  target.idleTime = 0;

  registerCombatContact(state, attackerFactionId, target.factionId, 0.9);
  if (target.factionId === state.playerFactionId && attackerFactionId !== state.playerFactionId) {
    pushMinimapAlert(state, target.x, target.y);
  }

  // Visual impact & callouts
  if (isAmbush) {
    pushEffect(state, {
      kind: 'floatText',
      x: target.x,
      y: target.y - target.radius - 12,
      color: '#C084FC',
      text: 'HINDERLAAG!',
      duration: 0.85,
    });
  } else if (isCrit) {
    pushEffect(state, {
      kind: 'floatText',
      x: target.x,
      y: target.y - target.radius - 10,
      color: '#FB7185',
      text: `CRIT ${Math.round(finalDmg)}`,
      duration: 0.75,
    });
  }

  // Chaos-Breker (X Apex): Explosive AoE on critical hits
  if (isCrit && attackerClass === 'apex' && attackerFaction?.profile.apexTrait.base === 'X') {
    const splashR = 64;
    pushEffect(state, {
      kind: 'nova',
      x: target.x,
      y: target.y,
      color: '#FB7185',
      radius: splashR,
      duration: 0.4,
    });
    const splashTargets = state.unitHash.queryRadius(target.x, target.y, splashR);
    for (const s of splashTargets) {
      if (
        s.id === target.id ||
        s.factionId === attackerFactionId ||
        s.hp <= 0 ||
        !areFactionsAtWar(state, attackerFactionId, s.factionId)
      ) {
        continue;
      }
      s.hp = Math.max(0, s.hp - finalDmg * 0.45);
      s.hitFlash = 0.8;
      if (s.hp <= 0) handleUnitDeath(state, s, attackerFactionId);
    }
  }

  // IJzeren Juggernaut (F Apex): Reflects 25% of incoming melee damage
  const targetFaction = getFaction(state, target.factionId);
  if (
    isMelee &&
    attackerUnit &&
    attackerUnit.hp > 0 &&
    target.unitClass === 'apex' &&
    targetFaction?.profile.apexTrait.base === 'F'
  ) {
    const reflected = Math.max(2, finalDmg * 0.25);
    attackerUnit.hp = Math.max(0, attackerUnit.hp - reflected);
    attackerUnit.hitFlash = 0.85;
    if (attackerUnit.hp <= 0) {
      handleUnitDeath(state, attackerUnit, target.factionId);
    }
  }

  // Auto-retaliate if idle target survives
  if (target.hp > 0 && target.order === 'idle' && target.unitClass !== 'worker' && attackerUnit) {
    target.order = 'attack';
    target.attackTargetId = attackerUnit.id;
    target.attackTargetKind = 'unit';
  }

  if (target.hp <= 0) {
    handleUnitDeath(state, target, attackerFactionId);
  }
}

function applyDamageToBuilding(
  state: GameWorldState,
  attackerFactionId: string,
  attackerClass: UnitClass | 'tower' | 'fort' | 'nexus',
  target: BuildingEntity,
  rawDamage: number,
  armorPierce: number,
  isCrit: boolean
): void {
  if (target.hp <= 0) return;

  const attackerFaction = getFaction(state, attackerFactionId);
  const attackerRuntime = state.factionRuntime[attackerFactionId];
  const counterMult = getCounterMultiplier(attackerClass, attackerFaction, 'building');

  // X+X Resonance (Chaotische Plundering): +12% crit damage vs enemy buildings
  let critBuildingBonus = 1.0;
  if (isCrit && getResonance(attackerFaction, 'raider_crit_buildings')) {
    critBuildingBonus = 1.12;
  }

  const armor = getEffectiveBuildingArmor(state, target) * (1 - Math.max(0, Math.min(0.85, armorPierce)));
  const finalDmg = Math.max(2, rawDamage * counterMult * critBuildingBonus - armor);

  target.hp = Math.max(0, target.hp - finalDmg);
  target.hitFlash = 1.0;

  registerCombatContact(state, attackerFactionId, target.factionId, 0.8);
  if (target.factionId === state.playerFactionId && attackerFactionId !== state.playerFactionId) {
    pushMinimapAlert(state, target.x, target.y);
  }

  // O+O Resonance (Oorlogsbuit): +4 Ore per hit on enemy building
  const lootRes = getResonance(attackerFaction, 'ore_on_building_hit');
  if (lootRes && attackerRuntime) {
    attackerRuntime.resources.ore += lootRes.value;
    if (attackerFactionId === state.playerFactionId) {
      // The text offset depends on its effect ID and costs no gameplay roll.
      const offset = (nextSeededRandom({ randomState: state.nextEffectId }) - 0.5) * 20;
      pushEffect(state, {
        kind: 'floatText',
        x: target.x + offset,
        y: target.y - target.radius - 6,
        color: '#FBBF24',
        text: `+${lootRes.value} E`,
        duration: 0.85,
      });
    }
  }

  if (attackerFactionId === state.playerFactionId && target.factionId !== state.playerFactionId) {
    const intel = state.enemyIntel[target.factionId];
    if (intel) {
      intel.buildingsDamaged += 1;
      if (
        (target.buildingClass === 'fort' ||
          (target.buildingClass === 'nexus' && target.hp < target.maxHp * 0.6)) &&
        intel.buildingsDamaged === 1
      ) {
        unlockNextCodon(state, target.factionId, 4, target.x, target.y);
      }
    }
  }

  if (isCrit) {
    pushEffect(state, {
      kind: 'floatText',
      x: target.x,
      y: target.y - target.radius - 14,
      color: '#FB7185',
      text: `CRIT ${Math.round(finalDmg)}`,
      duration: 0.75,
    });
  }

  if (target.hp <= 0) {
    handleBuildingDestroyed(state, target, attackerFactionId, attackerClass);
  }
}

function findNearestEnemyForUnit(state: GameWorldState, u: UnitEntity, radiusPx: number): {
  kind: 'unit' | 'building';
  id: number;
} | null {
  let bestUnit: UnitEntity | null = null;
  let bestUnitDist = radiusPx;

  const candidates = state.unitHash.queryRadius(u.x, u.y, radiusPx);
  for (let i = 0; i < candidates.length; i++) {
    const other = candidates[i];
    if (other.factionId === u.factionId || other.hp <= 0) continue;
    if (!areFactionsAtWar(state, u.factionId, other.factionId)) continue;
    if (!canFactionDetectUnit(state, u.factionId, other)) continue;
    const d = Math.hypot(other.x - u.x, other.y - u.y);
    if (d < bestUnitDist) {
      bestUnitDist = d;
      bestUnit = other;
    }
  }
  if (bestUnit) return { kind: 'unit', id: bestUnit.id };

  let bestBld: BuildingEntity | null = null;
  let bestBldDist = radiusPx;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.factionId === u.factionId || b.hp <= 0) continue;
    if (!areFactionsAtWar(state, u.factionId, b.factionId)) continue;
    const d = Math.hypot(b.x - u.x, b.y - u.y) - b.radius;
    if (d < bestBldDist) {
      bestBldDist = d;
      bestBld = b;
    }
  }
  if (bestBld) return { kind: 'building', id: bestBld.id };
  return null;
}

function spawnProjectile(
  state: GameWorldState,
  opts: Omit<ProjectileEntity, 'id' | 'prevX' | 'prevY'>
): void {
  state.projectiles.push({
    id: state.nextProjectileId++,
    prevX: opts.x,
    prevY: opts.y,
    ...opts,
  });
}

function executeUnitAttack(
  state: GameWorldState,
  u: UnitEntity,
  targetKind: 'unit' | 'building',
  targetUnit: UnitEntity | null,
  targetBuilding: BuildingEntity | null
): void {
  const faction = getFaction(state, u.factionId);
  const ageMod = getAgeMod(state, u.factionId);
  const runtime = state.factionRuntime[u.factionId];
  if (!faction || !ageMod || !runtime) return;

  const bp = ageMod.units[u.unitClass];
  const tx = targetUnit ? targetUnit.x : targetBuilding!.x;
  const ty = targetUnit ? targetUnit.y : targetBuilding!.y;
  const targetId = targetUnit ? targetUnit.id : targetBuilding!.id;

  u.facing = Math.atan2(ty - u.y, tx - u.x);
  u.attackCooldown = 1 / Math.max(0.35, bp.attackSpeed);
  u.attackSwing = 1.0;

  // Break stealth & evaluate ambush
  const isAmbush = u.ambushReady;
  u.stealthed = false;
  u.ambushReady = false;
  u.idleTime = 0;

  let damage = bp.damage;
  let armorPierce = 0;

  if (isAmbush) {
    damage *= 1.35;
    if (u.unitClass === 'apex' && faction.profile.apexTrait.base === 'N') {
      armorPierce = 0.5;
    }
  }

  // K Apex (Kinetische Raider): 2x first strike charge bonus
  if (u.chargeReady && u.unitClass === 'apex' && faction.profile.apexTrait.base === 'K') {
    damage *= 2.0;
    u.chargeReady = false;
    pushEffect(state, {
      kind: 'floatText',
      x: u.x,
      y: u.y - 18,
      color: '#FBBF24',
      text: 'CHARGE ×2!',
      duration: 0.75,
    });
  }

  // Critical strike from X + Anomaly (?)
  const isCrit = nextSeededRandom(state) < bp.critChance;
  if (isCrit) {
    damage *= 1.65;
  }

  const ranged = isRangedUnit(u.unitClass, faction, bp);
  if (ranged) {
    // A+A Resonance (Aether-Condensator): +2 Aether per ranged salvo
    const aetherRes = getResonance(faction, 'aether_siphon');
    if (aetherRes) {
      runtime.resources.aether += aetherRes.value;
      if (u.factionId === state.playerFactionId) {
        pushEffect(state, {
          kind: 'floatText',
          x: u.x,
          y: u.y - 14,
          color: '#22D3EE',
          text: `+${aetherRes.value} A`,
          duration: 0.65,
        });
      }
    }

    const isChainApex = u.unitClass === 'apex' && faction.profile.apexTrait.base === 'A';
    const projColor = isChainApex
      ? '#38BDF8'
      : isCrit
      ? '#FB7185'
      : faction.profile.morphology.glowColor || faction.teamColor;

    spawnProjectile(state, {
      factionId: u.factionId,
      sourceId: u.id,
      sourceClass: u.unitClass,
      targetId,
      targetKind,
      x: u.x + Math.cos(u.facing) * (u.radius + 4),
      y: u.y + Math.sin(u.facing) * (u.radius + 4),
      targetX: tx,
      targetY: ty,
      speed: isChainApex ? 440 : 390,
      damage,
      armorPierce,
      isCrit,
      isAmbush,
      color: projColor,
      radius: isChainApex ? 5.2 : 3.4,
      splashRadius: isChainApex ? 38 : 0,
      chainRemaining: isChainApex ? 2 : 0,
      hitIds: [],
    });
  } else {
    // Melee strike with directional slash arc
    pushEffect(state, {
      kind: 'slash',
      x: u.x + Math.cos(u.facing) * (u.radius + 6),
      y: u.y + Math.sin(u.facing) * (u.radius + 6),
      angle: u.facing,
      color: isCrit ? '#FB7185' : faction.profile.morphology.accentColor || '#F8FAFC',
      radius: u.unitClass === 'apex' ? 22 : 15,
      duration: 0.22,
    });
    if (targetUnit) {
      applyDamageToUnit(
        state,
        u.factionId,
        u.unitClass,
        u,
        targetUnit,
        damage,
        armorPierce,
        isCrit,
        isAmbush,
        true
      );
    } else if (targetBuilding) {
      applyDamageToBuilding(
        state,
        u.factionId,
        u.unitClass,
        targetBuilding,
        damage,
        armorPierce,
        isCrit
      );
    }
  }
}

function stepProjectiles(state: GameWorldState, dt: number): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.prevX = p.x;
    p.prevY = p.y;

    let targetUnit: UnitEntity | null = null;
    let targetBuilding: BuildingEntity | null = null;
    if (p.targetKind === 'unit') {
      targetUnit = state.units.find((u) => u.id === p.targetId && u.hp > 0) ?? null;
      if (targetUnit) {
        p.targetX = targetUnit.x;
        p.targetY = targetUnit.y;
      }
    } else {
      targetBuilding = state.buildings.find((b) => b.id === p.targetId && b.hp > 0) ?? null;
      if (targetBuilding) {
        p.targetX = targetBuilding.x;
        p.targetY = targetBuilding.y;
      }
    }

    const target = targetUnit ?? targetBuilding;
    if (target && !areFactionsAtWar(state, p.factionId, target.factionId)) {
      state.projectiles.splice(i, 1);
      continue;
    }

    const dx = p.targetX - p.x;
    const dy = p.targetY - p.y;
    const dist = Math.hypot(dx, dy);
    const step = p.speed * dt;

    if (dist <= step + 8) {
      // Impact!
      pushEffect(state, {
        kind: 'impact',
        x: p.targetX,
        y: p.targetY,
        color: p.color,
        radius: p.splashRadius > 0 ? p.splashRadius : p.isCrit ? 15 : 9,
        duration: 0.26,
      });

      const sourceUnit = state.units.find((u) => u.id === p.sourceId && u.hp > 0) ?? null;

      if (targetUnit) {
        applyDamageToUnit(
          state,
          p.factionId,
          p.sourceClass,
          sourceUnit,
          targetUnit,
          p.damage,
          p.armorPierce,
          p.isCrit,
          p.isAmbush,
          false
        );
        p.hitIds.push(targetUnit.id);
      } else if (targetBuilding) {
        applyDamageToBuilding(
          state,
          p.factionId,
          p.sourceClass,
          targetBuilding,
          p.damage,
          p.armorPierce,
          p.isCrit
        );
        p.hitIds.push(targetBuilding.id);
      }

      // Splash damage (Aether-Artillerie)
      if (p.splashRadius > 0) {
        const nearby = state.unitHash.queryRadius(p.targetX, p.targetY, p.splashRadius);
        for (const s of nearby) {
          if (
            s.factionId === p.factionId ||
            s.hp <= 0 ||
            p.hitIds.includes(s.id) ||
            !areFactionsAtWar(state, p.factionId, s.factionId)
          ) {
            continue;
          }
          applyDamageToUnit(
            state,
            p.factionId,
            p.sourceClass,
            sourceUnit,
            s,
            p.damage * 0.4,
            p.armorPierce,
            false,
            false,
            false
          );
        }
      }

      // Chain Lightning jump (Aether-Artillerie Apex)
      if (p.chainRemaining > 0) {
        const jumpCandidates = state.unitHash.queryRadius(p.targetX, p.targetY, 130);
        let nextTarget: UnitEntity | null = null;
        let bestD = 130;
        for (const c of jumpCandidates) {
          if (
            c.factionId === p.factionId ||
            c.hp <= 0 ||
            p.hitIds.includes(c.id) ||
            !areFactionsAtWar(state, p.factionId, c.factionId)
          ) {
            continue;
          }
          const d = Math.hypot(c.x - p.targetX, c.y - p.targetY);
          if (d < bestD) {
            bestD = d;
            nextTarget = c;
          }
        }
        if (nextTarget) {
          pushEffect(state, {
            kind: 'lightning',
            x: p.targetX,
            y: p.targetY,
            x2: nextTarget.x,
            y2: nextTarget.y,
            color: '#7DD3FC',
            duration: 0.28,
          });
          applyDamageToUnit(
            state,
            p.factionId,
            p.sourceClass,
            sourceUnit,
            nextTarget,
            p.damage * 0.65,
            p.armorPierce,
            false,
            false,
            false
          );
          p.hitIds.push(nextTarget.id);
          p.chainRemaining -= 1;
          p.x = p.targetX;
          p.y = p.targetY;
          p.targetId = nextTarget.id;
          p.targetKind = 'unit';
          p.targetX = nextTarget.x;
          p.targetY = nextTarget.y;
          continue;
        }
      }

      state.projectiles.splice(i, 1);
    } else {
      const inv = 1 / (dist || 1);
      p.x += dx * inv * step;
      p.y += dy * inv * step;
    }
  }
}

function stepGeneticFogOfWar(state: GameWorldState, dt: number): void {
  // Advance decode toast timer / queue
  if (state.decodeToast) {
    state.decodeToast.remaining -= dt;
    if (state.decodeToast.remaining <= 0) {
      state.decodeToast = state.decodeToastQueue.shift() ?? null;
    }
  } else if (state.decodeToastQueue.length > 0) {
    state.decodeToast = state.decodeToastQueue.shift() ?? null;
  }

  // Track which enemies are currently visible in player's Fog of War
  const visibleThisTick = new Set<string>();
  const samplePosByFaction = new Map<string, { x: number; y: number }>();

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.factionId === state.playerFactionId || u.hp <= 0) continue;
    if (!isEnemyUnitVisibleToPlayer(state, u)) continue;

    const intel = state.enemyIntel[u.factionId];
    if (!intel) continue;
    visibleThisTick.add(u.factionId);
    samplePosByFaction.set(u.factionId, { x: u.x, y: u.y });

    if (!intel.spottedAny) {
      intel.spottedAny = true;
    }
    if (!intel.spottedUnitClasses.includes(u.unitClass)) {
      intel.spottedUnitClasses.push(u.unitClass);
    }
    if (u.unitClass === 'apex') {
      ensureChromosomeDecodedCount(state, u.factionId, 3, 4, u.x, u.y);
    }
  }

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.factionId === state.playerFactionId || b.hp <= 0) continue;
    const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
    if (fog !== FogState.Visible) continue;

    const intel = state.enemyIntel[b.factionId];
    if (!intel) continue;
    visibleThisTick.add(b.factionId);
    samplePosByFaction.set(b.factionId, { x: b.x, y: b.y });

    if (!intel.spottedAny) {
      intel.spottedAny = true;
    }
    if (!intel.spottedBuildingClasses.includes(b.buildingClass)) {
      intel.spottedBuildingClasses.push(b.buildingClass);
    }
    if (b.buildingClass === 'fort' && !intel.spottedFort) {
      intel.spottedFort = true;
      unlockNextCodon(state, b.factionId, 4, b.x, b.y);
    }
  }

  for (const faction of state.factions) {
    if (faction.isPlayer) continue;
    const intel = state.enemyIntel[faction.id];
    if (!intel) continue;
    const pos = samplePosByFaction.get(faction.id);

    if (visibleThisTick.has(faction.id)) {
      intel.visualContactSeconds += dt;
    }

    // Chromosome 1 (Morfologie): First visual contact & unit diversity / observation time
    let targetC1 = 0;
    if (intel.spottedAny) targetC1 = 1;
    if (intel.spottedUnitClasses.length >= 2 || intel.visualContactSeconds >= 4.5) targetC1 = 2;
    if (intel.spottedUnitClasses.length >= 3 || intel.visualContactSeconds >= 12) targetC1 = 3;
    if (
      intel.spottedUnitClasses.length >= 4 ||
      intel.visualContactSeconds >= 22 ||
      intel.killsAgainst >= 3
    ) {
      targetC1 = 4;
    }
    if (targetC1 > 0) {
      ensureChromosomeDecodedCount(state, faction.id, 1, targetC1, pos?.x, pos?.y);
    }

    // Chromosome 2 (Economie): Spotting enemy building types / workers / siege damage
    const bTypes = intel.spottedBuildingClasses.length;
    const hasSpottedWorker = intel.spottedUnitClasses.includes('worker');
    let targetC2 = 0;
    if (bTypes >= 1) targetC2 = 1;
    if (bTypes >= 2 || (bTypes >= 1 && hasSpottedWorker)) targetC2 = 2;
    if (bTypes >= 3 || intel.buildingsDamaged >= 1) targetC2 = 3;
    if (bTypes >= 4 || intel.buildingsDestroyed >= 1) targetC2 = 4;
    if (targetC2 > 0) {
      ensureChromosomeDecodedCount(state, faction.id, 2, targetC2, pos?.x, pos?.y);
    }

    // Chromosome 3 (Krijgsleer): Combat contact duration & enemy unit kills
    let targetC3 = 0;
    if (intel.combatSeconds >= 2.5 || intel.killsAgainst >= 1) targetC3 = 1;
    if (intel.combatSeconds >= 6.5 || intel.killsAgainst >= 2) targetC3 = 2;
    if (intel.combatSeconds >= 12 || intel.killsAgainst >= 4) targetC3 = 3;
    if (intel.combatSeconds >= 18 || intel.killsAgainst >= 6) targetC3 = 4;
    if (targetC3 > 0) {
      ensureChromosomeDecodedCount(state, faction.id, 3, targetC3, pos?.x, pos?.y);
    }

    // Chromosome 4 (Doctrine & AI): Age transitions + Fort contact + full C3 analysis
    const currentEnemyAge = state.factionRuntime[faction.id]?.age ?? 1;
    if (visibleThisTick.has(faction.id) && !intel.observedAges.includes(currentEnemyAge)) {
      intel.observedAges.push(currentEnemyAge);
      unlockNextCodon(state, faction.id, 4, pos?.x, pos?.y);
    }
    if (targetC3 >= 4) {
      ensureChromosomeDecodedCount(state, faction.id, 4, 1, pos?.x, pos?.y);
    }
  }
}

/**
 * Right-click enemy unit or building to issue direct attack orders.
 */
export function issueAttackOrder(
  state: GameWorldState,
  worldX: number,
  worldY: number
): boolean {
  const selected = state.units.filter(
    (u) => u.factionId === state.playerFactionId && u.selected && u.hp > 0
  );
  if (selected.length === 0) return false;

  // 1. Check click on visible enemy unit
  let targetUnit: UnitEntity | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.factionId === state.playerFactionId || u.hp <= 0) continue;
    if (!isEnemyUnitVisibleToPlayer(state, u)) continue;
    const d = Math.hypot(u.x - worldX, u.y - worldY);
    if (d <= u.radius + 16 && d < bestDist) {
      bestDist = d;
      targetUnit = u;
    }
  }

  if (targetUnit) {
    if (!areFactionsAtWar(state, state.playerFactionId, targetUnit.factionId)) {
      triggerDiplomaticAttackIncident(state, state.playerFactionId, targetUnit.factionId);
    }
    for (const u of selected) {
      u.order = 'attack';
      u.attackTargetId = targetUnit.id;
      u.attackTargetKind = 'unit';
      u.targetResourceId = null;
      u.targetBuildingId = null;
      u.repathCooldown = 0;
    }
    state.orderMarkers.push({
      id: state.nextMarkerId++,
      x: targetUnit.x,
      y: targetUnit.y,
      age: 0,
      duration: 0.72,
      kind: 'attack',
    });
    return true;
  }

  // 2. Check click on explored/visible enemy building
  let targetBuilding: BuildingEntity | null = null;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.factionId === state.playerFactionId || b.hp <= 0) continue;
    const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
    if (fog === FogState.Unexplored) continue;
    if (Math.hypot(b.x - worldX, b.y - worldY) <= b.radius + 16) {
      targetBuilding = b;
      break;
    }
  }

  if (targetBuilding) {
    if (!areFactionsAtWar(state, state.playerFactionId, targetBuilding.factionId)) {
      triggerDiplomaticAttackIncident(state, state.playerFactionId, targetBuilding.factionId);
    }
    for (const u of selected) {
      u.order = 'attack';
      u.attackTargetId = targetBuilding.id;
      u.attackTargetKind = 'building';
      u.targetResourceId = null;
      u.targetBuildingId = null;
      u.repathCooldown = 0;
    }
    state.orderMarkers.push({
      id: state.nextMarkerId++,
      x: targetBuilding.x,
      y: targetBuilding.y,
      age: 0,
      duration: 0.72,
      kind: 'attack',
    });
    return true;
  }

  return false;
}

/**
 * Main combat tick (runs at 20 TPS from gameLoop.ts):
 * - HP regeneration (V) + Biokolos healing aura
 * - Nox (N) stealth when stationary
 * - Auto-acquire aggro & attack chase/execution
 * - Tower / Fort / Nexus defensive fire
 * - Projectiles, chain lightning, and combat visual effects
 * - Genetic Fog of War codon decoding
 */
export function stepCombatAndGenetics(state: GameWorldState, dt: number): void {
  // 1. Decay visual effects
  for (let i = state.combatEffects.length - 1; i >= 0; i--) {
    state.combatEffects[i].age += dt;
    if (state.combatEffects[i].age >= state.combatEffects[i].duration) {
      state.combatEffects.splice(i, 1);
    }
  }

  // Pre-collect living Biokolos (V Apex) healers for aura
  const biokolosHealers: UnitEntity[] = [];
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0 || u.unitClass !== 'apex') continue;
    const f = getFaction(state, u.factionId);
    if (f?.profile.apexTrait.base === 'V') {
      biokolosHealers.push(u);
    }
  }

  // 2. Step units: regen, stealth, auto-aggro, chase & attack
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0) continue;

    if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);
    if (u.repathCooldown > 0) u.repathCooldown = Math.max(0, u.repathCooldown - dt);
    if (u.attackSwing > 0) u.attackSwing = Math.max(0, u.attackSwing - dt * 4.5);
    if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt * 4.0);

    const faction = getFaction(state, u.factionId);
    const ageMod = getAgeMod(state, u.factionId);
    if (!faction || !ageMod) continue;
    const bp = ageMod.units[u.unitClass];

    // HP Regeneration from V vector
    if (u.hp < u.maxHp && bp.hpRegen > 0) {
      u.hp = Math.min(u.maxHp, u.hp + bp.hpRegen * dt);
    }
    // Biokolos aura healing
    if (u.hp < u.maxHp && biokolosHealers.length > 0) {
      for (const healer of biokolosHealers) {
        if (healer.factionId === u.factionId && Math.hypot(healer.x - u.x, healer.y - u.y) <= TILE_SIZE * 4.2) {
          u.hp = Math.min(u.maxHp, u.hp + 3.0 * dt);
          break;
        }
      }
    }

    // Camouflage at standstill for high N or Nox-Stalker Apex
    const canStealth =
      ageMod.multipliers.N >= 1.12 ||
      (u.unitClass === 'apex' && faction.profile.apexTrait.base === 'N');
    if (
      canStealth &&
      !u.moving &&
      u.attackCooldown <= 0 &&
      u.order !== 'gather' &&
      u.order !== 'build' &&
      u.order !== 'return'
    ) {
      u.idleTime += dt;
      if (u.idleTime >= 2.2) {
        u.stealthed = true;
        u.ambushReady = true;
      }
    } else if (u.moving) {
      u.idleTime = 0;
      u.stealthed = false;
      u.chargeReady = true;
    }

    const attackRangePx = getAttackRangePx(bp.range, u.radius);
    const aggroRadiusPx = Math.max(u.visionTiles * TILE_SIZE, attackRangePx + 96);

    // Auto-acquire enemies for idle combat units
    if (u.order === 'idle' && u.unitClass !== 'worker') {
      const acquired = findNearestEnemyForUnit(state, u, aggroRadiusPx);
      if (acquired) {
        u.order = 'attack';
        u.attackTargetId = acquired.id;
        u.attackTargetKind = acquired.kind;
        u.repathCooldown = 0;
      }
    }

    if (u.order !== 'attack') continue;

    // Resolve current attack target (only while factions are at war)
    let targetUnit: UnitEntity | null = null;
    let targetBuilding: BuildingEntity | null = null;
    if (u.attackTargetKind === 'unit' && u.attackTargetId !== null) {
      const candidate = state.units.find((t) => t.id === u.attackTargetId && t.hp > 0) ?? null;
      if (
        candidate &&
        areFactionsAtWar(state, u.factionId, candidate.factionId) &&
        canFactionDetectUnit(state, u.factionId, candidate)
      ) {
        targetUnit = candidate;
      }
    } else if (u.attackTargetKind === 'building' && u.attackTargetId !== null) {
      const candidate = state.buildings.find((b) => b.id === u.attackTargetId && b.hp > 0) ?? null;
      if (candidate && areFactionsAtWar(state, u.factionId, candidate.factionId)) {
        targetBuilding = candidate;
      }
    }

    if (!targetUnit && !targetBuilding) {
      // Target dead or vanished -> seek next enemy nearby or return to idle
      const next = u.unitClass !== 'worker' ? findNearestEnemyForUnit(state, u, aggroRadiusPx) : null;
      if (next) {
        u.attackTargetId = next.id;
        u.attackTargetKind = next.kind;
        u.repathCooldown = 0;
      } else {
        u.order = 'idle';
        u.attackTargetId = null;
        u.attackTargetKind = null;
        u.moving = false;
        u.path = [];
      }
      continue;
    }

    const tx = targetUnit ? targetUnit.x : targetBuilding!.x;
    const ty = targetUnit ? targetUnit.y : targetBuilding!.y;
    const targetRadius = targetUnit ? targetUnit.radius : targetBuilding!.radius;
    const dist = Math.hypot(tx - u.x, ty - u.y);

    if (dist <= attackRangePx + targetRadius) {
      // In attack range -> stop and attack on cooldown
      u.moving = false;
      u.path = [];
      u.facing = Math.atan2(ty - u.y, tx - u.x);
      if (u.attackCooldown <= 0) {
        executeUnitAttack(state, u, targetUnit ? 'unit' : 'building', targetUnit, targetBuilding);
      }
    } else if (u.repathCooldown <= 0 || !u.moving) {
      // Chase target
      const standOff = Math.max(u.radius + targetRadius + 4, attackRangePx * 0.85);
      const angle = Math.atan2(u.y - ty, u.x - tx);
      const goalX = tx + Math.cos(angle) * standOff;
      const goalY = ty + Math.sin(angle) * standOff;
      const tile = worldToTile(goalX, goalY, state.map.tileSize);
      const walkable = findNearestWalkableTile(state.map, tile.tx, tile.ty, 5);
      const dest = walkable
        ? tileToWorldCenter(walkable.tx, walkable.ty, state.map.tileSize)
        : { x: tx, y: ty };
      const path = findPathAStar(state.map, u.x, u.y, dest.x, dest.y, 900);
      if (path.length > 0) {
        u.path = path;
        u.pathIndex = 0;
        u.moving = true;
      }
      u.repathCooldown = 0.55;
    }
  }

  // 3. Step armed buildings (Tower, Fort, Nexus defensive fire)
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.hp <= 0) continue;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 4.0);
    if (!b.isConstructed) continue;
    if (b.attackCooldown > 0) b.attackCooldown = Math.max(0, b.attackCooldown - dt);

    const faction = getFaction(state, b.factionId);
    const ageMod = getAgeMod(state, b.factionId);
    if (!faction || !ageMod) continue;

    const bp = ageMod.buildings[b.buildingClass];
    if (bp.attackDamage <= 0 || bp.attackRange <= 0) continue;
    if (b.attackCooldown > 0) continue;

    const rangePx = bp.attackRange * TILE_SIZE + b.radius;
    let target: UnitEntity | null = null;
    if (b.attackTargetId !== null) {
      const existing = state.units.find((u) => u.id === b.attackTargetId && u.hp > 0);
      if (
        existing &&
        existing.factionId !== b.factionId &&
        areFactionsAtWar(state, b.factionId, existing.factionId) &&
        canFactionDetectUnit(state, b.factionId, existing) &&
        Math.hypot(existing.x - b.x, existing.y - b.y) <= rangePx
      ) {
        target = existing;
      }
    }

    if (!target) {
      const nearby = state.unitHash.queryRadius(b.x, b.y, rangePx);
      let bestDist = rangePx;
      for (const u of nearby) {
        if (u.factionId === b.factionId || u.hp <= 0) continue;
        if (!areFactionsAtWar(state, b.factionId, u.factionId)) continue;
        if (!canFactionDetectUnit(state, b.factionId, u)) continue;
        const d = Math.hypot(u.x - b.x, u.y - b.y);
        if (d < bestDist) {
          bestDist = d;
          target = u;
        }
      }
    }

    if (target) {
      b.attackTargetId = target.id;
      const fireInterval = b.buildingClass === 'fort' ? 1.15 : b.buildingClass === 'tower' ? 1.05 : 1.45;
      b.attackCooldown = fireInterval;
      spawnProjectile(state, {
        factionId: b.factionId,
        sourceId: b.id,
        sourceClass: b.buildingClass as 'tower' | 'fort' | 'nexus',
        targetId: target.id,
        targetKind: 'unit',
        x: b.x,
        y: b.y - b.radius * 0.35,
        targetX: target.x,
        targetY: target.y,
        speed: 460,
        damage: bp.attackDamage,
        armorPierce: 0,
        isCrit: false,
        isAmbush: false,
        color: faction.profile.morphology.glowColor || faction.teamColor,
        radius: b.buildingClass === 'fort' ? 5.0 : 4.0,
        splashRadius: b.buildingClass === 'fort' ? 28 : 0,
        chainRemaining: 0,
        hitIds: [],
      });
    } else {
      b.attackTargetId = null;
    }
  }

  // 4. Step projectiles
  stepProjectiles(state, dt);

  // 5. Prune dead units & buildings cleanly
  for (let i = state.units.length - 1; i >= 0; i--) {
    if (state.units[i].hp <= 0) {
      state.units.splice(i, 1);
    }
  }
  for (let i = state.buildings.length - 1; i >= 0; i--) {
    if (state.buildings[i].hp <= 0) {
      state.buildings.splice(i, 1);
    }
  }

  // 6. Step Genetic Fog of War decoding
  stepGeneticFogOfWar(state, dt);
}
