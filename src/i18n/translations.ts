import type { LangCode } from '../data/screeningInstruments.ts';

export const LANGUAGES: Array<{ code: LangCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'sw', label: 'Kiswahili' },
  { code: 'yo', label: 'Yoruba' },
];

export interface UiStrings {
  appTitle: string;
  offline: string;
  online: string;
  pendingUploads: string;
  queuedSms: string;
  syncNow: string;
  audioOff: string;
  audioOn: string;
  playAudio: string;
  stopAudio: string;
  chwCodeLabel: string;
  cloudSignIn: string;
  cloudSignOut: string;
  cloudLocalOnly: string;
  installApp: string;
  tabs: {
    screen: string;
    households: string;
    tasks: string;
    referrals: string;
    sms: string;
    supervisor: string;
    specialist: string;
    admin: string;
  };
  clientCode: string;
  ageBand: string;
  phoneOptional: string;
  instrument: string;
  saveScreening: string;
  savedLocallyMsg: string;
  highRiskBanner: string;
  sendSmsNow: string;
  riskAlerts: string;
  overdueVisits: string;
  pendingFollowups: string;
  markDone: string;
  addReferral: string;
  facility: string;
  urgency: string;
  reasonCode: string;
  saveReferral: string;
  status: string;
  noItems: string;
}

export const UI_TEXT: Record<LangCode, UiStrings> = {
  en: {
    appTitle: 'Inhlalakahle',
    offline: 'OFFLINE',
    online: 'ONLINE',
    pendingUploads: 'Pending uploads',
    queuedSms: 'Queued SMS alerts',
    syncNow: 'Sync Now',
    audioOff: 'Offline Audio: OFF',
    audioOn: 'Offline Audio: ON',
    playAudio: 'Play Audio',
    stopAudio: 'Stop',
    chwCodeLabel: 'CHW ID',
    cloudSignIn: 'Cloud Sync Sign-In',
    cloudSignOut: 'Sign Out',
    cloudLocalOnly: 'Local Offline Mode',
    installApp: 'Install App',
    tabs: {
      screen: '1. Screen',
      households: 'Households',
      tasks: 'Tasks',
      referrals: 'Referrals',
      sms: 'SMS / USSD',
      supervisor: 'Supervisor',
      specialist: 'Specialist',
      admin: 'District Admin',
    },
    clientCode: 'Client Code (no full name)',
    ageBand: 'Age Band',
    phoneOptional: 'Phone (optional, local SMS reminder only)',
    instrument: 'Screening Tool',
    saveScreening: 'Save Screening Offline',
    savedLocallyMsg: 'Saved offline locally. Added to upload batch.',
    highRiskBanner: 'URGENT RISK ALERT: Suicidal thoughts or severe distress reported. Supervisor SMS alert queued.',
    sendSmsNow: 'Send via Phone SMS App (No Data)',
    riskAlerts: 'Risk Alerts',
    overdueVisits: 'Overdue Visits',
    pendingFollowups: 'Pending Follow-ups',
    markDone: 'Done',
    addReferral: 'Record Referral Offline',
    facility: 'Clinic / Specialist',
    urgency: 'Urgency',
    reasonCode: 'Reason Code',
    saveReferral: 'Save Referral',
    status: 'Status',
    noItems: 'None recorded.',
  },
  sw: {
    appTitle: 'Inhlalakahle',
    offline: 'NJE YA MTANDAO',
    online: 'MTANDAONI',
    pendingUploads: 'Rekodi zinasubiri',
    queuedSms: 'SMS za dharura',
    syncNow: 'Tuma Sasa',
    audioOff: 'Sauti: ZIMA',
    audioOn: 'Sauti: WASHA',
    playAudio: 'Sikiliza',
    stopAudio: 'Simamisha',
    chwCodeLabel: 'Namba ya CHW',
    cloudSignIn: 'Ingia Cloud Sync',
    cloudSignOut: 'Toka',
    cloudLocalOnly: 'Hali ya Offline',
    installApp: 'Sakinisha App',
    tabs: {
      screen: '1. Pima',
      households: 'Kaya',
      tasks: 'Kazi',
      referrals: 'Rufaa',
      sms: 'SMS / USSD',
      supervisor: 'Msimamizi',
      specialist: 'Mtaalamu',
      admin: 'Meneja',
    },
    clientCode: 'Namba ya Mteja (bila jina)',
    ageBand: 'Umri',
    phoneOptional: 'Simu (hiari, kwa SMS)',
    instrument: 'Chombo cha Kupima',
    saveScreening: 'Hifadhi Kipimo (Offline)',
    savedLocallyMsg: 'Imehifadhiwa kwenye simu. Inasubiri kutumwa.',
    highRiskBanner: 'TAHADHARI YA HARAKA: Mawazo ya kujidhuru au msongo mkali. SMS kwa msimamizi imepangwa.',
    sendSmsNow: 'Tuma SMS Moja kwa Moja (Bila Data)',
    riskAlerts: 'Tahadhari za Hatari',
    overdueVisits: 'Ziara Zilizochelewa',
    pendingFollowups: 'Ufuatiliaji Unaosubiri',
    markDone: 'Imekamilika',
    addReferral: 'Rekodi Rufaa (Offline)',
    facility: 'Kliniki / Mtaalamu',
    urgency: 'Uharaka',
    reasonCode: 'Sababu',
    saveReferral: 'Hifadhi Rufaa',
    status: 'Hali',
    noItems: 'Hakuna rekodi.',
  },
  yo: {
    appTitle: 'Inhlalakahle',
    offline: 'KO SI INTANETI',
    online: 'INTANETI WA',
    pendingUploads: 'N duro lati firanse',
    queuedSms: 'SMS pajawiri',
    syncNow: 'Firanse Bayi',
    audioOff: 'Ohun: PA',
    audioOn: 'Ohun: TAN',
    playAudio: 'Gbo Ohun',
    stopAudio: 'Duro',
    chwCodeLabel: 'Koodu CHW',
    cloudSignIn: 'Wole Cloud Sync',
    cloudSignOut: 'Jade',
    cloudLocalOnly: 'Ipo Offline',
    installApp: 'Fi App Sori Ero',
    tabs: {
      screen: '1. Ayewo',
      households: 'Idile',
      tasks: 'Ise',
      referrals: 'Itokasi',
      sms: 'SMS / USSD',
      supervisor: 'Oga',
      specialist: 'Onimoran',
      admin: 'Alakoso',
    },
    clientCode: 'Koodu Onibara (laisi oruko)',
    ageBand: 'Ojo ori',
    phoneOptional: 'Foonu (asayan fun SMS)',
    instrument: 'Ohun elo Ayewo',
    saveScreening: 'Fipamo Ayewo (Offline)',
    savedLocallyMsg: 'Ti fipamo sori foonu. O wa ni ila ifiranse.',
    highRiskBanner: 'IKILO PAJAWIRI: Ewu nla tabi ero lati se ara re ni ibi. SMS si olori ti wa ni ila.',
    sendSmsNow: 'Fi SMS Ranse Bayi (Laisi Data)',
    riskAlerts: 'Ikilo Ewu',
    overdueVisits: 'Ibewo Ti o Koja Akoko',
    pendingFollowups: 'Atele Ti o Wa ni Ila',
    markDone: 'Ti Pari',
    addReferral: 'Ko Itokasi (Offline)',
    facility: 'Ile-iwosan / Onimoran',
    urgency: 'Pajawiri',
    reasonCode: 'Idi',
    saveReferral: 'Fipamo Itokasi',
    status: 'Ipo',
    noItems: 'Ko si igbasile.',
  },
};

export const RESPONSE_OPTIONS: Record<LangCode, string[]> = {
  en: ['0: Not at all', '1: Few days', '2: More than half', '3: Nearly every day'],
  sw: ['0: Hapana kabisa', '1: Siku chache', '2: Zaidi ya nusu', '3: Karibu kila siku'],
  yo: ['0: Rara', '1: Ojo die', '2: Ju idaji lo', '3: Fere to gbogbo ojo'],
};
