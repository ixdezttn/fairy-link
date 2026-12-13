import type { Locale, LocalizedText } from '@shared/types';

export const LOCALES: Locale[] = ['zh-TW', 'en'];
const STORAGE_KEY = 'fairylink.locale';

let current: Locale = 'zh-TW';
const dicts: Partial<Record<Locale, Record<string, string>>> = {};

export function initI18n(all: Partial<Record<Locale, Record<string, string>>>, fallback: Locale): void {
  Object.assign(dicts, all);
  const stored = localStorage.getItem(STORAGE_KEY) as Locale | null;
  if (stored && LOCALES.includes(stored)) {
    current = stored;
  } else {
    const nav = (navigator.language || '').toLowerCase();
    current = nav.startsWith('zh') ? 'zh-TW' : nav ? 'en' : fallback;
  }
  applyHtmlLang();
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(l: Locale): void {
  current = l;
  localStorage.setItem(STORAGE_KEY, l);
  applyHtmlLang();
}

export function toggleLocale(): void {
  setLocale(current === 'zh-TW' ? 'en' : 'zh-TW');
}

function applyHtmlLang(): void {
  document.documentElement.lang = current === 'zh-TW' ? 'zh-Hant' : 'en';
}

/** 介面文字：t('menu.best', { score: 100 }) */
export function t(key: string, params?: Record<string, string | number>): string {
  let s = dicts[current]?.[key] ?? dicts['zh-TW']?.[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

/** 設定檔裡的多語系文字 */
export function loc(text: LocalizedText | undefined): string {
  if (!text) return '';
  return text[current] ?? text['zh-TW'];
}
