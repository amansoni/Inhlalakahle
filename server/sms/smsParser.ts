export interface ParsedSmsResult {
  valid: boolean;
  formCode?: 'SCR' | 'FU' | 'REF';
  highRisk?: boolean;
  supervisorAlert?: string | null;
  record?: Record<string, unknown>;
  reply: string;
}

export function parseAndValidateSms(rawText: string, senderPhone: string): ParsedSmsResult {
  const cleaned = String(rawText || '').trim().toUpperCase().slice(0, 160);
  const parts = cleaned.split('#').map((p) => p.trim());
  const formCode = parts[0];

  if (formCode === 'SCR') {
    const clientCode = parts[1];
    if (!clientCode || !/^[A-Z0-9-]{2,16}$/.test(clientCode)) {
      return { valid: false, reply: 'ERR: Invalid client code. Use SCR#C104#012001000' };
    }
    const isGad7 = parts[2] === 'G';
    const scoreStr = isGad7 ? parts[3] : parts[2];
    const expectedLen = isGad7 ? 7 : 9;
    const re = isGad7 ? /^[0-3]{7}$/ : /^[0-3]{9}$/;
    if (!scoreStr || !re.test(scoreStr)) {
      return {
        valid: false,
        reply: `ERR: Send ${expectedLen} digits (0-3). Ex: SCR#C104#${isGad7 ? 'G#0110210' : '012001000'}`,
      };
    }
    const digits = scoreStr.split('').map(Number);
    const total = digits.reduce((a, b) => a + b, 0);
    const selfHarm = !isGad7 && digits[8] > 0;
    const highRisk = selfHarm || total >= 15;
    const instrument = isGad7 ? 'GAD7' : 'PHQ9';
    const supervisorAlert = highRisk
      ? `URGENT MH ALERT CHW:${senderPhone} CLIENT:${clientCode} ${instrument}:${total} SELFHARM:${selfHarm ? 'YES' : 'NO'}`.slice(0, 160)
      : null;

    return {
      valid: true,
      formCode: 'SCR',
      highRisk,
      supervisorAlert,
      record: {
        clientCode,
        instrument,
        digits,
        total,
        selfHarm,
        highRisk,
        senderPhone: String(senderPhone || '').slice(0, 24),
        ts: new Date().toISOString(),
      },
      reply: highRisk
        ? `SAVED ${clientCode} ${instrument}=${total}. HIGH RISK: Supervisor alerted. Refer today.`
        : `SAVED ${clientCode} ${instrument}=${total}. Follow-up in ${total >= 10 ? 7 : 14} days.`,
    };
  }

  if (formCode === 'FU') {
    const [, clientCode, outcome, daysRaw] = parts;
    const days = Number(daysRaw || 14);
    if (
      !clientCode ||
      !/^[A-Z0-9-]{2,16}$/.test(clientCode) ||
      !['OK', 'WORSE', 'MISSED'].includes(outcome) ||
      Number.isNaN(days) ||
      days < 1 ||
      days > 90
    ) {
      return { valid: false, reply: 'ERR: Use FU#CLIENT#OK|WORSE|MISSED#DAYS (1-90)' };
    }
    const nextUrgent = outcome === 'WORSE';
    return {
      valid: true,
      formCode: 'FU',
      highRisk: nextUrgent,
      supervisorAlert: nextUrgent
        ? `URGENT FU WORSE CHW:${senderPhone} CLIENT:${clientCode} REVIEW NEEDED`.slice(0, 160)
        : null,
      record: {
        clientCode,
        outcome,
        nextDays: days,
        senderPhone: String(senderPhone || '').slice(0, 24),
        ts: new Date().toISOString(),
      },
      reply: `SAVED FU ${clientCode} (${outcome}). Next check: ${days}d.`,
    };
  }

  if (formCode === 'REF') {
    const [, clientCode, facilityCode, status] = parts;
    if (
      !clientCode ||
      !/^[A-Z0-9-]{2,16}$/.test(clientCode) ||
      !facilityCode ||
      !/^[A-Z0-9-]{2,20}$/.test(facilityCode) ||
      !['NEW', 'ATT', 'MIS', 'CMP'].includes(status)
    ) {
      return { valid: false, reply: 'ERR: Use REF#CLIENT#FACILITY#NEW|ATT|MIS|CMP' };
    }
    return {
      valid: true,
      formCode: 'REF',
      record: {
        clientCode,
        facilityCode,
        status,
        senderPhone: String(senderPhone || '').slice(0, 24),
        ts: new Date().toISOString(),
      },
      reply: `SAVED REF ${clientCode} @ ${facilityCode}: ${status}.`,
    };
  }

  return {
    valid: false,
    reply: 'Unknown code. Use SCR#, FU#, or REF#.',
  };
}
