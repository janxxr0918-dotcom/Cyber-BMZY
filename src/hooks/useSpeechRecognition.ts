import { useCallback, useEffect, useRef, useState } from 'react';

export type SpeechLang = 'zh-CN' | 'en-US';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function mapSpeechErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return '浏览器未授予麦克风权限，请在地址栏允许麦克风访问，或直接在下方输入口语内容体验实时转换。';
    case 'audio-capture':
      return '未检测到可用麦克风设备，请检查音频输入设备或使用下方模拟口语输入。';
    case 'no-speech':
      return '未检测到语音输入，请靠近麦克风重试。';
    case 'network':
      return '浏览器语音识别服务网络异常，请检查网络或稍后重试。';
    case 'aborted':
      return '';
    default:
      return `语音识别出现异常 (${code})，请重试。`;
  }
}

export interface UseSpeechRecognitionOptions {
  lang?: SpeechLang;
  continuous?: boolean;
  onFinalSegment?: (segment: string) => void;
  onInterimChange?: (fullTranscript: string, interimText: string) => void;
}

export function useSpeechRecognition(options: UseSpeechRecognitionOptions = {}) {
  const { lang = 'zh-CN', continuous = true, onFinalSegment, onInterimChange } = options;

  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [listening, setListening] = useState(false);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const finalCallbackRef = useRef(onFinalSegment);
  const interimCallbackRef = useRef(onInterimChange);
  const accumulatedRef = useRef('');

  finalCallbackRef.current = onFinalSegment;
  interimCallbackRef.current = onInterimChange;

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore already-stopped errors
      }
    }
    setListening(false);
  }, []);

  const reset = useCallback(() => {
    accumulatedRef.current = '';
    setFinalTranscript('');
    setInterimTranscript('');
    setError(null);
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('当前浏览器暂不支持原生 Web Speech API（建议使用 Chrome / Edge），您仍可在下方输入口语体验实时转 LaTeX。');
      return false;
    }

    // Stop any previous instance cleanly
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    setError(null);
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = continuous;
    rec.interimResults = true;

    rec.onstart = () => {
      setListening(true);
      setError(null);
    };

    rec.onresult = (event) => {
      let newFinals = '';
      let interim = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          newFinals += piece;
        } else {
          interim += piece;
        }
      }

      if (newFinals.trim()) {
        const joined = accumulatedRef.current
          ? `${accumulatedRef.current} ${newFinals.trim()}`
          : newFinals.trim();
        accumulatedRef.current = joined;
        setFinalTranscript(joined);
        finalCallbackRef.current?.(newFinals.trim());
      }

      setInterimTranscript(interim);
      const combined = [accumulatedRef.current, interim.trim()].filter(Boolean).join(' ');
      interimCallbackRef.current?.(combined, interim);
    };

    rec.onerror = (event) => {
      const msg = mapSpeechErrorMessage(event.error);
      if (msg) setError(msg);
      if (event.error !== 'no-speech') {
        setListening(false);
      }
    };

    rec.onend = () => {
      setListening(false);
      setInterimTranscript('');
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      return true;
    } catch {
      setError('无法启动语音识别，请确认已允许麦克风权限后重试。');
      setListening(false);
      return false;
    }
  }, [continuous, lang]);

  const toggle = useCallback(() => {
    if (listening) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const transcript = [finalTranscript, interimTranscript.trim()].filter(Boolean).join(' ');

  return {
    supported,
    listening,
    transcript,
    finalTranscript,
    interimTranscript,
    error,
    start,
    stop,
    toggle,
    reset,
    setManualTranscript: (text: string) => {
      accumulatedRef.current = text;
      setFinalTranscript(text);
      setInterimTranscript('');
    },
  };
}
