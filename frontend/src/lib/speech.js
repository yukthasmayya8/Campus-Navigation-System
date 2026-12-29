/**
 * Spoken guidance using the Web Speech API where available.
 *
 * Only short navigation events are spoken (start, off-path, arrival, weak GPS).
 * It never speaks invented turn-by-turn instructions: the app is a
 * follow-the-recorded-polyline guide, not a routing engine.
 */

export const SPEECH_LANGS = Object.freeze({ en: 'en-IN', kn: 'kn-IN' });

export const PHRASES = Object.freeze({
  en: {
    start: 'Navigation started. Follow the recorded path.',
    offPath: 'You are moving in the wrong direction. Please return to the suggested path.',
    arrived: 'You have arrived at your destination.',
    weakGps: 'GPS signal is weak. Waiting for a better position.',
    rerouteAvailable: 'A verified alternative path is available. Review it before switching.',
    routeCorrected: 'Route corrected. Follow the updated path to your destination.',
  },
  kn: {
    start: 'ನ್ಯಾವಿಗೇಶನ್ ಪ್ರಾರಂಭವಾಗಿದೆ. ದಾಖಲಾದ ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ.',
    offPath: 'ನೀವು ತಪ್ಪು ದಿಕ್ಕಿನಲ್ಲಿ ಹೋಗುತ್ತಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ಸೂಚಿಸಿದ ಮಾರ್ಗಕ್ಕೆ ಹಿಂತಿರುಗಿ.',
    arrived: 'ನೀವು ಗಮ್ಯಸ್ಥಾನವನ್ನು ತಲುಪಿದ್ದೀರಿ.',
    weakGps: 'ಜಿಪಿಎಸ್ ಸಿಗ್ನಲ್ ದುರ್ಬಲವಾಗಿದೆ. ಉತ್ತಮ ಸ್ಥಾನಕ್ಕಾಗಿ ಕಾಯುತ್ತಿದೆ.',
    rerouteAvailable: 'ಪರಿಶೀಲಿಸಿದ ಪರ್ಯಾಯ ಮಾರ್ಗ ಲಭ್ಯವಿದೆ. ಬದಲಾಯಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.',
    routeCorrected: 'ಮಾರ್ಗವನ್ನು ಸರಿಪಡಿಸಲಾಗಿದೆ. ಗಮ್ಯಸ್ಥಾನಕ್ಕೆ ನವೀಕರಿಸಿದ ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ.',
  },
});

export function speechSupported(win = globalThis.window) {
  return Boolean(win && typeof win.speechSynthesis !== 'undefined' && typeof win.SpeechSynthesisUtterance !== 'undefined');
}

/**
 * Speak a phrase key. Returns true when speech was actually queued.
 * Pass `lang` as 'en' or 'kn'. Unknown keys are ignored rather than read aloud.
 */
export function speakPhrase(key, lang = 'en', options = {}) {
  if (!speechSupported()) return false;
  const table = PHRASES[lang] || PHRASES.en;
  const text = table[key];
  if (!text) return false;
  return speakText(text, lang, options);
}

export function speakText(text, lang = 'en', options = {}) {
  if (!speechSupported() || !text) return false;
  try {
    const win = globalThis.window;
    if (options.interrupt !== false) win.speechSynthesis.cancel();
    const utterance = new win.SpeechSynthesisUtterance(String(text));
    utterance.lang = SPEECH_LANGS[lang] || SPEECH_LANGS.en;
    utterance.rate = options.rate || 0.95;
    utterance.volume = options.volume ?? 1;
    win.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeech(win = globalThis.window) {
  try { win?.speechSynthesis?.cancel(); } catch { /* ignore */ }
}

/** Read the stored voice preference without throwing in privacy modes. */
export function readVoicePreference() {
  try {
    const raw = globalThis.localStorage?.getItem('campus-nav-voice');
    if (!raw) return { enabled: false, lang: 'en', rate: 0.95 };
    const parsed = JSON.parse(raw);
    const rate = Number(parsed.rate);
    return { enabled: Boolean(parsed.enabled), lang: parsed.lang === 'kn' ? 'kn' : 'en', rate: Number.isFinite(rate) ? Math.min(1.3, Math.max(0.75, rate)) : 0.95 };
  } catch {
    return { enabled: false, lang: 'en', rate: 0.95 };
  }
}

export function writeVoicePreference(pref) {
  try {
    const rate = Number(pref.rate);
    globalThis.localStorage?.setItem('campus-nav-voice', JSON.stringify({ enabled: Boolean(pref.enabled), lang: pref.lang === 'kn' ? 'kn' : 'en', rate: Number.isFinite(rate) ? Math.min(1.3, Math.max(0.75, rate)) : 0.95 }));
  } catch { /* ignore */ }
}
