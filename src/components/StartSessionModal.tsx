import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { startStationSession } from '../services/sessionActions';
import { toPersianDigits } from '../utils/persian';
import type { Station } from '../types/domain';
import { Modal } from './Modal';

interface StartSessionModalProps {
  open: boolean;
  initialStation: Station | null;
  onClose: () => void;
}

export function StartSessionModal({ open, initialStation, onClose }: StartSessionModalProps) {
  const stations = useLiveQuery(() => db.stations.orderBy('sortOrder').toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];

  const freeStations = stations.filter((s) => s.status === 'FREE');

  const [stationId, setStationId] = useState<string>('');
  const [customerId, setCustomerId] = useState<string>('');
  const [walkInName, setWalkInName] = useState<string>('مشتری عبوری');
  const [mode, setMode] = useState<'OPEN_TIME' | 'PREPAID_TIME' | 'PREPAID_AMOUNT'>('OPEN_TIME');
  const [controllers, setControllers] = useState<1 | 2 | 3 | 4>(2);
  const [limitMinutes, setLimitMinutes] = useState<number>(60);
  const [limitToman, setLimitToman] = useState<number>(150000);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const chosen = initialStation ?? freeStations[0];
    setStationId(chosen?.id ?? '');
    setCustomerId('');
    setWalkInName('مشتری عبوری');
    setMode('OPEN_TIME');
    setControllers(chosen?.category === 'PC' ? 1 : 2);
  }, [open, initialStation?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStation = stations.find((s) => s.id === stationId);
    if (!targetStation || submitting) return;

    const selectedCustomer = customers.find((c) => c.id === customerId);
    setSubmitting(true);
    try {
      await startStationSession({
        station: targetStation,
        customerId: selectedCustomer?.id ?? null,
        customerName: selectedCustomer ? selectedCustomer.fullName : walkInName,
        mode,
        controllers,
        prepaidLimitMinutes: mode === 'PREPAID_TIME' ? limitMinutes : undefined,
        prepaidLimitToman: mode === 'PREPAID_AMOUNT' ? limitToman : undefined
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} title="شروع بازی جدید" onClose={onClose}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="form-grid">
          <div className="field">
            <label>ایستگاه</label>
            <select className="select" value={stationId} onChange={(e) => setStationId(e.target.value)} required>
              {initialStation && initialStation.status !== 'FREE' ? (
                <option value={initialStation.id}>{initialStation.name}</option>
              ) : null}
              {freeStations.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} ({st.subtitle})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>انتخاب مشتری باشگاه</label>
            <select className="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">مشتری عبوری (بدون اشتراک)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.subscriptionCode})
                </option>
              ))}
            </select>
          </div>
        </div>

        {!customerId && (
          <div className="field">
            <label>نام بازیکن</label>
            <input
              className="input"
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              placeholder="مثال: علی محمدی"
            />
          </div>
        )}

        <div className="form-grid">
          <div className="field">
            <label>نوع تایمر</label>
            <select
              className="select"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'OPEN_TIME' | 'PREPAID_TIME' | 'PREPAID_AMOUNT')}
            >
              <option value="OPEN_TIME">تایمر باز (آزاد)</option>
              <option value="PREPAID_TIME">زمان‌دار (پیش‌پرداخت دقیقه)</option>
              <option value="PREPAID_AMOUNT">سقف مبلغ (پیش‌پرداخت تومان)</option>
            </select>
          </div>

          <div className="field">
            <label>تعداد دسته / نفر</label>
            <select
              className="select"
              value={controllers}
              onChange={(e) => setControllers(Number(e.target.value) as 1 | 2 | 3 | 4)}
            >
              <option value={1}>۱ دسته / تک‌نفره</option>
              <option value={2}>۲ دسته</option>
              <option value={3}>۳ دسته</option>
              <option value={4}>۴ دسته</option>
            </select>
          </div>
        </div>

        {mode === 'PREPAID_TIME' && (
          <div className="field">
            <label>مدت زمان (دقیقه)</label>
            <div className="tabs-row" style={{ marginBottom: 4 }}>
              {[30, 60, 90, 120, 180].map((m) => (
                <button
                  type="button"
                  key={m}
                  className={`tab-pill ${limitMinutes === m ? 'active' : ''}`}
                  onClick={() => setLimitMinutes(m)}
                >
                  {toPersianDigits(m)} دقیقه
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'PREPAID_AMOUNT' && (
          <div className="field">
            <label>سقف مبلغ (تومان)</label>
            <input
              className="input num"
              type="number"
              min={30000}
              step={10000}
              value={limitToman}
              onChange={(e) => setLimitToman(Number(e.target.value))}
            />
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            انصراف
          </button>
          <button type="submit" className="btn btn-primary" disabled={!stationId || submitting}>
            {submitting ? 'در حال شروع...' : 'شروع تایمر و روشن‌کردن دستگاه'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
