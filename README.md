# J.A.R.V.I.S.

Osobný hlasový asistent poháňaný **Google Gemini (bezplatný plán)**, s odovzdávaním náročných úloh do aplikácie **Claude**. Funguje v mobile (Android, Chrome) aj na PC.
Rozumie po slovensky aj po anglicky.

## Čo vie

- rozprávať sa hlasom alebo písaním (Gemini, zadarmo),
- vyhľadávať aktuálne informácie na webe (Google),
- **poslať úlohu Claudovi**: otvorí Clauda s pripraveným zadaním (v rámci tvojho predplatného),
- čítať a pridávať udalosti v **Google Kalendári**,
- nastavovať **pripomienky**, ktoré ti v telefóne pípnu cez Google Kalendár,
- spravovať **úlohy** (Google Tasks),
- vytvárať **Word, PowerPoint a Excel** súbory na stiahnutie,
- vytvárať **GitHub repozitáre** a zapisovať do nich súbory.

## Spustenie (GitHub Pages)

1. V repozitári choď do **Settings → Pages**.
2. V časti *Build and deployment* nastav **Source: Deploy from a branch**, **Branch: `main`** a priečinok **`/ (root)`**. Potom daj **Save**.
3. O 1–2 minúty bude Jarvis bežať na adrese `https://palipobeha.github.io/JARVIS/`.

> GitHub Pages je zadarmo len pre **verejné** (public) repozitáre. Kľúče v kóde nie sú, ukladajú sa iba v tvojom zariadení.

## Nastavenie v aplikácii (⚙️)

| Pole | Kde ho získaš |
|---|---|
| Gemini API kľúč | aistudio.google.com → Get API key → Create API key (zadarmo, bez karty) |
| Google Client ID | console.cloud.google.com → Credentials → OAuth client ID (Web application). Do *Authorized JavaScript origins* zadaj `https://palipobeha.github.io`. |
| GitHub token | github.com → Settings → Developer settings → Fine-grained token (Administration + Contents: Read and write) |

V Google Cloud musia byť zapnuté **Google Calendar API** a **Google Tasks API**. Na *OAuth consent screen* (alebo v časti *Audience*) pridaj svoj Gmail medzi **Test users**.

## Bezplatný plán Gemini

- Platíš 0 € – bez zadanej karty ti nič nemôžu strhnúť.
- Počet otázok za minútu a za deň je obmedzený. Keď ho minieš, Jarvis to oznámi a funguje znova neskôr.
- Google môže bezplatné konverzácie použiť na zlepšovanie AI – nehovor Jarvisovi heslá ani citlivé údaje.
- Model vyberieš v nastaveniach (zoznam sa načíta podľa tvojho kľúča).

## Na mobile (Redmi)

1. Otvor adresu v **Chrome** a povoľ mikrofón.
2. Daj **⋮ → Pridať na plochu / Inštalovať aplikáciu**.
3. Ťukni na svietiaci kruh a hovor. Tlačidlom **SK/EN** prepínaš jazyk rozpoznávania reči.
4. Ak Jarvis nehovorí po slovensky, doinštaluj slovenský hlas v *Nastavenia → Ďalšie nastavenia → Jazyky a vstup → Prevod textu na reč → Google → Inštalovať hlasové dáta → Slovenčina*.

## Vývoj

```bash
npm install
npm run build   # zostaví dist/
```

Zdrojový kód je v `src/`. Výsledok zostavenia (`dist/`) je súčasťou repozitára, aby ho GitHub Pages vedel priamo zobraziť.
