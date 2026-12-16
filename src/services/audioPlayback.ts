import { getLocalizedSnippetPitch } from '../data/audioSnippets.ts';
import type { LangCode } from '../data/screeningInstruments.ts';

let activeCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!activeCtx) {
    activeCtx = new Ctor();
  }
  if (activeCtx.state === 'suspended') {
    void activeCtx.resume();
  }
  return activeCtx;
}

/**
 * Decodes an 8-bit G.711 mu-law byte into linear PCM float [-1, 1].
 */
function muLawToLinear(muByte: number): number {
  const mu = ~muByte & 0xff;
  const sign = mu & 0x80 ? -1 : 1;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  const sample = ((mantissa << 3) + 0x84) << exponent;
  return (sign * (sample - 0x84)) / 32768;
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Expands a tiny compressed offline mu-law envelope into an 8 kHz PCM AudioBuffer
 * with zero network requests.
 */
function buildOfflineSnippetBuffer(
  ctx: AudioContext,
  snippetId: string,
  lang: LangCode
): AudioBuffer {
  const spec = getLocalizedSnippetPitch(snippetId, lang);
  const envBytes = decodeBase64Bytes(spec.cadenceB64);
  const sampleRate = 8000;
  const pulseSamples = spec.isUrgent ? 3600 : 2800;
  const buffer = ctx.createBuffer(1, pulseSamples, sampleRate);
  const channel = buffer.getChannelData(0);

  for (let i = 0; i < pulseSamples; i += 1) {
    const envIdx = Math.min(envBytes.length - 1, Math.floor((i / pulseSamples) * envBytes.length));
    const gain = Math.abs(muLawToLinear(envBytes[envIdx])) * 0.45 + 0.08;
    const t = i / sampleRate;
    const freqMod = spec.isUrgent && i > pulseSamples / 2 ? spec.baseHz * 1.25 : spec.baseHz;
    const fade = Math.min(1, i / 200) * Math.min(1, (pulseSamples - i) / 300);
    channel[i] = Math.sin(2 * Math.PI * freqMod * t) * gain * fade * 0.35;
  }

  return buffer;
}

export function stopOfflineAudio(): void {
  if (activeSource) {
    try {
      activeSource.stop();
    } catch {
      // already stopped
    }
    activeSource.disconnect();
    activeSource = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function hasOnDeviceSpeechVoice(lang: LangCode): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return true; // Voices may load lazily on Android WebView
  const prefix = lang === 'sw' ? 'sw' : lang === 'yo' ? 'yo' : 'en';
  return voices.some((v) => v.lang.toLowerCase().startsWith(prefix));
}

export interface PlaybackStatus {
  mode: 'snippet+tts' | 'snippet-only';
}

export function playCompressedOfflineSnippet(
  snippetId: string,
  spokenText: string,
  lang: LangCode,
  onEnd?: () => void
): PlaybackStatus {
  stopOfflineAudio();

  const ctx = getAudioContext();
  if (ctx) {
    try {
      const buf = buildOfflineSnippetBuffer(ctx, snippetId, lang);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
      activeSource = src;
      src.onended = () => {
        if (activeSource === src) activeSource = null;
        if (!('speechSynthesis' in window) && onEnd) onEnd();
      };
    } catch {
      // Ignore audio hardware block
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window && spokenText) {
    const utter = new SpeechSynthesisUtterance(spokenText);
    utter.lang = lang === 'sw' ? 'sw-KE' : lang === 'yo' ? 'yo-NG' : 'en-GB';
    utter.rate = 0.88;
    utter.onend = () => {
      if (onEnd) onEnd();
    };
    utter.onerror = () => {
      if (onEnd) onEnd();
    };
    window.speechSynthesis.speak(utter);
    return { mode: hasOnDeviceSpeechVoice(lang) ? 'snippet+tts' : 'snippet-only' };
  }

  return { mode: 'snippet-only' };
}
