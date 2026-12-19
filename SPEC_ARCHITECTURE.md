# SPEC_ARCHITECTURE.md — CIV-48 Procedural RTS

## 1. Technische Randvoorwaarden (Strikt)
- Stack: React 19 + TypeScript + Tailwind CSS + HTML5 Canvas (`OffscreenCanvas` voor sprite-baking).
- GEEN externe game-engine libraries (geen Phaser, Pixi of Three.js) om bundler-conflicten te vermijden.
- GEEN Gemini API-calls in de game-loop of tijdens gameplay. Alle DNA-generatie, parsing, balans en AI draaien lokaal en deterministisch in TypeScript.
- Maximale bestandsgrootte: streef naar < 220 regels per bestand. Splits grote logica op volgens de bestandsmap hieronder.
- SCOPE-REGEL: Lees en wijzig uitsluitend de bestanden die expliciet in de huidige prompt worden genoemd. Herschrijf geen werkende modules waar niet om gevraagd is.

## 2. Scheiding tussen Simulatie, Render en React UI
- React `useState` mag NIET gebruikt worden voor tick-data (unit-posities, projectielen, HP per frame).
- `src/engine/gameState.ts` houdt een mutabele, pure TypeScript `WorldState` bij buiten React.
- `src/engine/gameLoop.ts` draait:
  - Fixed-timestep simulatie op 20 TPS (50ms per tick).
  - Canvas-rendering op 60 FPS via `requestAnimationFrame`.
  - Een throttled UI-snapshot callback (max 5x per seconde) naar React voor de HUD.

## 3. Vaste Bestandsstructuur
- `src/dna/genomeTypes.ts`      -> Alle TypeScript types voor DNA, FactionProfile, UnitBlueprint, WorldState.
- `src/dna/entropy.ts`          -> Web Crypto API (`crypto.getRandomValues`) met rejection sampling.
- `src/dna/genomeParser.ts`     -> CIV-48 parser: codons, loci-gewichten, resonanties, triplets, Shannon-entropie.
- `src/dna/balancer.ts`         -> Zero-sum Z-score normalisatie [0.70, 1.40] + Lanchester kostprijs-demper.
- `src/dna/spriteBaker.ts`      -> Procedurele 2D vector sprite-generator op OffscreenCanvas/Canvas.
- `src/engine/gameState.ts`     -> Centrale WorldState, entiteiten, grondstoffen, Fog of War en DNA-decryptiestatus.
- `src/engine/mapGen.ts`        -> Tilemap generator met 3 grondstoffen: Biomassa (groen), Erts (grijs), Aether (cyaan).
- `src/engine/spatialHash.ts`   -> Uniform spatial grid voor O(1) nabijheidsqueries.
- `src/engine/pathfinding.ts`   -> Grid A* + lokale boids-separatie tegen unit-stacking.
- `src/engine/economyAndBuild.ts` -> Werkers oogsten/bouwen, opslag, populatielimiet, Tijdperk I-IV progressie.
- `src/engine/combat.ts`        -> Gevechten, projectielen, Rock-Paper-Scissors counters, Genetische Fog of War.
- `src/engine/gameLoop.ts`      -> 20 TPS simulatie + 60 FPS Canvas camera/renderer.
- `src/ai/utilityAi.ts`         -> DNA-gedreven NPC beslismodel (Chromosoom 4 stuurt rush vs turtle/boom).
- `src/ui/DnaInspector.tsx`     -> DNA-Lab pre-match scherm + in-game DNA-scanner (toont `???` voor onbekende vijand-codons).
- `src/ui/GameViewport.tsx`     -> Canvas-container met camera pan (WASD/pijltjes/rand), scroll-zoom, box-select & right-click orders.
- `src/ui/CommandHud.tsx`       -> Age of Empires-stijl HUD: grondstoffen, bouwknoppen, unit-queue, Tijdperk-upgrade knop.
