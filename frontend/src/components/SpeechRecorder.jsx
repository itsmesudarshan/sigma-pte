import { useEffect, useRef, useState } from 'react';
import { Mic, Square, RotateCcw, AlertCircle } from 'lucide-react';
import { convertBlobToWav16kMono, arrayBufferToBase64 } from '../lib/audioConvert';

const ERROR_MESSAGES = {
  'not-allowed': "Microphone access is blocked. Click the lock icon in your browser's address bar, allow the microphone, then press Start Recording.",
  'service-not-allowed': "Microphone access is blocked. Click the lock icon in your browser's address bar, allow the microphone, then press Start Recording.",
  'audio-capture': 'No working microphone was found, or another app or tab is using it. Close other apps using the microphone and try again.',
  network: "The browser's speech service could not be reached. Check your internet connection. Brave and some other browsers block this service, so use Chrome or Edge.",
  'no-speech': 'No speech was detected. Check your microphone and try again.',
  'language-not-supported': 'This browser does not support English speech recognition.',
};

export default function SpeechRecorder({ onResult, disabled, autoStopSeconds = 30, autoStart = false }) {
  const SpeechRecognitionAPI =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const supported = !!SpeechRecognitionAPI;

  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');
  const [micNote, setMicNote] = useState(false);

  const recognitionRef = useRef(null);
  const recordingRef = useRef(false);
  const unmountedRef = useRef(false);
  const retryRef = useRef(false);
  const skipAudioRef = useRef(false);
  const transcriptRef = useRef('');
  const confSumRef = useRef(0);
  const confCountRef = useRef(0);
  const startTimeRef = useRef(null);
  const timeoutRef = useRef(null);
  const fallbackRef = useRef(null);
  const hasAutoStartedRef = useRef(false);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  // Real audio capture (separate from speech-to-text) used for acoustic
  // pronunciation scoring. Optional: if it fails, scoring falls back to
  // text-based estimates.
  const startAudioCapture = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!recordingRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType =
        typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setMicNote(false);
    } catch {
      mediaRecorderRef.current = null;
      setMicNote(true);
    }
  };

  const discardAudioCapture = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try { recorder.stop(); } catch { /* ignore */ }
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  };

  const stopAudioCapture = () =>
    new Promise((resolve) => {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        resolve(null);
        return;
      }
      recorder.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        if (chunksRef.current.length === 0) {
          resolve(null);
          return;
        }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        try {
          const wav = await convertBlobToWav16kMono(blob);
          resolve(arrayBufferToBase64(wav));
        } catch {
          resolve(null);
        }
      };
      recorder.stop();
    });

  // Called once recognition has really ended. Safe to call repeatedly.
  const finish = async () => {
    if (!recordingRef.current || unmountedRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    clearTimeout(timeoutRef.current);
    clearTimeout(fallbackRef.current);
    const durationSeconds = startTimeRef.current ? (Date.now() - startTimeRef.current) / 1000 : 0;
    const avgConfidence = confCountRef.current > 0 ? confSumRef.current / confCountRef.current : null;
    const wavBase64 = await stopAudioCapture();
    if (unmountedRef.current) return;
    onResultRef.current({
      transcript: transcriptRef.current,
      duration_seconds: Math.round(durationSeconds),
      confidence: avgConfidence,
      wav_base64: wavBase64,
    });
  };

  const stop = () => {
    if (!recordingRef.current) return;
    setRecording(false);
    try { recognitionRef.current.stop(); } catch { /* ignore */ }
    // Normally finish() runs from onend (after the last words are final);
    // this is a safety net in case onend never fires.
    fallbackRef.current = setTimeout(finish, 1500);
  };

  const start = () => {
    if (!recognitionRef.current || disabled || recordingRef.current) return;
    setError('');
    setMicNote(false);
    transcriptRef.current = '';
    setTranscript('');
    confSumRef.current = 0;
    confCountRef.current = 0;
    retryRef.current = false;
    startTimeRef.current = Date.now();
    recordingRef.current = true;
    try {
      recognitionRef.current.start();
    } catch {
      recordingRef.current = false;
      setError('Could not start the microphone. Reload the page and try again.');
      return;
    }
    setRecording(true);
    timeoutRef.current = setTimeout(stop, autoStopSeconds * 1000);
  };

  useEffect(() => {
    if (!SpeechRecognitionAPI) return undefined;
    const recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      if (!skipAudioRef.current && !mediaRecorderRef.current) startAudioCapture();
    };

    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0].transcript;
        const conf = event.results[i][0].confidence;
        if (event.results[i].isFinal && typeof conf === 'number' && conf > 0) {
          confSumRef.current += conf;
          confCountRef.current += 1;
        }
      }
      transcriptRef.current = combined.trim();
      setTranscript(combined.trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      // Some devices can't run speech recognition and audio recording on
      // the microphone at once. Retry once without the audio recording.
      if (event.error === 'audio-capture' && mediaRecorderRef.current && !skipAudioRef.current) {
        skipAudioRef.current = true;
        discardAudioCapture();
        retryRef.current = true;
        return;
      }
      setError(ERROR_MESSAGES[event.error] || `Speech recognition error: ${event.error}`);
    };

    recognition.onend = () => {
      if (retryRef.current) {
        retryRef.current = false;
        try {
          recognition.start();
          return;
        } catch { /* fall through to finish */ }
      }
      finish();
    };

    recognitionRef.current = recognition;
    return () => {
      unmountedRef.current = true;
      clearTimeout(timeoutRef.current);
      clearTimeout(fallbackRef.current);
      try { recognition.abort(); } catch { /* ignore */ }
      discardAudioCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (autoStart && supported && !disabled && !hasAutoStartedRef.current) {
      hasAutoStartedRef.current = true;
      start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, supported, disabled]);

  const reset = () => {
    transcriptRef.current = '';
    setTranscript('');
    setError('');
    onResultRef.current({ transcript: '', duration_seconds: 0, confidence: null, wav_base64: null });
  };

  if (!supported) {
    return (
      <div style={{ padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--amber-soft)', border: '1px solid var(--amber)', fontSize: 13, color: 'var(--text-primary)' }}>
        This browser doesn't support speech recognition. Use Chrome or Edge (Brave, Firefox and in-app browsers such as Facebook or WhatsApp don't work).
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {!recording ? (
          <button
            onClick={start}
            disabled={disabled}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px', borderRadius: 999, border: 'none', background: disabled ? 'var(--line-strong)' : 'var(--error)', color: '#fff', fontSize: 13, fontWeight: 700 }}
          >
            <Mic size={16} /> {transcript ? 'Record Again' : 'Start Recording'}
          </button>
        ) : (
          <button onClick={stop} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px', borderRadius: 999, border: 'none', background: 'var(--ink)', color: 'var(--paper)', fontSize: 13, fontWeight: 700 }}>
            <Square size={14} /> Stop
          </button>
        )}
        {transcript && !recording && (
          <button onClick={reset} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 999, border: '1px solid var(--line-strong)', background: 'var(--paper-raised)', fontSize: 13, fontWeight: 600 }}>
            <RotateCcw size={14} /> Clear
          </button>
        )}
        {recording && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--error)', fontWeight: 700 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--error)', animation: 'pulse 1s infinite' }} />
            Listening...
          </span>
        )}
      </div>

      <div style={{ minHeight: 20, fontSize: 13, color: 'var(--text-muted)' }}>
        {recording && 'Recording — your response will be shown after scoring.'}
        {!recording && transcript && 'Response recorded. Submit your answer when ready.'}
      </div>

      {error && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--amber-soft)', border: '1px solid var(--amber)' }}>
          <AlertCircle size={15} color="var(--amber)" style={{ flexShrink: 0, marginTop: 1 }} />
          <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{error}</span>
        </div>
      )}

      {micNote && (
        <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Audio recording for pronunciation analysis wasn't available, so scoring will use text-based estimates for this response.
        </p>
      )}

      <style>{`@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
    </div>
  );
}
