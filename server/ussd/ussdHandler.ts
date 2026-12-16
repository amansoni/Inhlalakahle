import { parseAndValidateSms } from '../sms/smsParser.ts';

export interface UssdStore {
  screenings: Map<string, Record<string, unknown>>;
  tasks: Map<string, Record<string, unknown>>;
  referrals: Map<string, Record<string, unknown>>;
  callbacks: Array<{ phoneNumber: string; urgent: boolean; ts: string }>;
  smsOptIns: Map<string, string>;
}

export async function handleUssdRequest(
  params: { sessionId?: string; phoneNumber?: string; text?: string },
  store: UssdStore,
  dispatchSupervisorSms: (to: string, message: string) => Promise<unknown>
): Promise<string> {
  const phoneNumber = String(params.phoneNumber || 'UNKNOWN').slice(0, 24);
  const rawText = String(params.text || '').slice(0, 120);
  const steps = rawText === '' ? [] : rawText.split('*');

  if (steps.length === 0) {
    return 'CON UbuntuMind Health\n1. Self-care tips\n2. Request CHW callback\n3. SMS reminders\n4. CHW menu';
  }

  const rootChoice = steps[0];

  if (rootChoice === '1') {
    if (steps.length === 1) {
      return 'CON Self-Care:\n1. Slow breathing\n2. Better sleep\n3. Stress & worry\n4. Talk to someone';
    }
    const tips: Record<string, string> = {
      '1': 'END Breathe in 4s, hold 2s, out 6s. Repeat 5 times. You are not alone.',
      '2': 'END Keep a steady sleep time. Limit caffeine late. Rest in a quiet space.',
      '3': 'END Take 1 small step today. Talk to a trusted family member or CHW.',
      '4': 'END Dial *384*200# option 2 for a CHW callback or visit your nearest clinic.',
    };
    return tips[steps[1]] || 'END Invalid choice.';
  }

  if (rootChoice === '2') {
    if (steps.length === 1) {
      return 'CON Callback needed?\n1. Routine (48h)\n2. Urgent crisis (today)';
    }
    if (!['1', '2'].includes(steps[1])) {
      return 'END Invalid choice.';
    }
    const urgent = steps[1] === '2';
    store.callbacks.push({ phoneNumber, urgent, ts: new Date().toISOString() });
    if (urgent) {
      const supervisor = process.env.SUPERVISOR_PHONE || '+254700000999';
      await dispatchSupervisorSms(supervisor, `URGENT USSD CALLBACK REQUEST FROM ${phoneNumber}`.slice(0, 160));
      return 'END Urgent alert sent. Go to the nearest clinic or call a trusted person now.';
    }
    return 'END Request saved. A CHW will contact you within 48 hours.';
  }

  if (rootChoice === '3') {
    if (steps.length === 1) {
      return 'CON Weekly SMS tips:\n1. English\n2. Kiswahili\n3. Yoruba\n0. Opt out';
    }
    const langMap: Record<string, string> = { '1': 'en', '2': 'sw', '3': 'yo' };
    if (steps[1] === '0') {
      store.smsOptIns.delete(phoneNumber);
      return 'END Opted out of SMS reminders.';
    }
    if (langMap[steps[1]]) {
      store.smsOptIns.set(phoneNumber, langMap[steps[1]]);
      return `END Subscribed to weekly SMS (${langMap[steps[1]].toUpperCase()}).`;
    }
    return 'END Invalid choice.';
  }

  if (rootChoice === '4') {
    if (steps.length === 1) {
      return 'CON CHW Menu:\n1. PHQ-9 Screen\n2. Follow-up\n3. Referral';
    }
    if (steps[1] === '1') {
      if (steps.length === 2) return 'CON Enter Client Code (e.g. C104):';
      if (steps.length === 3) return 'CON Enter 9 PHQ-9 digits (0-3):';
      const res = parseAndValidateSms(`SCR#${steps[2]}#${steps[3]}`, phoneNumber);
      if (res.valid && res.record) {
        store.screenings.set(`USSD-${Date.now()}`, res.record);
        if (res.highRisk && res.supervisorAlert) {
          await dispatchSupervisorSms(process.env.SUPERVISOR_PHONE || '+254700000999', res.supervisorAlert);
        }
      }
      return `END ${res.reply}`;
    }
    if (steps[1] === '2') {
      if (steps.length === 2) return 'CON Enter Client Code:';
      if (steps.length === 3) return 'CON Outcome: 1.OK 2.WORSE 3.MISSED';
      const map: Record<string, string> = { '1': 'OK', '2': 'WORSE', '3': 'MISSED' };
      const res = parseAndValidateSms(`FU#${steps[2]}#${map[steps[3]] || 'OK'}#14`, phoneNumber);
      if (res.valid && res.record) {
        store.tasks.set(`USSD-FU-${Date.now()}`, res.record);
        if (res.highRisk && res.supervisorAlert) {
          await dispatchSupervisorSms(process.env.SUPERVISOR_PHONE || '+254700000999', res.supervisorAlert);
        }
      }
      return `END ${res.reply}`;
    }
    if (steps[1] === '3') {
      if (steps.length === 2) return 'CON Enter Client Code:';
      if (steps.length === 3) return 'CON Facility Code (e.g. HC01):';
      if (steps.length === 4) return 'CON Status: 1.NEW 2.ATT 3.MIS 4.CMP';
      const stMap: Record<string, string> = { '1': 'NEW', '2': 'ATT', '3': 'MIS', '4': 'CMP' };
      const res = parseAndValidateSms(`REF#${steps[2]}#${steps[3]}#${stMap[steps[4]] || 'NEW'}`, phoneNumber);
      if (res.valid && res.record) {
        store.referrals.set(`USSD-REF-${Date.now()}`, res.record);
      }
      return `END ${res.reply}`;
    }
  }

  return 'END Invalid USSD selection.';
}
