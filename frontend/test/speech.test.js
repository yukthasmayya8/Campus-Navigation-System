import test from 'node:test';
import assert from 'node:assert';
import { PHRASES, SPEECH_LANGS, speakPhrase, speechSupported, readVoicePreference } from '../src/lib/speech.js';

test('spoken guidance has English and Kannada phrases for every navigation event', () => {
  for (const key of ['start', 'offPath', 'arrived', 'weakGps', 'rerouteAvailable']) {
    assert.ok(PHRASES.en[key], `missing English phrase: ${key}`);
    assert.ok(PHRASES.kn[key], `missing Kannada phrase: ${key}`);
  }
  assert.strictEqual(SPEECH_LANGS.en, 'en-IN');
  assert.strictEqual(SPEECH_LANGS.kn, 'kn-IN');
});

test('unknown phrases are ignored rather than spoken', () => {
  assert.strictEqual(speakPhrase('not-a-real-event', 'en'), false);
});

test('speech gracefully reports unsupported environments', () => {
  assert.strictEqual(speechSupported({}), false);
  assert.strictEqual(speakPhrase('arrived', 'en'), false);
});

test('voice preference defaults to off and English without storage', () => {
  assert.deepStrictEqual(readVoicePreference(), { enabled: false, lang: 'en', rate: 0.95 });
});
