import { Loader2, Play, RotateCcw, Settings, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AMBIENT_DENSITY_OPTIONS,
  AMBIENT_INTENSITY_OPTIONS,
  AMBIENT_PALETTE_OPTIONS,
  AMBIENT_SNOW_DENSITY_OPTIONS,
  AMBIENT_SPEED_OPTIONS,
  AMBIENT_STYLE_OPTIONS,
  getAmbientStyleLabel,
  useAmbientBackgroundSettings,
} from '../../lib/ambientBackgroundPrefs';
import {
  USER_LOADER_THEME_OPTIONS,
  getLoaderThemeShortLabel,
  useLoaderThemePreference,
} from '../../lib/loaderThemePrefs';
import { NexusAuroraLoader } from '../system/NexusAuroraLoader';

const pillBase =
  'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors';
const pillActive = 'border-emerald-600 bg-emerald-50 text-emerald-900 shadow-2xs';
const pillIdle = 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-slate-900';

interface AccessibilitySettingsProps {
  accountKey: string;
  onBeforeOpen?: () => void;
}

export function AccessibilitySettings({ accountKey, onBeforeOpen }: AccessibilitySettingsProps) {
  const [settings, setSettings] = useState({ scale: '100', contrast: false, motion: false });
  const [isOpen, setIsOpen] = useState(false);
  const key = `classcare:accessibility:${accountKey}`;
  const {
    settings: ambient,
    updateSettings: updateAmbient,
    resetSettings: resetAmbient,
  } = useAmbientBackgroundSettings(accountKey);
  const {
    theme: loaderTheme,
    setTheme: setLoaderTheme,
    resetTheme: resetLoaderTheme,
  } = useLoaderThemePreference(accountKey);
  const [isLoaderPreviewOpen, setIsLoaderPreviewOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      setSettings({
        scale: ['100', '112', '125'].includes(saved.scale) ? saved.scale : '100',
        contrast: saved.contrast === true,
        motion: saved.motion === true,
      });
    } catch {
      setSettings({ scale: '100', contrast: false, motion: false });
    }
  }, [key]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${settings.scale}%`;
    document.documentElement.dataset.ccContrast = String(settings.contrast);
    document.documentElement.dataset.ccReducedMotion = String(settings.motion);
    return () => {
      document.documentElement.style.fontSize = '';
      delete document.documentElement.dataset.ccContrast;
      delete document.documentElement.dataset.ccReducedMotion;
    };
  }, [settings]);

  useEffect(() => {
    if (!isLoaderPreviewOpen) return;
    const timer = window.setTimeout(() => {
      setIsLoaderPreviewOpen(false);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [isLoaderPreviewOpen]);

  useEffect(() => {
    if (!isOpen || isLoaderPreviewOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoaderPreviewOpen]);

  function update(next: typeof settings) {
    setSettings(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Preferences remain available for this session. */
    }
  }

  function handleTogglePopover() {
    if (!isOpen) {
      onBeforeOpen?.();
    }
    setIsOpen((prev) => !prev);
  }

  const activeStyleLabel = getAmbientStyleLabel(ambient.style);
  const activeLoaderLabel = getLoaderThemeShortLabel(loaderTheme);

  return (
    <div className="no-print relative shrink-0">
      <button
        type="button"
        onClick={handleTogglePopover}
        aria-label="ปรับการอ่าน พื้นหลัง และหน้าโหลดดิ้ง"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={`ปรับการอ่านและการใช้งาน · พื้นหลัง: ${activeStyleLabel} · โหลดดิ้ง: ${activeLoaderLabel}`}
        className={`app-icon-button relative cursor-pointer ${
          isOpen ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/20' : ''
        }`}
      >
        <Settings size={19} aria-hidden="true" />
      </button>

      {isOpen && typeof document !== 'undefined'
        ? createPortal(
            <>
              {/* Backdrop to dismiss when clicking outside */}
              <div
                aria-hidden="true"
                onClick={() => setIsOpen(false)}
                className="no-print fixed inset-0 z-[75] bg-slate-900/20 backdrop-blur-[1px] sm:bg-slate-900/10 sm:backdrop-blur-none"
              />

              {/* Compact Topbar Popover / Dialog */}
              <section
                role="dialog"
                aria-label="ปรับการอ่านและการใช้งาน"
                className="no-print fixed inset-x-3 top-[64px] z-[80] flex max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm shadow-2xl sm:left-auto sm:right-5 sm:top-[68px] sm:w-[min(42rem,calc(100vw-2.5rem))]"
              >
                {/* Sticky Dialog Header */}
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700">
                      <Settings size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-800">ปรับการอ่านและการใช้งาน</h2>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                          <Sparkles className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                          พื้นหลัง: {activeStyleLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                          <Loader2 className="h-3 w-3 text-sky-600" aria-hidden="true" />
                          โหลดดิ้ง: {activeLoaderLabel}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="ปิดการตั้งค่าการแสดงผล"
                    className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>

                {/* Scrollable Settings Body */}
                <div className="space-y-4 overflow-y-auto p-4">
                  {/* Readability & Accessibility Controls */}
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-700">
                      <span>ขนาดตัวอักษร</span>
                      <select
                        aria-label="ขนาดตัวอักษร"
                        className="h-9 min-h-9 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs sm:text-sm text-slate-800"
                        value={settings.scale}
                        onChange={(event) => update({ ...settings, scale: event.target.value })}
                      >
                        <option value="100">ปกติ</option>
                        <option value="112">ใหญ่</option>
                        <option value="125">ใหญ่มาก</option>
                      </select>
                    </label>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs sm:text-sm text-slate-700">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-emerald-700"
                        checked={settings.contrast}
                        onChange={(event) => update({ ...settings, contrast: event.target.checked })}
                      />
                      <span>เพิ่มความชัดของข้อความ</span>
                    </label>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs sm:text-sm text-slate-700">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-emerald-700"
                        checked={settings.motion}
                        onChange={(event) => update({ ...settings, motion: event.target.checked })}
                      />
                      <span>ลดภาพเคลื่อนไหว</span>
                    </label>
                  </div>

                  {/* Lightweight Ambient Background Customization */}
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-800">
                          พื้นหลังเคลื่อนไหว (ประหยัดทรัพยากร)
                        </div>
                        <p className="text-xs text-slate-500">
                          ทำงานบน GPU Compositor ล้วน ไม่ใช้ blur หรือสคริปต์คำนวณเฟรม จึงลื่นไหลและประหยัดแบตเตอรี่
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={resetAmbient}
                        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        คืนค่าเริ่มต้น
                      </button>
                    </div>

                    {settings.motion && ambient.style !== 'off' ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                        ขณะนี้การเคลื่อนไหวของพื้นหลังหยุดนิ่งชั่วคราว เนื่องจากคุณเปิดใช้ตัวเลือก “ลดภาพเคลื่อนไหว”
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-600">รูปแบบพื้นหลัง</div>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="รูปแบบพื้นหลัง">
                        {AMBIENT_STYLE_OPTIONS.map((option) => {
                          const isActive = ambient.style === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              aria-pressed={isActive}
                              onClick={() => updateAmbient({ style: option.value })}
                              className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                            >
                              <span>{option.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {ambient.style !== 'off' ? (
                      <div className="grid gap-3 pt-1 sm:grid-cols-2">
                        {/* Color palette */}
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-600">โทนสี</div>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label="โทนสีพื้นหลัง">
                            {AMBIENT_PALETTE_OPTIONS.map((option) => {
                              const isActive = ambient.palette === option.value;
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() => updateAmbient({ palette: option.value })}
                                  className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                                >
                                  <span className="inline-flex items-center -space-x-1" aria-hidden="true">
                                    {option.swatches.map((hex) => (
                                      <span
                                        key={hex}
                                        className="h-3 w-3 rounded-full border border-white/80"
                                        style={{ backgroundColor: hex }}
                                      />
                                    ))}
                                  </span>
                                  <span>{option.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Intensity */}
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-600">ความชัดของพื้นหลัง</div>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label="ความชัดของพื้นหลัง">
                            {AMBIENT_INTENSITY_OPTIONS.map((option) => {
                              const isActive = ambient.intensity === option.value;
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() => updateAmbient({ intensity: option.value })}
                                  className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Motion speed */}
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-600">ความเร็วการเคลื่อนไหว</div>
                          <div className="flex flex-wrap gap-1.5" role="group" aria-label="ความเร็วการเคลื่อนไหว">
                            {AMBIENT_SPEED_OPTIONS.map((option) => {
                              const isActive = ambient.speed === option.value;
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() => updateAmbient({ speed: option.value })}
                                  className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                                >
                                  {option.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Snowfall density (Festive style only) */}
                        {ambient.style === 'festive' ? (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-slate-600">ปริมาณหิมะ</div>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="ปริมาณหิมะ">
                              {AMBIENT_SNOW_DENSITY_OPTIONS.map((option) => {
                                const isActive = ambient.density === option.value;
                                return (
                                  <button
                                    key={option.value}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => updateAmbient({ density: option.value })}
                                    className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                                  >
                                    {option.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {/* Shape density (Shapes style only) */}
                        {ambient.style === 'shapes' ? (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-slate-600">จำนวนรูปทรง</div>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="จำนวนรูปทรง">
                              {AMBIENT_DENSITY_OPTIONS.map((option) => {
                                const isActive = ambient.density === option.value;
                                return (
                                  <button
                                    key={option.value}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => updateAmbient({ density: option.value })}
                                    className={`${pillBase} ${isActive ? pillActive : pillIdle}`}
                                  >
                                    {option.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {/* Eco Auto-Pause & Festive toggles */}
                        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
                          {ambient.style === 'festive' ? (
                            <>
                              <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-700">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-emerald-700"
                                  checked={ambient.showFestiveDecor}
                                  onChange={(event) => updateAmbient({ showFestiveDecor: event.target.checked })}
                                />
                                <span>แสดงซานต้า & ของประดับปลายปี</span>
                              </label>
                              <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-700">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-emerald-700"
                                  checked={ambient.snowOverlay}
                                  onChange={(event) => updateAmbient({ snowOverlay: event.target.checked })}
                                />
                                <span>หิมะโปรยบางๆ หน้าการ์ด</span>
                              </label>
                            </>
                          ) : null}
                          <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-700">
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-emerald-700"
                              checked={ambient.ecoAutoPause}
                              onChange={(event) => updateAmbient({ ecoAutoPause: event.target.checked })}
                            />
                            <span>หยุดอัตโนมัติเมื่อสลับแท็บ (Eco Auto-Pause)</span>
                          </label>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Per-User Loading Screen Selection */}
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-800">
                          หน้าโหลดดิ้งส่วนตัว (Loading Screen)
                        </div>
                        <p className="text-xs text-slate-500">
                          เลือกได้เฉพาะบัญชีของคุณ ทุกแบบเป็น Pure SVG เบาเครื่อง ไม่กินทรัพยากร
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsLoaderPreviewOpen(true)}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          ทดลองดูตัวอย่าง (3 วิ)
                        </button>
                        <button
                          type="button"
                          onClick={resetLoaderTheme}
                          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          ค่าเริ่มต้น
                        </button>
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                      role="group"
                      aria-label="เลือกรูปแบบหน้าโหลดดิ้ง"
                    >
                      {USER_LOADER_THEME_OPTIONS.map((option) => {
                        const isActive = loaderTheme === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => setLoaderTheme(option.id)}
                            className={`flex min-h-20 cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition-colors ${
                              isActive
                                ? 'border-emerald-600 bg-emerald-50/75 text-emerald-950 shadow-2xs'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-slate-50/60'
                            }`}
                          >
                            <div>
                              <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="text-xs font-bold leading-snug">{option.label}</span>
                              </div>
                              <span
                                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {option.badge}
                              </span>
                              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                                {option.description}
                              </p>
                            </div>
                            <div className="mt-2 text-[10px] font-semibold text-emerald-700">
                              {option.resourceTag}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            </>,
            document.body,
          )
        : null}

      {isLoaderPreviewOpen && typeof document !== 'undefined'
        ? createPortal(
            <NexusAuroraLoader
              variant="page"
              theme={loaderTheme}
              title="ตัวอย่างหน้าโหลดดิ้ง ClassCare 360"
              message={`กำลังแสดงแบบ: ${activeLoaderLabel} (ปิดอัตโนมัติใน 3 วินาที หรือกดปุ่มด้านบน)`}
              isPreview
              onDismissPreview={() => setIsLoaderPreviewOpen(false)}
            />,
            document.body,
          )
        : null}
    </div>
  );
}
