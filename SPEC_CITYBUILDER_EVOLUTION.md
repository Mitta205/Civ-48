# SPEC_CITYBUILDER_EVOLUTION.md — CIV-48: Genetische RTS Citybuilder (Anno-Evolutie)

## 1. Kernfilosofie & Pacing
- CIV-48 verschuift van een snelle combat-skirmish naar een **Lange-Termijn RTS Citybuilder** (geïnspireerd op Anno & Civilization) waarin stadsopbouw, grondstofverwerking, DNA-onderzoek, marktprijzen en diplomatie centraal staan, en oorlog een strategische optie of grensconflict is.
- Kaartgrootte: `120x120` tiles met vruchtbare valleien, bosgebieden, steengroeven, metaaladers, Aether-bronnen en natuurlijke doorwaadbare handelskorridors.
- Spelsnelheid: Ondersteun `0x` (Pauze — bouwen en plannen blijft mogelijk!), `1x`, `2x` en `4x` simulatiesnelheid.

## 2. Typografie & Anti-Slop UI Regels
- VERWIJDER `Cinzel`. Gebruik Google Fonts:
  - Display & Koppen: `Space Grotesk` (600/700, strak architecturaal, geen fantasy-serifs).
  - UI & Body: `Plus Jakarta Sans` (400/500/600/700, maximaal leesbaar op 11-13px).
  - Getallen, Prijzen & DNA: `JetBrains Mono` met `tabular-nums`.
- Hoog contrast: primaire tekst `#F3F4F6`, secundaire tekst `#B8C0CC`, accenten in helder koper/amber `#E5B869` op diep leisteen-obsidiaan `#0B0E14`.
- CSS-regel voor Tailwind v4: Plaats ALLE `.rts-*` paneelklassen binnen `@layer components { ... }` en zet NOOIT een ongeconditioneerde `position: relative` die Tailwind's `absolute` of `fixed` overschrijft.

## 3. De 5 Historische Tijdperken (100% verweven met DNA-stijl)
Breid `AgeTier` uit naar `1 | 2 | 3 | 4 | 5`:
1. **Tijdperk I — Steentijd (`Pos0` 100%):** Vuursteen, natuursteen, riet/hout, kampvuur-kern, huiden/chitine, stenen werktuigen, modderpaden.
2. **Tijdperk II — Bronstijd & Oudheid (`Pos1` 50%):** Gehouwen steen, brons, vroege zuilen/houten vakwerk, dorpsschool, eerste smederijen, grindwegen.
3. **Tijdperk III — Middeleeuwen & Gildetijd (`Pos1` 100%):** Metselwerk, gildehuizen, wind-/watermolens, marktkramen, academie, kasseienwegen.
4. **Tijdperk IV — Industriële Revolutie (`Pos2` 50% ontwaakt):** Baksteen & gietijzer, tandwielen, rokende schoorstenen of bio-ketels (afhankelijk van DNA), fabrieken, zware karavanen.
5. **Tijdperk V — Moderne & Biogenetische Tijd (`Pos2` 100% ontwaakt):** Glas, composietstaal, moderne onderzoeksinstituten, geautomatiseerde raffinaderijen en DNA-specifieke hightech (bijv. groene solarpunk-koepels bij `V`, strakke kristal-reactoren bij `A`, zware industriële arcologieën bij `F`/`S`).

## 4. Mankracht- & Gebouw-Textures uit DNA (`spriteBaker.ts`)
- Genereer deterministische 2D micro-patronen (`CanvasPattern`) uit Chromosoom 1 voor kleding, schilden, daken en muren:
  - `F`: Gehamerd metaal & klinknagel-platen | `V`: Organische bladnerven/schubben | `A`: Gloeiende geometrische ley-circuits | `K`: Gestroomlijnde chevron-strepen | `S`: Symmetrisch metsel-/gilde-patroon | `X`: Asymmetrische oorlogsstrepen & obsidiaan-splinters | `O`: Koopmansruiten & koperaccenten | `N`: Gelaagde schaduw-mantels.
- Mankrachten (Burgers/Werkers & Soldaten) tonen een duidelijk menselijk/humanoïde 2.5D silhouet (hoofd/hoofddeksel passend bij tijdperk + DNA, getextureerde romp, bewegende armen/benen, zichtbaar tijdperk-gereedschap en zichtbare gedragen goederen).

## 5. Grondstoffen & Anno-Productieketens (8 Goederen + 2 Macro-stromen)
- **Ruwe Grondstoffen (uit de wereld / boerderijen):**
  1. `food` (Voedsel — van bessen/jacht in T1 naar Boerderijen; voedt inwoners).
  2. `timber` (Hout / Biomassa — uit bossen / Boswachterij).
  3. `stone` (Steen — uit steengroeven; voor wegen, funderingen en muren).
  4. `ore` (Metaalerts — uit ertsaders / Mijnen).
  5. `aether` (Ruwe Aether / Energiebron — voor geavanceerde verwerking & moderne gebouwen).
- **Verwerkte Goederen (gemaakt in gespecialiseerde verwerkingsgebouwen):**
  6. `materials` (Bouwmaterialen & Gereedschap: Zagerij/Werkplaats verwerkt `timber + stone` of `timber + ore` -> `materials`; vereist voor T2+ gebouwen).
  7. `alloys` (Staal & Precisie-Onderdelen: Smelterij/Fabriek verwerkt `ore + timber/aether` -> `alloys`; vereist voor T3–T5 industrie, upgrades & elite-eenheden).
  8. `consumerGoods` (Welvaarts- & Cultuurgoederen: Ambachtshuis/Atelier verwerkt `food + timber/aether` -> `consumerGoods`; verhoogt burgertevredenheid, huis-niveau en belasting).
- **Macro-Meters:**
  - `gold` (Dukaten / Credits — uit burgerbelasting en handel; gebruikt voor markt-handel, gebouw-onderhoud en diplomatie).
  - `knowledge` (Onderzoek — gegenereerd door Scholen/Academies per nabij woonhuis; gebruikt voor de DNA-Tech-Tree).

## 6. Gespecialiseerde Gebouwen, Upgrades & "Manier van Doen"
- Bouwcategorieën:
  - *Burgerij:* `nexus` (Stadhuis), `house` (Woonkwartier Tier 1–3), `road` (Weg), `monument` (DNA-Wereldwonder, T5).
  - *Industrie:* `farm` (Voedsel), `lumberCamp` (Hout), `quarryMine` (Steen/Erts), `workshop` (verwerkt naar `materials`), `foundry` (verwerkt naar `alloys`), `artisan` (verwerkt naar `consumerGoods`).
  - *Wetenschap & Handel:* `school` (School -> Academie -> Onderzoeksinstituut), `market` (Marktplaats & Karavaandepot).
  - *Defensie:* `barracks`, `tower`, `fort`.
- Elk kerngebouw heeft **Level 1 -> Level 2/3 upgrade** én een **Specialisatie-Modus (Keuze A vs. Keuze B)** die de speelstijl stuurt (bijv. School: *Volksonderwijs* voor hogere burgertevredenheid vs. *Genetisch Lab* voor +40% `knowledge`; Fabriek: *Duurzaam Ambacht* met minder grondstofverbruik vs. *Massaproductie* met hogere output maar lokale vervuiling).

## 7. DNA-Verbonden Tech-Tree met Balans-Garantie
- Alle 16 codons van het volk vormen een **5-Tijdperken Tech-Tree** (3–4 unieke techs per tijdperk), onderzocht met `knowledge` uit Scholen.
- Elke tech wordt deterministisch gegenereerd uit het codon `[Pos0][Pos1][Pos2]` (naam, beschrijving en effect afgeleid van de basen in dat codon).
- **Zero-Sum Balans-Garantie:** Elke codon-tech biedt een **Keuze-Dilemma (Pad A: Pos0-focus vs. Pad B: Pos1/Pos2-focus)** met een strikt genormaliseerd effectbudget (bijv. +18% efficiëntie in het codon-domein, of +28% met een gekoppelde -10% trade-off elders). Geen enkel DNA krijgt gratis ongecapte stats.

## 8. Dynamische Marktprijzen, Diplomatiek & Semi-Automatische Handel
- **Markt & Schaarste:** Elke grondstof heeft een live prijs in `gold` op basis van tijdperk-vraag en wereldwijde schaarste op de kaart (`clamp(vraag / aanbod, 0.45, 2.80)`).
- **DNA-Diplomatiek:** Relatie `[-100..+100]` tussen alle volkeren, gestuurd door DNA-verwantschap, Chromosoom-4 temperament (bijv. `O` houdt van handel, `V` haat grensvervuiling, `S` waardeert stabiele grenzen, `K`/`X` eist respect voor kracht) en acties van de speler (Geschenk, Handelsverdrag, Wetenschapsverdrag, Niet-Aanvalsverdrag, Embargo, Oorlog).
- **Semi-Automatische Handel:** Bij een Handelsverdrag (`relatie >= 25`) en gebouwde `market` kan de speler per goed een **Auto-Export boven X** en **Auto-Import onder Y** instellen; fysieke handelskaravanen/vrachtwagens rijden over het wegennetwerk tussen beide Marktplaatsen en rekenen af tegen de actuele marktprijs.