# SPEC_DNA_SYSTEM.md — Het CIV-48 Genetisch Systeem

## 1. String Formaat & Alfabet
- Formaat: `XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX`
  - 4 Chromosomen gescheiden door `:`.
  - Elk chromosoom bevat 4 Codons gescheiden door `.`.
  - Elk codon bestaat uit exact 3 tekens (48 genetische posities totaal).
- Kern-alfabet (8 basen, 97% kans):
  - `F` (Ferro): Pantser, melee-kracht, muur-HP, zware vormen, hogere Erts-focus.
  - `V` (Vita): HP-regeneratie, trainingsnelheid, organische vormen, hogere Biomassa-focus.
  - `A` (Aether): Wapenbereik, energieschade/splash, snellere tech/tijdperk-kosten, Aether-focus.
  - `K` (Kinetiek): Loopsnelheid, aanvalssnelheid, charge-bonus, spitse vormen.
  - `S` (Structuur): Gebouw-HP, torenbereik, formatie-aura, symmetrische vormen.
  - `X` (Chaos): Kritieke treffers, explosieve schade, asymmetrische stekelige vormen.
  - `O` (Oikos): Oogstsnelheid, draagcapaciteit van werkers, lagere eenheidskosten.
  - `N` (Nox): Zichtbereik (Line of Sight), camouflage bij stilstand, hinderlaag-schade.
- Katalysatoren (2 mutatoren, 3% kans totaal):
  - `!` (Overdrive): Verdubbelt het lokale codon-gewicht, maar geeft -15% op de tegenoverliggende defensie/economie-stat.
  - `?` (Anomalie): Kopieert tijdens parsing het dominante symbool van het naastgelegen codon + geeft +5% onvoorspelbare crit-kans.

## 2. Chromosoom-Domeinen & Positionele Tijdperk-Loci
- Chromosoom 1 (index 0..11): Morfologie, visueel palet, HP, regeneratie, loopsnelheid.
- Chromosoom 2 (index 12..23): Economie, oogst-ratio's, bouwsnelheid, populatie per huis.
- Chromosoom 3 (index 24..35): Krijgsleer, aanval, pantser, bereik, Fort Apex Unieke Eenheid.
- Chromosoom 4 (index 36..47): Tijdperk-doctrines, gebouw-aura's en NPC AI-persoonlijkheid.

Elk codon `[Pos0][Pos1][Pos2]` heeft tijdperk-afhankelijke activatie:
- `Pos0` (Dominant): Actief vanaf Tijdperk I (gewicht 3).
- `Pos1` (Modulator): Actief vanaf Tijdperk II (gewicht 2).
- `Pos2` (Latent): Slaapt in Tijdperk I & II; ontwaakt pas in Tijdperk III (50%) en Tijdperk IV (100%, gewicht 4).

## 3. Speciale Patroon-Mutaties
1. Homozygoot Triplet (`FFF`, `VVV`, `AAA`, `KKK`, `SSS`, `XXX`, `OOO`, `NNN`):
   - Ontgrendelt een speciale eigenschap voor de Apex Unieke Eenheid in het Fort (bijv. `KKK` = Blink/Sprint-Raider, `FFF` = Juggernaut met schade-reflectie, `AAA` = Kettingbliksem-Artillerie). Is er geen triplet, gebruik dan het hoogst scorende codon in Chromosoom 3.
2. Cross-Chromosoom Resonantie:
   - Zelfde symbool op dezelfde relatieve index `0..11` in Chromosoom 2 én Chromosoom 3 activeert een passieve synergie (max 2 actief per volk, bijv. `V+V` = Parasitaire Oogst: +4 Biomassa bij elke kill; `O+O` = Oorlogsbuit: +4 Erts bij gebouwschade; `S+S` = Huizen nabij torens krijgen +25% pantser).
3. Shannon-Entropie Cultuur-As ($H = -\sum p_i \log_2 p_i$):
   - $H > 2.65$: "Universeel Keizerrijk" (-12% Tijdperk-upgrade kosten, evenwichtige tech).
   - $H < 2.15$: "Extremistische Zwerm/Cultus" (+15% op hoogste stat, maar stenen muren kosten +40%).

## 4. Wiskundige Balans-Vangrails
1. Zero-Sum Z-Score Normalisatie over de 8 basis-vectoren per Tijdperk:
   - Bereken gemiddelde $\mu$ en standaardafwijking $\sigma$ van de gewogen symboolscores.
   - Multiplier $M_i = \text{clamp}(1 + 0.18 \cdot \frac{w_i - \mu}{\sigma + 0.001}, 0.70, 1.40)$.
2. Universeel 60/40 RTS Fundament (5 eenheidsklassen voor elk volk):
   - `worker`: Oogst & bouwt.
   - `vanguard` (Zware Infanterie): +50% bonus tegen `flanker`.
   - `flanker` (Snelle Cavalerie/Raider): +50% bonus tegen `ranged` en `siege`.
   - `ranged` (Afstand): Kite-voordeel en +35% bonus tegen `vanguard`.
   - `apex` (Unieke Fort-Eenheid + Belegeringsrol vanaf Tijdperk III): Sterk tegen gebouwen & gespecialiseerd door Chromosoom 3.
3. Lanchester Kostprijs-Demper:
   - Bereken per eenheid de ruwe PowerIndex = `(HP * DPS * SpeedFactor * RangeFactor)` ten opzichte van de standaard-baseline.
   - Schaal de grondstofkosten met `clamp(Math.pow(PowerIndex, 0.65), 0.80, 1.45)` zodat sterke mutaties eerlijk geprijsd zijn.
