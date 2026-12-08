// All user-facing text lives here, so an English option can be added later.
export const sv = {
  appName: 'Vanor',

  tabs: {
    routines: 'Rutiner',
    trackers: 'Loggar',
    overview: 'Översikt',
    settings: 'Inställningar',
  },
  nav: { aria: 'Huvudmeny' },

  header: {
    today: 'Idag',
    edit: 'Redigera',
    done: 'Klart',
    addRoutine: 'Lägg till vana',
    addTracker: 'Ny tracker',
    weekAria: 'Välj dag',
  },

  empty: {
    routinesTitle: 'Inga rutiner än',
    routinesBody:
      'Rutiner är vanor du planerar, till exempel att ta medicin eller gå en promenad. Välj vilka dagar och tider, och bocka av dem här. Tryck på + för att lägga till en.',
    trackersTitle: 'Inga trackers än',
    trackersBody:
      'Trackers loggar saker när de händer, som blöjbyten eller amningar. Tryck på + för att lägga till en.',
    overviewTitle: 'Inget att visa än',
    overviewBody:
      'Här ser du historik och statistik för dina rutiner och trackers. Lägg till en rutin eller tracker med + under Rutiner eller Loggar.',
  },

  comingSoon: 'Att lägga till kommer i nästa version.',
  overviewSoon: 'Statistiken kommer i en senare version.',

  routines: {
    everyDay: 'Varje dag',
    weekdays: 'Vardagar',
    weekends: 'Helger',
    shortDays: ['mån', 'tis', 'ons', 'tor', 'fre', 'lör', 'sön'],
    longDays: ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag'],
    progress: (done: number, total: number) => `${done} av ${total} klara`,
    countOf: (c: number, t: number, today: boolean) => `${c} av ${t}${today ? ' idag' : ''}`,
    streak: (n: number) => `${n} i rad`,
    nothingPlanned: 'Inget planerat den här dagen.',
    allDone: 'Allt klart för den här dagen',
    doneSection: 'Klara',
    show: 'Visa',
    hide: 'Dölj',
    notPlanned: 'Inte planerade den här dagen',
    paused: 'Pausad',
    ariaDone: (name: string) => `${name}, klar. Tryck för att ångra`,
    ariaNotDone: (name: string) => `${name}, inte klar. Tryck för att bocka av`,
    ariaMulti: (name: string, c: number, t: number, done: boolean) =>
      `${name}, ${c} av ${t} klara${done ? '' : '. Tryck för att lägga till en'}`,
    ariaUndoLast: (name: string) => `${name}, klar. Tryck för att ångra den senaste`,
    ariaChip: (time: string, on: boolean) => `${time}, ${on ? 'klar. Tryck för att ångra' : 'inte klar. Tryck för att bocka av'}`,
    ariaChips: (name: string) => `Tider för ${name}`,
    ariaMinus: (name: string) => `Ta bort en från ${name}`,
    ariaEdit: (name: string) => `Redigera ${name}`,
  },

  sheet: {
    newRoutine: 'Ny vana',
    editRoutine: 'Redigera vana',
    cancel: 'Avbryt',
    name: 'Namn',
    namePlaceholder: 't.ex. Stretcha 10 minuter',
    repeatOn: 'Upprepa',
    timesPerDay: 'Gånger per dag',
    targetHintOne: 'En gång räcker',
    targetHintMany: (n: number) => `Räknas som klar efter ${n}`,
    fewer: 'Färre gånger per dag',
    more: 'Fler gånger per dag',
    setTime: 'Ange en tid',
    setTimes: 'Ange tider',
    optional: 'Valfritt',
    time: 'Tid',
    overridesTitle: 'Andra tider vissa dagar',
    overridesHint: 'Gäller de valda dagarna i stället för tiderna ovan.',
    addOverride: 'Lägg till undantag',
    removeOverride: 'Ta bort undantag',
    overrideDays: (n: number) => `Dagar för undantag ${n}`,
    pause: 'Pausa vanan',
    pauseHint: 'Pausade dagar räknas inte som missade och bryter inte din svit.',
    addRoutine: 'Lägg till vana',
    saveChanges: 'Spara ändringar',
    deleteRoutine: 'Ta bort vana',
    confirmDelete: 'Tryck igen för att ta bort',
  },

  settings: {
    appearance: 'Utseende',
    themeSystem: 'System',
    themeLight: 'Ljust',
    themeDark: 'Mörkt',
    themeHint: 'System följer iPhonens ljusa eller mörka läge.',
    data: 'Data',
    dataLocal:
      'Allt du lägger in sparas bara på den här telefonen. Säkerhetskopiering och export kommer i en senare version.',
    storagePersisted: 'Lagringen är skyddad mot automatisk rensning.',
    storageNotPersisted: 'Webbläsaren kan rensa lagringen om telefonen får ont om utrymme.',
    sync: 'Synk och delning',
    syncOff: 'Synk: av (inte konfigurerad än)',
  },
} as const;
