# SPEC_VISUAL_OVERHAUL.md — CIV-48 Art Direction & 2.5D Render Pipeline

## 1. Harde Architectuurgrens (NIET AANRAKEN)
- De volgende bestanden werken en zijn BEVROREN: `src/dna/entropy.ts`, `src/dna/genomeParser.ts`, `src/dna/balancer.ts`, `src/engine/pathfinding.ts`, `src/engine/spatialHash.ts`, `src/engine/economyAndBuild.ts`, `src/engine/combat.ts`, `src/ai/utilityAi.ts`.
- Geen externe libraries of runtime Gemini API-calls. Alles draait 60 FPS op HTML5 Canvas / OffscreenCanvas.

## 2. Art Direction: "Relic Bronze & Biogenetic 2.5D"
- Perspectief: 3/4 Oblique Top-Down (orthografisch 2.5D, vergelijkbaar met Thronefall / Dune: Spice Wars / klassieke isometrische RTS).
- Vaste Zonrichting: Noordwest naar Zuidoost (`sun = [-0.55, -0.65, 0.75]`). Grondschaduwen vallen ALTIJD naar `(+dx, +dy)` op `z = 0` en mogen NOOIT meedraaien met `ctx.rotate()`.
- Verboden "AI Slop" patronen:
  - GEEN `ctx.rotate(u.facing)` meer op gebakken top-down sprites in `gameLoop.ts`.
  - GEEN zichtbaar `32x32` `strokeRect` tegelraster op het terrein.
  - GEEN generieke SaaS-UI (`rounded-lg border-slate-800 bg-[#111622]`, geen scrollende landing-page header met `#genoom` links).

## 3. 2.5D Micro-Projector Wiskunde (`src/render/isoProjector.ts`)
- Een lokaal 3D-punt `(x, y, z)` geroteerd om `yaw` (kijkrichting in radialen):
  - `rx = x * cos(yaw) - y * sin(yaw)`
  - `ry = x * sin(yaw) + y * cos(yaw)`
  - `screenX = cx + rx`
  - `screenY = cy + ry * 0.60 - z`
- `drawExtrudedPolygon(ctx, poly2D, zBottom, zTop, yaw, palette)`:
  - Sorteer en teken zichtbare zijwanden met automatische vlak-schaduw op basis van de normaalvector t.o.v. de zon (donkere schaduwzijde rechts/onder, belichte zijde links/boven).
  - Teken het bovenvlak op `zTop` met heldere top-belichting en een 1px specular rim-highlight op de noordwest-rand.

## 4. 8-Richtings × 4-Frames × 4-Tijdperken Sprite Atlas (`src/dna/spriteBaker.ts`)
- Vervang statische cirkels door een `UnitAtlas` per `(dna, teamColor, age)`:
  - 8 kijkrichtingen (`dir = 0..7`, elke 45 graden).
  - 4 animatieframes: `0 = idle`, `1 = stride A`, `2 = stride B`, `3 = attack swing/recoil`.
  - Onderstellen bewegen echt in frame 1 & 2: `bipedal` en `insectoid` bewegen gelede poten in tegenfase; `tracked` animeert rupsbandsegmenten en uitlaat; `hover` zweeft op `z + sin(phase)` met gloeiende onder-ring.
- Tijdperk-Morfologie (Age I t/m IV):
  - Age I: Ruw materiaal, compact profiel, basaal wapen.
  - Age II: Teamkleur-banieren/schouderplaten en zwaardere loop/schild.
  - Age III (Pos2 50% ontwaakt): Fysieke mutatie op romp/dak (`F`=geklinknageld bastion-pantser, `V`=bioluminescente ribben/sporen, `A`=zwevende energie-halo, `K`=pijlvormige vleugels, `S`=vergulde symmetrische torenspitsen, `X`=asymmetrische obsidiaan-stekels, `O`=dubbele oogst-cilinders/kranen, `N`=schaduwmantel/optische sensoren).
  - Age IV (Pos2 100%): Volledige apex-kroon, gloeiende energie-aders en maximale architectuurhoogte op gebouwen.

## 5. Organisch Terrein, Kliffen & DNA-Terraforming (`src/render/terrainBaker.ts`)
- Render gladde sub-tile biomen zonder rasterlijnen, met zandkusten rond water en diepte-verloop.
- Rotsen (`TileType.Rock`) worden getekend als verhoogde 2.5D klif-plateaus met een verticale rotswand aan de zuidkant (14px hoog) en slagschaduw.
- Bossen (`biomass`) bestaan uit gelaagde boomkronen met stam en grondschaduw; `ore` uit geclusterde metaaladers; `aether` uit scherpe kristalformaties met zachte grondgloed.
- DNA-Terraforming & Decals: Gebouwen kleuren het terrein in een straal van ~4.5 tiles geleidelijk volgens de `dominantBase` van dat volk + kraters/schroeiplekken blijven zichtbaar op een `decalCanvas`.

## 6. Y-Sorted Render Queue (`src/engine/gameLoop.ts`)
- Verzamel per frame alle zichtbare grondstoffen, gebouwen, bouwsteigers en eenheden in één renderlijst en sorteer op `groundY` (Painter's Algorithm), zodat eenheden achter bomen en forten langs lopen.
- Teken eerst grondschaduwen en aura's op de grondlaag, daarna de Y-gesorteerde 2.5D objecten, daarna projectielen/particles met additieve gloed, en tot slot een zachte, hoog- opgeloste Fog of War zonder grove 32px blokken.