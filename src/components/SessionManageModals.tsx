import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import {
  addSpecialServiceToSession,
  attachBuffetItemsToSession,
  cancelSessionWithAudit,
  changeSessionControllers,
  extendPrepaidSession,
  transferSessionToStation
} from '../services/sessionActions';
import { formatToman, toPersianDigits } from '../utils/persian';
import type { GameSession, Station, Tariff } from '../types/domain';
import { Modal } from './Modal';

export function QuickBuffetModal({
  open,
  session,
  onClose
}: {
  open: boolean;
  session: GameSession | null;
  onClose: () => void;
}) {
  const products = useLiveQuery(() => db.buffetProducts.toArray(), []) ?? [];
  const [cart, setCart] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  const adjust = (id: string, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, (prev[id] ?? 0) + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  };

  const handleSave = async () => {
    if (!session || saving) return;
    const entries = Object.entries(cart)
      .map(([id, qty]) => ({ product: products.find((p) => p.id === id)!, qty }))
      .filter((x) => x.product && x.qty > 0);
    if (entries.length === 0) return;

    setSaving(true);
    try {
      await attachBuffetItemsToSession(session.id, entries);
      setCart({});
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title={`افزودن بوفه به ${session?.stationName ?? ''}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {products.map((p) => {
          const qty = cart[p.id] ?? 0;
          return (
            <div
              key={p.id}
              className="panel-surface-alt"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
            >
              <div>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                  <span className="num">{formatToman(p.salePrice)}</span> — موجودی:{' '}
                  <span className="num">{toPersianDigits(p.stockQty)}</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjust(p.id, -1)}>
                  −
                </button>
                <span className="num" style={{ minWidth: 24, textAlign: 'center', fontWeight: 700 }}>
                  {toPersianDigits(qty)}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={qty >= p.stockQty}
                  onClick={() => adjust(p.id, 1)}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            بستن
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={Object.keys(cart).length === 0 || saving}
            onClick={handleSave}
          >
            ثبت روی فاکتور سشن
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ManageSessionModal({
  open,
  station,
  session,
  tariff,
  freeStations,
  onClose
}: {
  open: boolean;
  station: Station | null;
  session: GameSession | null;
  tariff: Tariff | undefined;
  freeStations: Station[];
  onClose: () => void;
}) {
  const [targetStationId, setTargetStationId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  if (!station || !session) return null;

  return (
    <Modal open={open} title={`مدیریت سشن — ${station.name}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="panel-surface-alt">
          <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>تغییر تعداد دسته حین بازی (ثبت سگمنت جدید)</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {([1, 2, 3, 4] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`btn btn-sm ${session.currentControllers === cnt ? 'btn-primary' : 'btn-ghost'}`}
                onClick={async () => {
                  await changeSessionControllers(session, station, cnt);
                }}
              >
                {toPersianDigits(cnt)} دسته
              </button>
            ))}
          </div>
        </div>

        {tariff && tariff.specialServices.length > 0 && (
          <div className="panel-surface-alt">
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>افزودن خدمات ویژه</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tariff.specialServices.map((srv) => (
                <div key={srv.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span>
                    {srv.name}{' '}
                    <small style={{ color: 'var(--text-2)' }}>
                      ({formatToman(srv.unitPrice)} / {srv.pricingMode === 'HOURLY' ? 'ساعتی' : 'مقطوع'})
                    </small>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await addSpecialServiceToSession(session.id, srv);
                    }}
                  >
                    + افزودن
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="panel-surface-alt">
          <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>تمدید زمان پیش‌پرداخت</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[30, 60, 120].map((mins) => (
              <button
                key={mins}
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  await extendPrepaidSession(session, station, mins);
                  onClose();
                }}
              >
                + {toPersianDigits(mins)} دقیقه
              </button>
            ))}
          </div>
        </div>

        <div className="panel-surface-alt">
          <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>انتقال سشن به ایستگاه دیگر</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <select className="select" value={targetStationId} onChange={(e) => setTargetStationId(e.target.value)}>
              <option value="">انتخاب ایستگاه آزاد...</option>
              {freeStations.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!targetStationId}
              onClick={async () => {
                const target = freeStations.find((s) => s.id === targetStationId);
                if (!target) return;
                await transferSessionToStation(session, station, target);
                onClose();
              }}
            >
              انتقال
            </button>
          </div>
        </div>

        {!showCancelConfirm ? (
          <button type="button" className="btn btn-danger" onClick={() => setShowCancelConfirm(true)}>
            لغو سشن (ثبت در لاگ حسابرسی)
          </button>
        ) : (
          <div className="panel-surface-alt" style={{ borderColor: 'rgba(229,72,77,0.4)' }}>
            <div className="field" style={{ marginBottom: 10 }}>
              <label>علت لغو سشن (اجباری برای لاگ حسابرسی)</label>
              <input
                className="input"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="مثال: اشتباه در انتخاب ایستگاه"
              />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  await cancelSessionWithAudit(session, station, cancelReason);
                  onClose();
                }}
              >
                تأیید لغو قطعی
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCancelConfirm(false)}>
                انصراف
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
