// Helpers for the browser's built-in text-to-speech (speechSynthesis).

// Browsers load their voice list asynchronously; calling getVoices() too
// early returns an empty list. Wait for it (up to timeoutMs), then resolve
// with whatever is available (possibly empty).
export function loadVoices(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const existing = synth.getVoices ? synth.getVoices() : [];
    if (existing && existing.length) {
      resolve(existing);
      return;
    }
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', finish);
      resolve((synth.getVoices && synth.getVoices()) || []);
    };
    synth.addEventListener?.('voiceschanged', finish);
    timer = setTimeout(finish, timeoutMs);
  });
}

// Prefer a US English voice, then any English voice. Among those, prefer a
// local (on-device) voice: Chrome's online voices can cut off after ~15s.
export function pickEnglishVoice(voices) {
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang || ''));
  const us = english.filter((v) => /^en[-_]US$/i.test(v.lang || ''));
  const pool = us.length ? us : english;
  return pool.find((v) => v.localService) || pool[0] || null;
}
