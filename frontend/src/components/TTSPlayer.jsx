import { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, AlertCircle } from 'lucide-react';
import { loadVoices, pickEnglishVoice } from '../lib/speechSupport';

export default function TTSPlayer({ text, rate = 0.95, autoPlay = false, onEnd }) {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [message, setMessage] = useState('');

  const utteranceRef = useRef(null); // keep a reference so Chrome can't garbage-collect it mid-speech
  const watchdogRef = useRef(null);
  const hasAutoPlayedRef = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    return () => {
      clearTimeout(watchdogRef.current);
      if (supported) window.speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = async () => {
    if (!supported) return;
    const synth = window.speechSynthesis;

    if (paused) {
      synth.resume();
      setPaused(false);
      setPlaying(true);
      return;
    }

    setMessage('');
    synth.cancel();
    const voices = await loadVoices();

    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.lang = 'en-US';
    const voice = pickEnglishVoice(voices);
    if (voice) utterance.voice = voice;

    utterance.onstart = () => {
      clearTimeout(watchdogRef.current);
      setPlaying(true);
      setHasPlayed(true);
    };
    utterance.onend = () => {
      clearTimeout(watchdogRef.current);
      setPlaying(false);
      onEndRef.current?.();
    };
    utterance.onerror = (e) => {
      clearTimeout(watchdogRef.current);
      setPlaying(false);
      const reason = e && e.error;
      if (reason === 'canceled' || reason === 'interrupted') return;
      if (reason === 'not-allowed') {
        setMessage('Your browser blocked automatic audio. Tap the play button to listen.');
      } else {
        setMessage(`Audio could not play (${reason || 'unknown error'}). Try Chrome or Edge.`);
      }
    };

    utteranceRef.current = utterance;

    // If nothing starts within 3 seconds, tell the user why instead of
    // sitting silently.
    watchdogRef.current = setTimeout(() => {
      setMessage(
        voices.length === 0
          ? "Audio didn't start: this browser has no text-to-speech voices. Use Chrome or Edge, or install a voice in your device settings."
          : "Audio didn't start. Check that your volume is on and the tab isn't muted, then tap play again."
      );
    }, 3000);

    synth.speak(utterance);
  };

  const pause = () => {
    window.speechSynthesis.pause();
    setPaused(true);
    setPlaying(false);
  };

  const replay = () => {
    window.speechSynthesis.cancel();
    setPaused(false);
    play();
  };

  useEffect(() => {
    if (autoPlay && supported && !hasAutoPlayedRef.current) {
      hasAutoPlayedRef.current = true;
      play();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, supported]);

  if (!supported) {
    return (
      <div style={{ padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--amber-soft)', border: '1px solid var(--amber)', fontSize: 13 }}>
        This browser doesn't support text-to-speech. Use Chrome or Edge (not an in-app browser such as Facebook or WhatsApp).
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16, borderRadius: 'var(--radius-md)', background: 'var(--ink)', color: 'var(--paper)' }}>
        <button
          onClick={playing ? pause : play}
          aria-label={playing ? 'Pause audio' : 'Play audio'}
          style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'rgba(128,128,128,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'inherit', flexShrink: 0 }}
        >
          {playing ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: 2 }} />}
        </button>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 13, fontWeight: 600 }}>{playing ? 'Playing...' : paused ? 'Paused' : hasPlayed ? 'Finished' : 'Tap play to listen'}</p>
          <p style={{ fontSize: 11, opacity: 0.7 }}>Text-to-speech audio prompt</p>
        </div>
        {hasPlayed && !playing && (
          <button onClick={replay} aria-label="Replay audio" style={{ background: 'none', border: 'none', color: 'inherit', opacity: 0.8, padding: 6 }}>
            <RotateCcw size={16} />
          </button>
        )}
      </div>
      {message && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--amber-soft)', border: '1px solid var(--amber)' }}>
          <AlertCircle size={15} color="var(--amber)" style={{ flexShrink: 0, marginTop: 1 }} />
          <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{message}</span>
        </div>
      )}
    </div>
  );
}
