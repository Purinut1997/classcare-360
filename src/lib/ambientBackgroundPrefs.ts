import { useCallback, useEffect, useRef, useState } from 'react';

export type AmbientBackgroundStyle = 'festive' | 'shapes' | 'aurora' | 'waves' | 'grid' | 'off';
export type AmbientBackgroundPalette = 'winter' | 'sage' | 'sky' | 'ivory' | 'lavender';
export type AmbientBackgroundIntensity = 'subtle' | 'balanced' | 'vivid';
export type AmbientBackgroundSpeed = 'slow' | 'normal' | 'static';
export type AmbientShapeDensity = 'light' | 'medium' | 'rich';

export interface AmbientBackgroundSettings {
  style: AmbientBackgroundStyle;
  palette: AmbientBackgroundPalette;
  intensity: AmbientBackgroundIntensity;
  speed: AmbientBackgroundSpeed;
  density: AmbientShapeDensity;
  ecoAutoPause: boolean;
  showFestiveDecor: boolean;
  snowOverlay: boolean;
}

export const AMBIENT_BG_CHANGE_EVENT = 'classcare:ambient-bg-change';

export const DEFAULT_AMBIENT_BG_SETTINGS: AmbientBackgroundSettings = {
  style: 'festive',
  palette: 'winter',
  intensity: 'balanced',
  speed: 'slow',
  density: 'medium',
  ecoAutoPause: true,
  showFestiveDecor: true,
  snowOverlay: true,
};

export interface AmbientOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

export interface AmbientPaletteOption extends AmbientOption<AmbientBackgroundPalette> {
  swatches: [string, string, string];
}

export const AMBIENT_STYLE_OPTIONS: ReadonlyArray<AmbientOption<AmbientBackgroundStyle>> = [
  { value: 'festive', label: 'หิมะตก & ซานต้าปลายปี', description: 'Festive Snow & Santa' },
  { value: 'shapes', label: 'รูปทรง/ใบไม้ลอยเบาๆ', description: 'Floating Shapes' },
  { value: 'aurora', label: 'แสงออโรราอ่อนๆ', description: 'Botanical Aurora' },
  { value: 'waves', label: 'คลื่นไหมพาสเทล', description: 'Silk Waves' },
  { value: 'grid', label: 'กริด + แสงพาด', description: 'Soft Grid' },
  { value: 'off', label: 'ปิดพื้นหลัง', description: 'ประหยัดสูงสุด' },
];

export const AMBIENT_PALETTE_OPTIONS: ReadonlyArray<AmbientPaletteOption> = [
  { value: 'winter', label: 'หิมะปลายปี', swatches: ['#3b82b6', '#c83e4d', '#2f7d5b'] },
  { value: 'sage', label: 'เขียวเซจ', swatches: ['#2f7d5b', '#d98b26', '#2d72a3'] },
  { value: 'sky', label: 'ฟ้าสบายตา', swatches: ['#257db8', '#2f9e8f', '#6da5d9'] },
  { value: 'ivory', label: 'ครีมอุ่น', swatches: ['#cd8c34', '#919e60', '#e0a85c'] },
  { value: 'lavender', label: 'ลาเวนเดอร์', swatches: ['#7a68bd', '#4e94a8', '#a480ce'] },
];

export const AMBIENT_INTENSITY_OPTIONS: ReadonlyArray<AmbientOption<AmbientBackgroundIntensity>> = [
  { value: 'subtle', label: 'เบามาก' },
  { value: 'balanced', label: 'ปานกลาง' },
  { value: 'vivid', label: 'ชัดเจน' },
];

export const AMBIENT_SPEED_OPTIONS: ReadonlyArray<AmbientOption<AmbientBackgroundSpeed>> = [
  { value: 'slow', label: 'ช้าผ่อนคลาย' },
  { value: 'normal', label: 'ปกติ' },
  { value: 'static', label: 'หยุดนิ่ง' },
];

export const AMBIENT_DENSITY_OPTIONS: ReadonlyArray<AmbientOption<AmbientShapeDensity>> = [
  { value: 'light', label: 'น้อย (5)' },
  { value: 'medium', label: 'พอดี (8)' },
  { value: 'rich', label: 'เพลินตา (11)' },
];

export const AMBIENT_SNOW_DENSITY_OPTIONS: ReadonlyArray<AmbientOption<AmbientShapeDensity>> = [
  { value: 'light', label: 'โปรยเบาๆ' },
  { value: 'medium', label: 'กำลังดี' },
  { value: 'rich', label: 'หิมะตกหนัก' },
];

const VALID_STYLES = new Set<AmbientBackgroundStyle>([
  'festive',
  'shapes',
  'aurora',
  'waves',
  'grid',
  'off',
]);
const VALID_PALETTES = new Set<AmbientBackgroundPalette>([
  'winter',
  'sage',
  'sky',
  'ivory',
  'lavender',
]);
const VALID_INTENSITIES = new Set<AmbientBackgroundIntensity>(['subtle', 'balanced', 'vivid']);
const VALID_SPEEDS = new Set<AmbientBackgroundSpeed>(['slow', 'normal', 'static']);
const VALID_DENSITIES = new Set<AmbientShapeDensity>(['light', 'medium', 'rich']);

export function getAmbientStorageKey(accountKey: string): string {
  return `classcare:ambient-bg:${accountKey}`;
}

export function normalizeAmbientBackgroundSettings(raw: unknown): AmbientBackgroundSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AMBIENT_BG_SETTINGS };
  }
  const candidate = raw as Partial<Record<keyof AmbientBackgroundSettings, unknown>>;

  const style =
    typeof candidate.style === 'string' && VALID_STYLES.has(candidate.style as AmbientBackgroundStyle)
      ? (candidate.style as AmbientBackgroundStyle)
      : DEFAULT_AMBIENT_BG_SETTINGS.style;

  const palette =
    typeof candidate.palette === 'string' && VALID_PALETTES.has(candidate.palette as AmbientBackgroundPalette)
      ? (candidate.palette as AmbientBackgroundPalette)
      : DEFAULT_AMBIENT_BG_SETTINGS.palette;

  const intensity =
    typeof candidate.intensity === 'string' && VALID_INTENSITIES.has(candidate.intensity as AmbientBackgroundIntensity)
      ? (candidate.intensity as AmbientBackgroundIntensity)
      : DEFAULT_AMBIENT_BG_SETTINGS.intensity;

  const speed =
    typeof candidate.speed === 'string' && VALID_SPEEDS.has(candidate.speed as AmbientBackgroundSpeed)
      ? (candidate.speed as AmbientBackgroundSpeed)
      : DEFAULT_AMBIENT_BG_SETTINGS.speed;

  const density =
    typeof candidate.density === 'string' && VALID_DENSITIES.has(candidate.density as AmbientShapeDensity)
      ? (candidate.density as AmbientShapeDensity)
      : DEFAULT_AMBIENT_BG_SETTINGS.density;

  const ecoAutoPause =
    typeof candidate.ecoAutoPause === 'boolean'
      ? candidate.ecoAutoPause
      : DEFAULT_AMBIENT_BG_SETTINGS.ecoAutoPause;

  const showFestiveDecor =
    typeof candidate.showFestiveDecor === 'boolean'
      ? candidate.showFestiveDecor
      : DEFAULT_AMBIENT_BG_SETTINGS.showFestiveDecor;

  const snowOverlay =
    typeof candidate.snowOverlay === 'boolean'
      ? candidate.snowOverlay
      : DEFAULT_AMBIENT_BG_SETTINGS.snowOverlay;

  return {
    style,
    palette,
    intensity,
    speed,
    density,
    ecoAutoPause,
    showFestiveDecor,
    snowOverlay,
  };
}

export function loadAmbientBackgroundSettings(accountKey: string): AmbientBackgroundSettings {
  try {
    const raw = window.localStorage.getItem(getAmbientStorageKey(accountKey));
    if (!raw) {
      return { ...DEFAULT_AMBIENT_BG_SETTINGS };
    }
    return normalizeAmbientBackgroundSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AMBIENT_BG_SETTINGS };
  }
}

export function saveAmbientBackgroundSettings(accountKey: string, settings: AmbientBackgroundSettings): void {
  const normalized = normalizeAmbientBackgroundSettings(settings);
  try {
    window.localStorage.setItem(getAmbientStorageKey(accountKey), JSON.stringify(normalized));
  } catch {
    /* Preferences remain active in memory for the current session. */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ accountKey: string; settings: AmbientBackgroundSettings }>(AMBIENT_BG_CHANGE_EVENT, {
        detail: { accountKey, settings: normalized },
      }),
    );
  }
}

export function getAmbientStyleLabel(style: AmbientBackgroundStyle): string {
  return AMBIENT_STYLE_OPTIONS.find((item) => item.value === style)?.label ?? 'หิมะตก & ซานต้าปลายปี';
}

export function useAmbientBackgroundSettings(accountKey: string) {
  const [settings, setSettings] = useState<AmbientBackgroundSettings>(() => loadAmbientBackgroundSettings(accountKey));
  const settingsRef = useRef<AmbientBackgroundSettings>(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const loaded = loadAmbientBackgroundSettings(accountKey);
    settingsRef.current = loaded;
    setSettings(loaded);
  }, [accountKey]);

  useEffect(() => {
    const handleCustomChange = (event: Event) => {
      const customEvent = event as CustomEvent<{ accountKey?: string; settings?: AmbientBackgroundSettings }>;
      if (customEvent.detail?.accountKey === accountKey && customEvent.detail.settings) {
        const next = normalizeAmbientBackgroundSettings(customEvent.detail.settings);
        settingsRef.current = next;
        setSettings(next);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === getAmbientStorageKey(accountKey)) {
        const loaded = loadAmbientBackgroundSettings(accountKey);
        settingsRef.current = loaded;
        setSettings(loaded);
      }
    };

    window.addEventListener(AMBIENT_BG_CHANGE_EVENT, handleCustomChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(AMBIENT_BG_CHANGE_EVENT, handleCustomChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, [accountKey]);

  const updateSettings = useCallback(
    (patch: Partial<AmbientBackgroundSettings>) => {
      const next = normalizeAmbientBackgroundSettings({ ...settingsRef.current, ...patch });
      settingsRef.current = next;
      setSettings(next);
      saveAmbientBackgroundSettings(accountKey, next);
    },
    [accountKey],
  );

  const resetSettings = useCallback(() => {
    const next = { ...DEFAULT_AMBIENT_BG_SETTINGS };
    settingsRef.current = next;
    setSettings(next);
    saveAmbientBackgroundSettings(accountKey, next);
  }, [accountKey]);

  return { settings, updateSettings, resetSettings };
}
