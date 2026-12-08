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
