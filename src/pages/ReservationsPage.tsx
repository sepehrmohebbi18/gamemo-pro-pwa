import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import {
  convertReservationToSession,
  createReservation,
  updateReservationStatus
} from '../services/sessionActions';
import { formatHourMinute, formatToman, toPersianDigits } from '../utils/persian';
import { Modal } from '../components/Modal';

const TIMELINE_HOURS = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];

export function ReservationsPage({
  metrics,
  onConvertedToSession
}: {
  metrics: ReturnType<typeof import('../hooks/useShiftMetrics').useShiftMetrics>;
  onConvertedToSession: () => void;
}) {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const [modalOpen, setModalOpen] = useState(false);
  const [stationId, setStationId] = useState(metrics.stations[0]?.id ?? '');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [startHour, setStartHour] = useState(18);
  const [startMinute, setStartMinute] = useState(0);
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [controllers, setControllers] = useState<1 | 2 | 3 | 4>(2);
  const [depositToman, setDepositToman] = useState(100000);
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeReservations = metrics.reservations.filter((r) => r.status === 'CONFIRMED');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const station = metrics.stations.find((s) => s.id === (stationId || metrics.stations[0]?.id));
    if (!station) return;
    const cust = customers.find((c) => c.id === customerId);

    await createReservation({
      station,
      customerId: cust?.id ?? null,
      customerName: cust ? cust.fullName : customerName || 'مشتری مهمان',
      customerMobile: cust ? cust.mobile : customerMobile,
      startHour,
      startMinute,
      durationMinutes,
      controllers,
      depositToman,
      notes
    });

    setModalOpen(false);
    setFeedback(`رزرو ${station.name} برای ساعت ${formatHourMinute(startHour, startMinute)} ثبت شد.`);
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">رزروها و تایم‌لاین روز</h2>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setStationId(metrics.stations[0]?.id ?? '');
            setModalOpen(true);
          }}
        >
          + ثبت رزرو جدید
        </button>
      </div>

      {feedback && <div className="alert-banner alert-info">{feedback}</div>}

      {/* تایم‌لاین روز: محور ۱۲ چپ تا ۲۳ راست مطابق قانون جهت اعداد */}
      <div className="panel-surface" style={{ marginBottom: 24, overflowX: 'auto' }}>
        <div style={{ minWidth: 740 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600 }}>ایستگاه / ساعت</div>
            <div
              dir="ltr"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${TIMELINE_HOURS.length}, 1fr)`,
                fontSize: 12,
                color: 'var(--text-2)'
              }}
            >
              {TIMELINE_HOURS.map((h) => (
                <div key={h} className="num" style={{ textAlign: 'center', borderInlineStart: '1px solid var(--surface-border)' }}>
                  {formatHourMinute(h, 0)}
                </div>
              ))}
            </div>
          </div>

          {metrics.stations.map((st) => {
            const stReservations = activeReservations.filter((r) => r.stationId === st.id);
            return (
              <div
                key={st.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '150px 1fr',
                  alignItems: 'center',
                  borderTop: '1px solid var(--surface-border)',
                  minHeight: 48
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600, paddingInlineEnd: 8 }}>{st.name}</div>
                <div dir="ltr" style={{ position: 'relative', height: 36, background: 'var(--surface-2)', borderRadius: 8 }}>
                  {stReservations.map((res) => {
                    const startOffsetHours = Math.max(0, res.startHour + res.startMinute / 60 - 12);
                    const durationHours = Math.min(12 - startOffsetHours, res.durationMinutes / 60);
                    const leftPct = (startOffsetHours / 12) * 100;
                    const widthPct = Math.max(8, (durationHours / 12) * 100);
                    return (
                      <div
                        key={res.id}
                        title={`${res.customerName} — ${formatHourMinute(res.startHour, res.startMinute)}`}
                        style={{
                          position: 'absolute',
                          top: 4,
                          bottom: 4,
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          background: 'var(--warn-soft)',
                          border: '1px solid var(--warn)',
                          color: 'var(--warn-text)',
                          borderRadius: 6,
                          padding: '0 8px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          fontWeight: 600,
                          overflow: 'hidden',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {res.customerName}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <h3 className="sec-title">فهرست رزروهای فعال و تاریخچه</h3>
      <div className="panel-surface table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>ایستگاه</th>
              <th>مشتری</th>
              <th>موبایل</th>
              <th>ساعت شروع</th>
              <th>مدت</th>
              <th>بیعانه</th>
              <th>وضعیت</th>
              <th>اقدامات</th>
            </tr>
          </thead>
          <tbody>
            {metrics.reservations.map((res) => (
              <tr key={res.id}>
                <td style={{ fontWeight: 600 }}>{res.stationName}</td>
                <td>{res.customerName}</td>
                <td className="num ltr" style={{ textAlign: 'end' }}>
                  {toPersianDigits(res.customerMobile || '—')}
                </td>
                <td className="num ltr" style={{ textAlign: 'end' }}>
                  {formatHourMinute(res.startHour, res.startMinute)}
                </td>
                <td className="num">{toPersianDigits(res.durationMinutes)} دقیقه</td>
                <td className="num">{formatToman(res.depositToman)}</td>
                <td>
                  {res.status === 'CONFIRMED'
                    ? 'تأییدشده'
                    : res.status === 'CHECKED_IN'
                    ? 'تبدیل به سشن'
                    : res.status === 'NO_SHOW'
                    ? 'عدم حضور'
                    : 'لغوشده'}
                </td>
                <td>
                  {res.status === 'CONFIRMED' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          try {
                            await convertReservationToSession(res);
                            onConvertedToSession();
                          } catch (err) {
                            setFeedback(err instanceof Error ? err.message : 'خطا در شروع رزرو');
                          }
                        }}
                      >
                        شروع سشن
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => updateReservationStatus(res, 'NO_SHOW')}
                      >
                        عدم حضور
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => updateReservationStatus(res, 'CANCELED')}
                      >
                        لغو
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={modalOpen} title="ثبت رزرو جدید" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>ایستگاه</label>
              <select className="select" value={stationId} onChange={(e) => setStationId(e.target.value)}>
                {metrics.stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>مشتری باشگاه</label>
              <select className="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">مشتری جدید / مهمان</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!customerId && (
            <div className="form-grid">
              <div className="field">
                <label>نام مشتری</label>
                <input className="input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
              </div>
              <div className="field">
                <label>شماره موبایل</label>
                <input className="input num" value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} placeholder="0912..." />
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label>ساعت شروع (۱۲ الی ۲۳)</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <select className="select" value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>
                  {TIMELINE_HOURS.map((h) => (
                    <option key={h} value={h}>
                      ساعت {toPersianDigits(h)}
                    </option>
                  ))}
                </select>
                <select className="select" value={startMinute} onChange={(e) => setStartMinute(Number(e.target.value))}>
                  {[0, 15, 30, 45].map((m) => (
                    <option key={m} value={m}>
                      دقیقه {toPersianDigits(m)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label>مدت رزرو</label>
              <select className="select" value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))}>
                <option value={60}>۱ ساعت</option>
                <option value={120}>۲ ساعت</option>
                <option value={180}>۳ ساعت</option>
                <option value={240}>۴ ساعت</option>
              </select>
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>تعداد دسته</label>
              <select className="select" value={controllers} onChange={(e) => setControllers(Number(e.target.value) as 1 | 2 | 3 | 4)}>
                <option value={1}>۱ دسته</option>
                <option value={2}>۲ دسته</option>
                <option value={3}>۳ دسته</option>
                <option value={4}>۴ دسته</option>
              </select>
            </div>
            <div className="field">
              <label>بیعانه دریافتی (تومان)</label>
              <input className="input num" type="number" min={0} step={50000} value={depositToman} onChange={(e) => setDepositToman(Number(e.target.value))} />
            </div>
          </div>

          <div className="field">
            <label>یادداشت</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <button type="submit" className="btn btn-primary">
            ثبت رزرو
          </button>
        </form>
      </Modal>
    </div>
  );
}
