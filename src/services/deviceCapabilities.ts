import type { DeviceCapabilityState } from '../types/cloaknote';

interface BrowserLanguageModelGlobal {
  availability?: () => Promise<string>;
}

/** Probes Chrome's Prompt API without loading the Firebase SDK. */
export async function detectHybridCapabilities(): Promise<DeviceCapabilityState> {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isChrome = /Chrome\/(\d+)/.test(ua) && !/Edg\//.test(ua);
  const chromeMajor = isChrome ? Number(ua.match(/Chrome\/(\d+)/)?.[1] ?? 0) : 0;
  const lm = (globalThis as unknown as { LanguageModel?: BrowserLanguageModelGlobal }).LanguageModel;
  if (!lm || typeof lm.availability !== 'function') return {
    chromePromptApiSupported: false, onDeviceStatus: 'no', online,
    browserSummary: isChrome
      ? `Chrome ${chromeMajor} detected without Prompt API enabled — cloud fallback available when configured.`
      : 'On-device Prompt API unavailable — cloud fallback available when configured.',
  };
  try {
    const status = (await lm.availability()).toLowerCase();
    if (status === 'readily' || status === 'available') return {
      chromePromptApiSupported: true, onDeviceStatus: 'readily', online,
      browserSummary: `Chrome ${chromeMajor || ''} Gemini Nano ready for offline inference.`,
    };
    if (['after-download', 'downloadable', 'downloading'].includes(status)) return {
      chromePromptApiSupported: true, onDeviceStatus: 'after-download', online,
      browserSummary: 'Chrome Prompt API detected; Gemini Nano needs a model download.',
    };
    return {
      chromePromptApiSupported: true, onDeviceStatus: 'no', online,
      browserSummary: 'Prompt API present, but Gemini Nano is unavailable on this hardware.',
    };
  } catch {
    return {
      chromePromptApiSupported: false, onDeviceStatus: 'unknown', online,
      browserSummary: 'Unable to probe on-device capability.',
    };
  }
}
