export type LangCode = 'en' | 'sw' | 'yo';
export type InstrumentCode = 'PHQ9' | 'GAD7';
export type SeverityLevel = 'MINIMAL' | 'MILD' | 'MODERATE' | 'MOD_SEVERE' | 'SEVERE';

export interface ScreeningQuestion {
  id: string;
  isRiskItem?: boolean;
  en: string;
  sw: string;
  yo: string;
}

export interface ScreeningEvaluation {
  total: number;
  severity: SeverityLevel;
  selfHarmFlag: boolean;
  highRisk: boolean;
}

export const PHQ9_COMMUNITY: ScreeningQuestion[] = [
  {
    id: 'phq1',
    en: 'Little interest or joy in doing daily work or activities?',
    sw: 'Kukosa hamu au furaha ya kufanya kazi za kila siku?',
    yo: 'Aini itara tabi ayo ninu ise tabi ohun ti o n se lojoojumo?',
  },
  {
    id: 'phq2',
    en: 'Feeling heavy-hearted, sad, or hopeless?',
    sw: 'Kujisikia mnyonge, mwenye huzuni, au kukata tamaa?',
    yo: 'Rilara ibanuje, okan wuwo, tabi aini ireti?',
  },
  {
    id: 'phq3',
    en: 'Trouble falling asleep, waking often, or sleeping too much?',
    sw: 'Shida ya kupata usingizi, kuamka mara kwa mara, au kulala sana?',
    yo: 'Isoro lati sun, jiji leralera, tabi sisun ju?',
  },
  {
    id: 'phq4',
    en: 'Feeling tired or having very little strength?',
    sw: 'Kujisikia mchovu au kukosa nguvu mwilini?',
    yo: 'Rilara rire tabi aini agbara ninu ara?',
  },
  {
    id: 'phq5',
    en: 'Poor appetite or eating much more than usual?',
    sw: 'Kukosa hamu ya kula au kula kupita kiasi?',
    yo: 'Aini ife ounje tabi jijeun ju ti tele lo?',
  },
  {
    id: 'phq6',
    en: 'Feeling bad about yourself or feeling you let your family down?',
    sw: 'Kujiona hufai au kuhisi umewaangusha familia yako?',
    yo: 'Rilara pe o ko dara to tabi pe o ti ja ebi re kule?',
  },
  {
    id: 'phq7',
    en: 'Trouble keeping your mind focused on tasks or listening?',
    sw: 'Shida ya kutuliza akili kwenye kazi au kusikiliza?',
    yo: 'Isoro lati fi okan si ise tabi tetisi oro?',
  },
  {
    id: 'phq8',
    en: 'Moving or speaking very slowly, or feeling too restless to sit still?',
    sw: 'Kutembea au kuongea polepole sana, au kuhangaika bila kutulia?',
    yo: 'Rin tabi soro lora pupo, tabi aini ifokanbale lati joko je?',
  },
  {
    id: 'phq9',
    isRiskItem: true,
    en: 'Thoughts that you would be better off dead or of hurting yourself?',
    sw: 'Mawazo kuwa ingekuwa bora kufa au kujiumiza mwenyewe?',
    yo: 'Ero pe o dara ki o ku tabi lati se ara re ni ibi?',
  },
];

export const GAD7_COMMUNITY: ScreeningQuestion[] = [
  {
    id: 'gad1',
    en: 'Feeling nervous, tense, or on edge?',
    sw: 'Kujisikia woga, wasiwasi, au kutotulia?',
    yo: 'Rilara iberu, aibale, tabi aini ifokanbale?',
  },
  {
    id: 'gad2',
    en: 'Not being able to stop or control worrying thoughts?',
    sw: 'Kushindwa kuzuia au kudhibiti mawazo ya wasiwasi?',
    yo: 'Aigbodo da aibale duro tabi sakoso ero re?',
  },
  {
    id: 'gad3',
    en: 'Worrying too much about many different things?',
    sw: 'Kuwa na wasiwasi mwingi kuhusu mambo mengi?',
    yo: 'Sise aibale pupo nipa opolopo nkan?',
  },
  {
    id: 'gad4',
    en: 'Trouble relaxing your body and mind?',
    sw: 'Shida ya kupumzisha mwili na akili?',
    yo: 'Isoro lati sinmi ara ati okan re?',
  },
  {
    id: 'gad5',
    en: 'Being so restless it is hard to sit still?',
    sw: 'Kutotulia kiasi cha kushindwa kukaa mahali pamoja?',
    yo: 'Aini ifokanbale ti o soro lati joko sibi kan?',
  },
  {
    id: 'gad6',
    en: 'Becoming easily annoyed or quick to anger?',
    sw: 'Kukasirika haraka au kukereka kirahisi?',
    yo: 'Binu kiakia tabi rilara ibinu lori ohun kekere?',
  },
  {
    id: 'gad7',
    en: 'Feeling afraid as if something bad might happen?',
    sw: 'Kuhisi hofu kana kwamba jambo baya litatokea?',
    yo: 'Rilara iberu bi enipe ohun buburu fe sele?',
  },
];

export function evaluateScreening(instrument: InstrumentCode, answers: number[]): ScreeningEvaluation {
  const total = answers.reduce((sum, v) => sum + Number(v || 0), 0);
  const selfHarmFlag = instrument === 'PHQ9' && Number(answers[8] || 0) > 0;
  let severity: SeverityLevel = 'MINIMAL';

  if (instrument === 'PHQ9') {
    if (total >= 20) severity = 'SEVERE';
    else if (total >= 15) severity = 'MOD_SEVERE';
    else if (total >= 10) severity = 'MODERATE';
    else if (total >= 5) severity = 'MILD';
  } else {
    if (total >= 15) severity = 'SEVERE';
    else if (total >= 10) severity = 'MODERATE';
    else if (total >= 5) severity = 'MILD';
  }

  const highRisk = selfHarmFlag || total >= 15;
  return { total, severity, selfHarmFlag, highRisk };
}
