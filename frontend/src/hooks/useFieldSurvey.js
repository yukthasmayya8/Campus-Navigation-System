import { useCallback, useRef, useState } from 'react';
import { surveyPosition, geolocationErrorMessage, SURVEY_LIMITS } from '../lib/geolocation.js';

const IDLE = { status: 'idle', result: null, error: '', message: '', startedAt: null };

/**
 * Administrator Field Survey Mode.
 *
 * Collects accepted GPS samples for 45-60 s at the building entrance, rejects
 * readings worse than 15 m, and returns a local-frame centre with a 95% radius.
 * The result accompanies the building coordinate; it never edits route geometry.
 */
export function useFieldSurvey(options = {}) {
  const [state, setState] = useState(IDLE);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const controllerRef = useRef(null);
  const timerRef = useRef(null);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setState((s) => (s.status === 'surveying' ? { ...s, status: 'idle', message: '', startedAt: null } : s));
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setState(IDLE);
  }, []);

  const survey = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const durationMs = Math.min(SURVEY_LIMITS.maxDurationMs,
      Math.max(SURVEY_LIMITS.minDurationMs, optionsRef.current.durationMs || SURVEY_LIMITS.durationMs));
    const startedAt = Date.now();
    setState({ status: 'surveying', result: null, error: '', startedAt: null, progress: { count: 0, accuracy: null, spreadMeters: 0 }, message: 'Collecting GPS samples… stay still at the building entrance.' });
    timerRef.current = setInterval(() => {
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      setState((s) => (s.status === 'surveying'
        ? { ...s, message: `Collecting GPS samples… ${elapsed}s / ${Math.round(durationMs / 1000)}s. Stay still at the entrance.` }
        : s));
    }, 1000);
    try {
      const result = await surveyPosition({
        ...optionsRef.current, durationMs, signal: controller.signal,
        onProgress: (progress) => setState((s) => (s.status === 'surveying' ? { ...s, progress } : s)),
      });
      setState({
        status: 'done', result, error: '', startedAt: null,
        message: `Survey complete: ${result.sampleCount} samples over ${result.durationSeconds}s, 95% radius ±${result.accuracy} m.`,
      });
      return result;
    } catch (err) {
      if (err?.code === 'cancelled') return null;
      setState((s) => ({
        ...s, status: 'error', result: null, startedAt: null,
        error: geolocationErrorMessage(err), message: err?.message || '',
      }));
      return null;
    } finally {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  return { ...state, survey, cancel, reset };
}
