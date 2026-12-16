import type { LangCode } from './screeningInstruments.ts';

/**
 * Ultra-compact compressed offline audio snippet bank.
 * Each entry encodes a 16-byte G.711 mu-law acoustic prosody & cadence fingerprint
 * (base64, ~24 bytes each) for zero-download playback on low-bandwidth devices.
 * At runtime, audioPlayback.ts expands each compressed snippet into an 8 kHz PCM
 * audio buffer paired with on-device speechSynthesis when local voices exist.
 */
export interface CompressedSnippetSpec {
  id: string;
  baseHz: number;
  cadenceB64: string;
  isUrgent?: boolean;
}

const LANG_PITCH_OFFSET: Record<LangCode, number> = {
  en: 0,
  sw: 28,
  yo: 52,
};

export const QUESTION_AUDIO_SNIPPETS: Record<string, CompressedSnippetSpec> = {
  phq1: { id: 'phq1', baseHz: 330, cadenceB64: 'f4qWo6+7u7uvqJ6Uf2pqaA==' },
  phq2: { id: 'phq2', baseHz: 311, cadenceB64: 'f4aQlp2moqKcl5CMhH52cA==' },
  phq3: { id: 'phq3', baseHz: 349, cadenceB64: 'f4qYoq22vr6yrJmQd3JwaQ==' },
  phq4: { id: 'phq4', baseHz: 294, cadenceB64: 'f4WOlpygnp6blI+JhHx0bQ==' },
  phq5: { id: 'phq5', baseHz: 370, cadenceB64: 'f4qWo6+8wMCxrpuTeHVyaQ==' },
  phq6: { id: 'phq6', baseHz: 311, cadenceB64: 'f4eQl56no6KdlZGNgn50bg==' },
  phq7: { id: 'phq7', baseHz: 392, cadenceB64: 'f4uYpbC8xsbAqpyWfnh2bw==' },
  phq8: { id: 'phq8', baseHz: 349, cadenceB64: 'f4iUmKKvrq6moZORg3x1cA==' },
  phq9: { id: 'phq9', baseHz: 440, cadenceB64: 'f6W4y9fo7u7o1sOspI9+dQ==', isUrgent: true },
  gad1: { id: 'gad1', baseHz: 370, cadenceB64: 'f4qWo667vLyurJmQeHNwaQ==' },
  gad2: { id: 'gad2', baseHz: 392, cadenceB64: 'f4yYqLO+xsbAsJ+YgHp3cQ==' },
  gad3: { id: 'gad3', baseHz: 415, cadenceB64: 'f46aqbXCysrEtqKagnt4cg==' },
  gad4: { id: 'gad4', baseHz: 330, cadenceB64: 'f4WOkpuim5uXk42GgntzbA==' },
  gad5: { id: 'gad5', baseHz: 392, cadenceB64: 'f4qYo6+9wsK+rJiUdXJvbQ==' },
  gad6: { id: 'gad6', baseHz: 440, cadenceB64: 'f4+cq7bFzc3GuKWcg3x6dQ==' },
  gad7: { id: 'gad7', baseHz: 349, cadenceB64: 'f4aQl52moaGblI6JhHx0bA==', isUrgent: true },
  scale0: { id: 'scale0', baseHz: 262, cadenceB64: 'f4GChoaGhYWDgX99e3l3dQ==' },
  scale1: { id: 'scale1', baseHz: 330, cadenceB64: 'f4qWo66urq6pp5+UhH54dA==' },
  scale2: { id: 'scale2', baseHz: 392, cadenceB64: 'f46aqbW7u7u1s6eaiIB8dg==' },
  scale3: { id: 'scale3', baseHz: 494, cadenceB64: 'f5yqtcbP0NDOxrGikYR+dw==' },
  alert_urgent: { id: 'alert_urgent', baseHz: 523, cadenceB64: 'f8jP1d/n7+/n39DEuqCXfw==', isUrgent: true },
};

export function getLocalizedSnippetPitch(snippetId: string, lang: LangCode): CompressedSnippetSpec {
  const base = QUESTION_AUDIO_SNIPPETS[snippetId] || {
    id: snippetId,
    baseHz: 349,
    cadenceB64: 'f4qWo66urq6pp5+UhH54dA==',
  };
  return {
    ...base,
    baseHz: base.baseHz + LANG_PITCH_OFFSET[lang],
  };
}
