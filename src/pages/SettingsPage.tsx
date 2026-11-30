import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { exportEncryptedSnapshot, importEncryptedSnapshot } from '../services/cloudBackupAndSync';
import { switchStationRelay } from '../services/hardwareRelayEngine';
import { formatShamsiDateTime, formatToman, toPersianDigits } from '../utils/persian';
import type { AppSettings, Tariff } from '../types/domain';

export function SettingsPage({
  settings,
  onToggleTheme
}: {
  settings: AppSettings | undefined;
  onToggleTheme: () => void;
}) {
  const tariffs = useLiveQuery(() => db.tariffs.toArray(), []) ?? [];
  const stations = useLiveQuery(() => db.stations.orderBy('sortOrder').toArray(), []) ?? [];

  const [backupPassword, setBackupPassword] = useState('');
  const canUseBackup = backupPassword.length >= 4;
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editingTariff, setEditingTariff] = useState<Tariff | null>(null);

  const handleExportBackup = async () => {
    if (!canUseBackup) {
      setStatusMsg('برای بکاپ، رمزی با حداقل ۴ کاراکتر وارد کنید.');
      return;
    }
    try {
      const blob = await exportEncryptedSnapshot(backupPassword);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gamemo-backup-${Date.now()}.gamemo.enc`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg('فایل بکاپ رمزنگاری‌شده AES-256-GCM با موفقیت دانلود شد.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در تهیه بکاپ');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canUseBackup) {
      setStatusMsg('برای بازیابی بکاپ، رمز آن را با حداقل ۴ کاراکتر وارد کنید.');
      e.target.value = '';
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      await importEncryptedSnapshot(buffer, backupPassword);
      setStatusMsg('بکاپ رمزنگاری‌شده با موفقیت بازیابی شد.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در بازیابی بکاپ');
    }
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">تعرفه‌ها، سخت‌افزار و تنظیمات</h2>
      </div>

      {statusMsg && <div className="alert-banner alert-info">{statusMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>تنظیمات عمومی و نمایش</h3>
          <div className="field">
            <label>نام مجموعه</label>
            <input
              className="input"
              value={settings?.venueName ?? 'گیم‌نت پرو'}
              onChange={(e) => db.appSettings.update('default', { venueName: e.target.value })}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>تم ظاهری فعلی: <b>{settings?.theme === 'day' ? 'روز (روشن)' : 'شب (تیره)'}</b></span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleTheme}>
              تغییر تم روز / شب
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>هشدار صوتی فارسی پایان تایم</span>
            <button
              type="button"
              className={`btn btn-sm ${settings?.voiceAlertEnabled ? 'btn-ok' : 'btn-ghost'}`}
              onClick={() =>
                db.appSettings.update('default', { voiceAlertEnabled: !settings?.voiceAlertEnabled })
              }
            >
              {settings?.voiceAlertEnabled ? 'فعال' : 'غیرفعال'}
            </button>
          </div>
        </div>

        {/* بکاپ رمزنگاری‌شده AES-256-GCM */}
        <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>بکاپ آفلاین رمزنگاری‌شده (AES-256-GCM)</h3>
          <div className="field">
            <label>رمز عبور بکاپ (PBKDF2 ۶۰۰٬۰۰۰ دور)</label>
            <input
              className="input ltr"
              type="password"
              placeholder="رمز جدید بکاپ را وارد کنید"
              autoComplete="new-password"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
            />
            {!canUseBackup && (
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                رمز پیش‌فرض حذف شد — برای دانلود یا بازیابی بکاپ، رمزی با حداقل ۴ کاراکتر وارد کنید.
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExportBackup} disabled={!canUseBackup}>
              دانلود بکاپ رمزنگاری‌شده (.gamemo.enc)
            </button>
            <label
              className="btn btn-ghost btn-sm"
              style={{ cursor: canUseBackup ? 'pointer' : 'not-allowed', opacity: canUseBackup ? 1 : 0.5 }}
              aria-disabled={!canUseBackup}
            >
              بازیابی از فایل بکاپ
              <input type="file" accept=".enc" style={{ display: 'none' }} onChange={handleImportBackup} disabled={!canUseBackup} />
            </label>
          </div>
          {settings?.lastBackupAtMs && (
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
              آخرین بکاپ: <span className="num">{formatShamsiDateTime(settings.lastBackupAtMs)}</span>
            </div>
          )}
        </div>

        {/* وضعیت سرویس‌های در انتظار تصمیم کارفرما */}
        <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>اتصالات ابری و پیامک</h3>
          <div className="panel-surface-alt" style={{ fontSize: 13 }}>
            <b>پیامک ایرانی (کاوه‌نگار / ملی‌پیامک / فراز):</b> غیرفعال — طبق تصمیم کارفرما تا دستور جدید وصل نمی‌شود.
          </div>
          <div className="panel-surface-alt" style={{ fontSize: 13 }}>
            <b>همگام‌سازی ابری Google Drive:</b> غیرفعال — در انتظار تأیید نهایی کارفرما برای فعال‌سازی.
          </div>
        </div>
      </div>

      {/* تعرفه‌های بازی */}
      <h3 className="sec-title">تعرفه‌های بازی (GM-03)</h3>
      <div className="panel-surface table-wrap" style={{ marginBottom: 24 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>عنوان تعرفه</th>
              <th>۱ دسته</th>
              <th>۲ دسته</th>
              <th>۳ دسته</th>
              <th>۴ دسته</th>
              <th>ساعت پیک</th>
              <th>حداقل شارژ</th>
              <th>ویرایش</th>
            </tr>
          </thead>
          <tbody>
            {tariffs.map((t) => (
              <tr key={t.id}>
                <td style={{ fontWeight: 600 }}>{t.title}</td>
                <td className="num">{formatToman(t.ratesPerHour[1], false)}</td>
                <td className="num">{formatToman(t.ratesPerHour[2], false)}</td>
                <td className="num">{formatToman(t.ratesPerHour[3], false)}</td>
                <td className="num">{formatToman(t.ratesPerHour[4], false)}</td>
                <td className="num">
                  {toPersianDigits(t.peakStartHour)} الی {toPersianDigits(t.peakEndHour)}
                </td>
                <td className="num">{formatToman(t.minChargeToman)}</td>
                <td>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingTariff({ ...t })}>
                    ویرایش
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editingTariff && (
        <div className="panel-surface" style={{ marginBottom: 24 }}>
          <h4 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>ویرایش تعرفه: {editingTariff.title}</h4>
          <div className="form-grid">
            {([1, 2, 3, 4] as const).map((cnt) => (
              <div key={cnt} className="field">
                <label>نرخ ساعتی {toPersianDigits(cnt)} دسته (تومان)</label>
                <input
                  className="input num"
                  type="number"
                  step={5000}
                  value={editingTariff.ratesPerHour[cnt]}
                  onChange={(e) =>
                    setEditingTariff({
                      ...editingTariff,
                      ratesPerHour: { ...editingTariff.ratesPerHour, [cnt]: Number(e.target.value) }
                    })
                  }
                />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={async () => {
                await db.tariffs.put(editingTariff);
                setEditingTariff(null);
                setStatusMsg('تعرفه با موفقیت به‌روزرسانی شد.');
              }}
            >
              ذخیره تعرفه
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingTariff(null)}>
              انصراف
            </button>
          </div>
        </div>
      )}

      {/* پیکربندی رله‌های LAN */}
      <h3 className="sec-title">مدیریت رله‌های سخت‌افزاری شبکه محلی (LAN)</h3>
      <div className="panel-surface table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>ایستگاه</th>
              <th>پروتکل</th>
              <th>آدرس IP</th>
              <th>مصرف فعلی</th>
              <th>وضعیت رله</th>
              <th>تست رله</th>
            </tr>
          </thead>
          <tbody>
            {stations.map((st) => (
              <tr key={st.id}>
                <td style={{ fontWeight: 600 }}>{st.name}</td>
                <td>{st.relayConfig.protocol}</td>
                <td className="num ltr" style={{ textAlign: 'end' }}>
                  {st.relayConfig.ipAddress || '—'}
                </td>
                <td className="num">{toPersianDigits(st.hardwareState.currentWatts)} وات</td>
                <td>{st.hardwareState.isRelayOn ? 'روشن' : 'خاموش'}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      const res = await switchStationRelay(st, !st.hardwareState.isRelayOn, 'MANUAL_TEST');
                      setStatusMsg(`دستور رله ${st.name} از مسیر ${res.via} ارسال شد.`);
                    }}
                  >
                    {st.hardwareState.isRelayOn ? 'قطع تست' : 'وصل تست'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
