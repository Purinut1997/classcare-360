import { useCallback, useEffect, useState } from 'react';

export type UserSelectableLoaderTheme =
  | 'santa'
  | 'school'
  | 'paper-plane'
  | 'botanical'
  | 'ultra-lite';

export const DEFAULT_LOADER_THEME: UserSelectableLoaderTheme = 'santa';
export const LOADER_THEME_CHANGE_EVENT = 'classcare:loader-theme-change';
export const LOADER_THEME_LAST_KEY = 'classcare:loader-theme:last';

export interface LoaderThemeMeta {
  id: UserSelectableLoaderTheme;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  resourceTag: string;
}

export const USER_LOADER_THEME_OPTIONS: ReadonlyArray<LoaderThemeMeta> = [
  {
    id: 'santa',
    label: 'ซานต้าขี่เลื่อนกวางเรนเดียร์',
    shortLabel: 'ซานต้าขี่กวาง',
    badge: 'แนะนำ • ปลายปี',
    description: 'ซานต้าบนเลื่อนกวางเรนเดียร์บินผ่านหมู่บ้านหิมะตามเปอร์เซ็นต์การโหลด',
    resourceTag: 'เบาเครื่อง • Pure SVG',
  },
  {
    id: 'school',
    label: 'นักเรียนวิ่งไปโรงเรียน',
    shortLabel: 'วิ่งไปโรงเรียน',
    badge: 'คลาสสิก',
    description: 'ฉากนักเรียนน้อยวิ่งไปโรงเรียนตอนเช้า โทนเขียวพาสเทลอบอุ่น',
    resourceTag: 'เบาเครื่อง • Pure SVG',
  },
  {
    id: 'paper-plane',
    label: 'เครื่องบินกระดาษห้องเรียน',
    shortLabel: 'เครื่องบินกระดาษ',
    badge: 'มินิมอลน่ารัก',
    description: 'เครื่องบินกระดาษร่อนตามเส้นโค้งผ่านก้อนเมฆ โทนฟ้า-มิ้นต์สบายตา',
    resourceTag: 'เบามาก • < 3 KB',
  },
  {
    id: 'botanical',
    label: 'วงแหวนใบไม้เซจมินิมอล',
    shortLabel: 'วงแหวนมินิมอล',
    badge: 'เรียบหรู',
    description: 'โลโก้ ClassCare 360 พร้อมวงแหวนสถานะหมุนนุ่มๆ เป็นทางการ',
    resourceTag: 'เบามาก • วงแหวน SVG',
  },
  {
    id: 'ultra-lite',
    label: 'แถบโหลดไวพิเศษ',
    shortLabel: 'แถบโหลดไว',
    badge: 'ประหยัดสุด',
    description: 'แถบโหลดเส้นบางพร้อมเปอร์เซ็นต์ ไม่มีแอนิเมชัน เหมาะกับเครื่องสเปกต่ำ',
    resourceTag: 'ประหยัด CPU สูงสุด',
  },
];

const VALID_USER_LOADER_THEMES = new Set<UserSelectableLoaderTheme>([
  'santa',
  'school',
  'paper-plane',
  'botanical',
  'ultra-lite',
]);

let activeLoaderAccountKey: string | null = null;

export function getLoaderThemeStorageKey(accountKey: string): string {
  return `classcare:loader-theme:${accountKey}`;
}

export function normalizeLoaderTheme(raw: unknown): UserSelectableLoaderTheme {
  if (typeof raw === 'string' && VALID_USER_LOADER_THEMES.has(raw as UserSelectableLoaderTheme)) {
    return raw as UserSelectableLoaderTheme;
  }
  return DEFAULT_LOADER_THEME;
}

export function loadUserLoaderTheme(accountKey?: string | null): UserSelectableLoaderTheme {
  if (typeof window === 'undefined') {
    return DEFAULT_LOADER_THEME;
  }

  const targetKey = accountKey ?? activeLoaderAccountKey;
  try {
    if (targetKey) {
      const saved = window.localStorage.getItem(getLoaderThemeStorageKey(targetKey));
      if (saved) {
        return normalizeLoaderTheme(saved);
      }
      return DEFAULT_LOADER_THEME;
    }

    const lastSaved = window.localStorage.getItem(LOADER_THEME_LAST_KEY);
    return lastSaved ? normalizeLoaderTheme(lastSaved) : DEFAULT_LOADER_THEME;
  } catch {
    return DEFAULT_LOADER_THEME;
  }
}

export function saveUserLoaderTheme(accountKey: string, theme: UserSelectableLoaderTheme): void {
  const normalized = normalizeLoaderTheme(theme);
  try {
    window.localStorage.setItem(getLoaderThemeStorageKey(accountKey), normalized);
    window.localStorage.setItem(LOADER_THEME_LAST_KEY, normalized);
  } catch {
    /* Preferences remain active for this session. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ accountKey: string; theme: UserSelectableLoaderTheme }>(LOADER_THEME_CHANGE_EVENT, {
        detail: { accountKey, theme: normalized },
      }),
    );
  }
}

export function syncActiveLoaderAccount(accountKey: string): void {
  activeLoaderAccountKey = accountKey;
  const resolved = loadUserLoaderTheme(accountKey);
  try {
    window.localStorage.setItem(LOADER_THEME_LAST_KEY, resolved);
  } catch {
    /* Ignore storage errors. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ accountKey: string; theme: UserSelectableLoaderTheme }>(LOADER_THEME_CHANGE_EVENT, {
        detail: { accountKey, theme: resolved },
      }),
    );
  }
}

export function getLoaderThemeShortLabel(theme: UserSelectableLoaderTheme): string {
  return USER_LOADER_THEME_OPTIONS.find((item) => item.id === theme)?.shortLabel ?? 'ซานต้าขี่กวาง';
}

export function useLoaderThemePreference(accountKey: string) {
  const [theme, setThemeState] = useState<UserSelectableLoaderTheme>(() => loadUserLoaderTheme(accountKey));

  useEffect(() => {
    setThemeState(loadUserLoaderTheme(accountKey));
  }, [accountKey]);

  useEffect(() => {
    const handleCustomChange = (event: Event) => {
      const customEvent = event as CustomEvent<{ accountKey?: string; theme?: UserSelectableLoaderTheme }>;
      if (customEvent.detail?.accountKey === accountKey && customEvent.detail.theme) {
        setThemeState(normalizeLoaderTheme(customEvent.detail.theme));
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === getLoaderThemeStorageKey(accountKey)) {
        setThemeState(loadUserLoaderTheme(accountKey));
      }
    };

    window.addEventListener(LOADER_THEME_CHANGE_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOADER_THEME_CHANGE_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [accountKey]);

  const setTheme = useCallback(
    (nextTheme: UserSelectableLoaderTheme) => {
      const normalized = normalizeLoaderTheme(nextTheme);
      setThemeState(normalized);
      saveUserLoaderTheme(accountKey, normalized);
    },
    [accountKey],
  );

  const resetTheme = useCallback(() => {
    setThemeState(DEFAULT_LOADER_THEME);
    saveUserLoaderTheme(accountKey, DEFAULT_LOADER_THEME);
  }, [accountKey]);

  return { theme, setTheme, resetTheme };
}

export function useActiveLoaderTheme(): UserSelectableLoaderTheme {
  const [theme, setTheme] = useState<UserSelectableLoaderTheme>(() => loadUserLoaderTheme());

  useEffect(() => {
    setTheme(loadUserLoaderTheme());

    const handleCustomChange = (event: Event) => {
      const customEvent = event as CustomEvent<{ accountKey?: string; theme?: UserSelectableLoaderTheme }>;
      if (!activeLoaderAccountKey || customEvent.detail?.accountKey === activeLoaderAccountKey) {
        if (customEvent.detail?.theme) {
          setTheme(normalizeLoaderTheme(customEvent.detail.theme));
          return;
        }
      }
      setTheme(loadUserLoaderTheme());
    };

    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === LOADER_THEME_LAST_KEY ||
        (activeLoaderAccountKey && event.key === getLoaderThemeStorageKey(activeLoaderAccountKey))
      ) {
        setTheme(loadUserLoaderTheme());
      }
    };

    window.addEventListener(LOADER_THEME_CHANGE_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LOADER_THEME_CHANGE_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return theme;
}
