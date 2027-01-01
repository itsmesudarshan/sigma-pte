// Converts a recorded audio Blob into a 16kHz mono WAV, entirely in the
// browser (Web Audio API) — the format Azure Pronunciation Assessment needs.
const TARGET_SAMPLE_RATE = 16000;

export async function convertBlobToWav16kMono(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const decodingContext = new AudioContextClass();
  const decodedBuffer = await decodingContext.decodeAudioData(arrayBuffer.slice(0));
  decodingContext.close?.();

  const offlineContext = new OfflineAudioContext(1, Math.ceil(decodedBuffer.duration * TARGET_SAMPLE_RATE), TARGET_SAMPLE_RATE);
  const source = offlineContext.createBufferSource();
  source.buffer = decodedBuffer;
  if (decodedBuffer.numberOfChannels > 1) {
    const merger = offlineContext.createChannelMerger(1);
    source.connect(merger);
    merger.connect(offlineContext.destination);
  } else {
    source.connect(offlineContext.destination);
  }
  source.start(0);
  const resampled = await offlineContext.startRendering();
  return encodePcmAsWav(resampled.getChannelData(0), TARGET_SAMPLE_RATE);
}

function encodePcmAsWav(samples, sampleRate) {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeString = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  writeString(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); writeString(8, 'WAVE');
  writeString(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeString(36, 'data'); view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const c = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, c < 0 ? c * 0x8000 : c * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

export function arrayBufferToBase64(arrayBuffer) {
  let binary = '';
  const bytes = new Uint8Array(arrayBuffer);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
