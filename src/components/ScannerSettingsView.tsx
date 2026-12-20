import React from 'react';
import { RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { MeGoldSettings } from '../types/trading';
import { DEFAULT_MEGOLD_SETTINGS, formatMinutesToHHMM } from '../utils/meGoldEngine';

interface ScannerSettingsViewProps {
  settings: MeGoldSettings;
  onUpdateSettings: (partial: Partial<MeGoldSettings>) => void;
  onResetDefaults: () => void;
}

function parseHHMMToMinutes(val: string, fallback: number): number {
  const parts = val.split(':');
  if (parts.length !== 2) return fallback;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallback;
  }
  return h * 60 + m;
}

export const ScannerSettingsView: React.FC<ScannerSettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onResetDefaults
}) => {
  const numChange = (key: keyof MeGoldSettings, raw: string, min: number, max: number) => {
    const val = parseFloat(raw);
    if (Number.isFinite(val) && val >= min && val <= max) {
      onUpdateSettings({ [key]: val } as Partial<MeGoldSettings>);
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-white">ตั้งค่าตัวกรองเทรนด์มหภาค ME GOLD 99.99% (4H & 1D)</h1>
          <p className="text-xs text-slate-400 mt-1">
            ปรับจูนค่าตัวคูณทองคำแท่ง 99.99% (0.4901), เวลา Prime Time (Asia/Bangkok), เกณฑ์ 4H RSI Hook Up, Bollinger Bands และ Cooldown 24 ชม.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-200 bg-[#0b0f17] hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>คืนค่ามาตรฐาน Macro 99.99%</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Formula & Prime Time */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-amber-400">
            สูตรทองคำแท่ง 99.99% & Prime Time / Weekend Filter
          </h2>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <label htmlFor="cfg-multiplier" className="text-sm font-medium text-slate-200 block">
                  ตัวคูณสูตรทองคำแท่ง 99.99%
                </label>
                <p className="text-xs text-slate-400">
                  15.244g ÷ 31.1035g = {DEFAULT_MEGOLD_SETTINGS.multiplier} (XAUUSD × USD/THB × ตัวคูณ)
                </p>
              </div>
              <input
                id="cfg-multiplier"
                type="number"
                step="0.0001"
                min="0.1"
                max="2.0"
                value={settings.multiplier}
                onChange={e => numChange('multiplier', e.target.value, 0.1, 2.0)}
                className="w-28 px-3 py-2 text-right text-sm font-mono-numbers font-semibold bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-amber-200 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
              <div>
                <label htmlFor="cfg-prime-start" className="text-xs font-medium text-slate-300 block mb-1.5">
                  เวลาเริ่ม Prime Time (Asia/Bangkok)
                </label>
                <input
                  id="cfg-prime-start"
                  type="time"
                  value={formatMinutesToHHMM(settings.primeStartMinutes)}
                  onChange={e =>
                    onUpdateSettings({
                      primeStartMinutes: parseHHMMToMinutes(
                        e.target.value,
                        settings.primeStartMinutes
                      )
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="cfg-prime-end" className="text-xs font-medium text-slate-300 block mb-1.5">
                  เวลาสิ้นสุด Prime Time (Asia/Bangkok)
                </label>
                <input
                  id="cfg-prime-end"
                  type="time"
                  value={formatMinutesToHHMM(settings.primeEndMinutes)}
                  onChange={e =>
                    onUpdateSettings({
                      primeEndMinutes: parseHHMMToMinutes(e.target.value, settings.primeEndMinutes)
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
              <div>
                <p className="text-sm font-medium text-slate-200">ระยะเวลา Cooldown หลังแจ้งเตือน (ชั่วโมง)</p>
                <p className="text-xs text-slate-400">มาตรฐาน 24 ชม. เพื่อไม่ให้แจ้งเตือนซ้ำซากในรอบเดียวกัน</p>
              </div>
              <input
                type="number"
                step="1"
                min="0"
                max="168"
                value={settings.cooldownHours}
                onChange={e => numChange('cooldownHours', e.target.value, 0, 168)}
                className="w-24 px-3 py-2 text-right text-sm font-mono-numbers font-semibold bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
              <div className="flex items-center gap-2.5">
                {settings.soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-amber-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                )}
                <div>
                  <p className="text-sm font-medium text-slate-200">เสียงแจ้งเตือนบนเบราว์เซอร์</p>
                  <p className="text-xs text-slate-400">ส่งเสียงสั้นๆ เมื่อพบสัญญาณ STRONG MACRO BUY</p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.soundEnabled}
                onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                  settings.soundEnabled ? 'bg-amber-400' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform absolute top-1 ${
                    settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Technical Indicator Settings */}
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-amber-400">
            พารามิเตอร์อินดิเคเตอร์ Macro Trend (1D & 4H)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-ema50" className="text-xs font-medium text-slate-300 block mb-1.5">
                EMA Fast (1D เทรนด์ & 4H แนวรับ)
              </label>
              <input
                id="cfg-ema50"
                type="number"
                min="10"
                max="150"
                value={settings.emaFastPeriod}
                onChange={e => numChange('emaFastPeriod', e.target.value, 10, 150)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-ema200" className="text-xs font-medium text-slate-300 block mb-1.5">
                EMA Slow (เส้นสีส้ม 1D/4H)
              </label>
              <input
                id="cfg-ema200"
                type="number"
                min="50"
                max="240"
                value={settings.emaSlowPeriod}
                onChange={e => numChange('emaSlowPeriod', e.target.value, 50, 240)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-amber-400 rounded-lg text-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-rsi-buy" className="text-xs font-medium text-slate-300 block mb-1.5">
                เกณฑ์ 4H RSI ย่อตัว (แท่งก่อน ≤)
              </label>
              <input
                id="cfg-rsi-buy"
                type="number"
                min="15"
                max="55"
                value={settings.rsiBuyMax}
                onChange={e => numChange('rsiBuyMax', e.target.value, 15, 55)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-emerald-400 rounded-lg text-emerald-300 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-rsi-sell-1d" className="text-xs font-medium text-slate-300 block mb-1.5">
                เกณฑ์ 1D Overbought ขายรอบใหญ่ (RSI ≥)
              </label>
              <input
                id="cfg-rsi-sell-1d"
                type="number"
                min="65"
                max="92"
                value={settings.rsiSellMin1D}
                onChange={e => numChange('rsiSellMin1D', e.target.value, 65, 92)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-rose-400 rounded-lg text-rose-300 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-bb-period" className="text-xs font-medium text-slate-300 block mb-1.5">
                Bollinger Bands Period (4H)
              </label>
              <input
                id="cfg-bb-period"
                type="number"
                min="5"
                max="60"
                value={settings.bbPeriod}
                onChange={e => numChange('bbPeriod', e.target.value, 5, 60)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-violet-400 rounded-lg text-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-bb-std" className="text-xs font-medium text-slate-300 block mb-1.5">
                Bollinger Bands StdDev (4H)
              </label>
              <input
                id="cfg-bb-std"
                type="number"
                step="0.1"
                min="1.0"
                max="4.0"
                value={settings.bbStdDev}
                onChange={e => numChange('bbStdDev', e.target.value, 1.0, 4.0)}
                className="w-full px-3 py-2 text-sm font-mono-numbers bg-[#0b0f17] border border-slate-700 focus:border-violet-400 rounded-lg text-white focus:outline-none"
              />
            </div>
          </div>

          <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/80 leading-relaxed">
            ระบบจับเทรนด์ใหญ่ระดับมหภาค (1D EMA50 &gt; EMA200) คู่กับจังหวะย่อตัว 4H เพื่อถือทำกำไรรอบใหญ่ +10% และ +20% โดยไม่กำหนด Stop Loss และหยุดแจ้งเตือนอัตโนมัติในวันเสาร์–อาทิตย์รวมถึงวันจันทร์ก่อน 09:30 น.
          </p>
        </div>
      </div>
    </section>
  );
};
