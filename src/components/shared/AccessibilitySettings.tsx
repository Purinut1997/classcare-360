import { RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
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

const pillBase =
  'inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors';
const pillActive = 'border-emerald-600 bg-emerald-50 text-emerald-900 shadow-2xs';
const pillIdle = 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-slate-900';

export function AccessibilitySettings({ accountKey }: { accountKey: string }) {
  const [settings, setSettings] = useState({ scale: '100', contrast: false, motion: false });
  const key = `classcare:accessibility:${accountKey}`;
  const {
    settings: ambient,
    updateSettings: updateAmbient,
    resetSettings: resetAmbient,
  } = useAmbientBackgroundSettings(accountKey);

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

  function update(next: typeof settings) {
    setSettings(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Preferences remain available for this session. */
    }
  }

  const activeStyleLabel = getAmbientStyleLabel(ambient.style);

  return (
    <details className="no-print relative z-20 mx-4 my-2 max-w-full overflow-x-clip rounded-xl border border-slate-200 bg-white text-sm sm:mx-6">
      <summary className="min-h-11 cursor-pointer px-4 py-3 font-semibold text-slate-700 select-none">
        <span>ปรับการอ่านและการใช้งาน</span>
        <span className="ml-2.5 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/80 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
          <Sparkles className="h-3 w-3 text-emerald-600" aria-hidden="true" />
          พื้นหลัง: {activeStyleLabel}
        </span>
      </summary>

      <div className="space-y-4 border-t border-slate-100 p-4">
        {/* Existing readability & accessibility row */}
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-slate-700">
            ขนาดตัวอักษร
            <select
              aria-label="ขนาดตัวอักษร"
              className="h-10 min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              value={settings.scale}
              onChange={(event) => update({ ...settings, scale: event.target.value })}
            >
              <option value="100">ปกติ</option>
              <option value="112">ใหญ่</option>
              <option value="125">ใหญ่มาก</option>
            </select>
          </label>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-700"
              checked={settings.contrast}
              onChange={(event) => update({ ...settings, contrast: event.target.checked })}
            />
            เพิ่มความชัดของข้อความ
          </label>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-700"
              checked={settings.motion}
              onChange={(event) => update({ ...settings, motion: event.target.checked })}
            />
            ลดภาพเคลื่อนไหว
          </label>
        </div>

        {/* Lightweight Ambient Background Customization */}
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-800">
                พื้นหลังเคลื่อนไหว (ประหยัดทรัพยากร)
              </div>
              <p className="text-xs text-slate-500">
                ทำงานบน GPU Compositor ล้วน ไม่ใช้ blur หรือสคริปต์คำนวณเฟรม จึงลื่นไหลและประหยัดแบตเตอรี่
              </p>
            </div>
            <button
              type="button"
              onClick={resetAmbient}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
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
            <div className="flex flex-wrap gap-2" role="group" aria-label="รูปแบบพื้นหลัง">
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
            <div className="grid gap-3 pt-1 md:grid-cols-2 lg:grid-cols-3">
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

              {/* Snow density (Festive style only) */}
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
              <div className="flex flex-wrap items-end gap-2 md:col-span-2 lg:col-span-2">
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
      </div>
    </details>
  );
}
