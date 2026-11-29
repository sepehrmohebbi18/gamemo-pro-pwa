import { useMemo, useState } from 'react';
import { db } from '../db/schema';
import { calculateSessionBilling, getSessionActiveElapsedMs } from '../services/billingEngine';
import { convertReservationToSession, togglePauseSession } from '../services/sessionActions';
import {
  formatDurationClock,
  formatHourMinute,
  formatShortHourMin,
  formatToman,
  toPersianDigits
} from '../utils/persian';
import type { GameSession, Station } from '../types/domain';
import { StationStatusBadge } from '../components/PlayStationIcons';
import { ManageSessionModal, QuickBuffetModal } from '../components/SessionManageModals';

interface BoardPageProps {
  nowMs: number;
  metrics: ReturnType<typeof import('../hooks/useShiftMetrics').useShiftMetrics>;
  onOpenStartModal: (station: Station | null) => void;
  onGoToCheckout: (sessionId: string) => void;
  onGoToReservations: () => void;
  onGoToPos: () => void;
}

export function BoardPage({
  nowMs,
  metrics,
  onOpenStartModal,
  onGoToCheckout,
  onGoToReservations,
  onGoToPos
}: BoardPageProps) {
  const [filter, setFilter] = useState<'ALL' | 'PS5' | 'PC' | 'VIP' | 'BUSY'>('ALL');
  const [buffetSession, setBuffetSession] = useState<GameSession | null>(null);
  const [manageTarget, setManageTarget] = useState<{ station: Station; session: GameSession } | null>(null);

  const sessionMap = useMemo(() => new Map(metrics.sessions.map((s) => [s.id, s])), [metrics.sessions]);
  const reservationMap = useMemo(
    () => new Map(metrics.reservations.map((r) => [r.id, r])),
    [metrics.reservations]
  );

  const filteredStations = metrics.stations.filter((st) => {
    if (filter === 'PS5') return st.category === 'PS5';
    if (filter === 'PC') return st.category === 'PC';
    if (filter === 'VIP') return st.category === 'VIP';
    if (filter === 'BUSY') return st.activeSessionId !== null;
    return true;
  });

  const freeStations = metrics.stations.filter((s) => s.status === 'FREE');
  const fraudStations = metrics.stations.filter((s) => s.hardwareState.unregisteredOnSinceMs !== null);

  return (
    <div>
      {fraudStations.length > 0 && (
        <div className="alert-banner alert-danger">
          <span>
            هشدار ضدتقلب سخت‌افزار: مصرف برق غیرمجاز در{' '}
            {fraudStations.map((s) => s.name).join('، ')} بدون سشن ثبت‌شده تشخیص داده شد.
          </span>
        </div>
      )}

      {metrics.qrOrders.length > 0 && (
        <div className="alert-banner alert-info">
          <span>
            <b className="num">{toPersianDigits(metrics.qrOrders.length)}</b> سفارش بوفه از QR سر میز در انتظار تأیید است.
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onGoToPos}>
            مشاهده در صندوق بوفه
          </button>
        </div>
      )}

      <section className="kpis">
        <div className="kpi">
          <div className="label">فروش شیفت (تسویه + جاری)</div>
          <div className="value num">
            {formatToman(metrics.totalShiftRevenueToman, false)} <small>تومان</small>
          </div>
          <div className="delta num">
            تسویه‌شده: {formatToman(metrics.settledTotalToman)}
          </div>
        </div>
        <div className="kpi">
          <div className="label">سشن فعال</div>
          <div className="value num">
            {toPersianDigits(metrics.occupiedCount)}{' '}
            <small>از {toPersianDigits(metrics.totalStationsCount)} ایستگاه</small>
          </div>
          <div className="delta num">{toPersianDigits(metrics.confirmedReservations.length)} رزرو پیش رو</div>
        </div>
        <div className="kpi">
          <div className="label">میانگین سشن فعال</div>
          <div className="value num ltr">{formatShortHourMin(metrics.averageSessionMinutes)}</div>
          <div className="delta">ساعت : دقیقه</div>
        </div>
        <div className="kpi">
          <div className="label">فروش بوفه شیفت</div>
          <div className="value num">
            {formatToman(metrics.totalShiftBuffetToman, false)} <small>تومان</small>
          </div>
          <div className="delta num">جاری سشن‌ها: {formatToman(metrics.runningBuffetToman)}</div>
        </div>
      </section>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
        <h2 className="sec-title" style={{ margin: 0 }}>
          ایستگاه‌ها{' '}
          <small>
            <span className="num">{toPersianDigits(metrics.totalStationsCount)}</span> ایستگاه —{' '}
            <span className="num">{toPersianDigits(metrics.stations.filter((s) => s.category === 'PS5').length)}</span>{' '}
            پلی‌استیشن،{' '}
            <span className="num">{toPersianDigits(metrics.stations.filter((s) => s.category === 'PC').length)}</span>{' '}
            کامپیوتر،{' '}
            <span className="num">{toPersianDigits(metrics.stations.filter((s) => s.category === 'VIP').length)}</span>{' '}
            اتاق وی‌آی‌پی
          </small>
        </h2>

        <div className="tabs-row" style={{ marginBottom: 0 }}>
          {[
            { key: 'ALL', label: 'همه' },
            { key: 'BUSY', label: 'در حال بازی' },
            { key: 'PS5', label: 'پلی‌استیشن' },
            { key: 'PC', label: 'کامپیوتر' },
            { key: 'VIP', label: 'اتاق وی‌آی‌پی' }
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              className={`tab-pill ${filter === t.key ? 'active' : ''}`}
              onClick={() => setFilter(t.key as typeof filter)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <section className="stations-grid">
        {filteredStations.map((st) => {
          const session = st.activeSessionId ? sessionMap.get(st.activeSessionId) : undefined;
          const reservation = st.activeReservationId ? reservationMap.get(st.activeReservationId) : undefined;
          const tariff = metrics.tariffMap.get(st.tariffId);

          const cardClass =
            st.status === 'FREE'
              ? 'station-card is-free'
              : st.status === 'RESERVED' || st.status === 'PAUSED'
              ? 'station-card is-res'
              : st.status === 'CLOSED'
              ? 'station-card is-off'
              : 'station-card';

          const billing = session ? calculateSessionBilling(session, tariff, nowMs) : null;
          const elapsedMs = session ? getSessionActiveElapsedMs(session, nowMs) : 0;

          return (
            <article key={st.id} className={cardClass}>
              <div className="card-top">
                <div>
                  <div className="st-name">{st.name}</div>
                  <div className="st-type">{st.subtitle}</div>
                </div>
                <StationStatusBadge status={st.status} />
              </div>

              {session && billing ? (
                <>
                  <div className="customer-row">
                    <div>
                      <span className="meta-label">مشتری</span>
                      {session.customerName}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                      onClick={() => setManageTarget({ station: st, session })}
                    >
                      مدیریت
                    </button>
                  </div>

                  <div className="timer-pill">
                    <div className="t num ltr">{formatDurationClock(elapsedMs)}</div>
                    <div className="cap">
                      {session.status === 'PAUSED'
                        ? 'تایمر متوقف شده است'
                        : session.mode === 'PREPAID_TIME' && session.prepaidLimitMinutes
                        ? `زمان‌دار (${toPersianDigits(session.prepaidLimitMinutes)} دقیقه)`
                        : 'زمان سپری‌شده — ساعت : دقیقه : ثانیه'}
                    </div>
                  </div>

                  <div className="amounts-row">
                    <span>
                      کنسول <b className="num">{formatToman(billing.finalRoundedToman + billing.specialServicesToman, false)}</b>
                    </span>
                    <span>
                      بوفه <b className="num">{formatToman(billing.buffetTotalToman, false)}</b>
                    </span>
                    <span>
                      جمع <b className="num">{formatToman(billing.grandTotalToman)}</b>
                    </span>
                  </div>

                  <div className="card-actions">
                    <button type="button" className="btn btn-primary" onClick={() => onGoToCheckout(session.id)}>
                      تسویه
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setBuffetSession(session)}>
                      + بوفه
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => togglePauseSession(session, st)}
                    >
                      {session.status === 'PAUSED' ? 'ادامه' : 'توقف'}
                    </button>
                  </div>
                </>
              ) : st.status === 'RESERVED' && reservation ? (
                <>
                  <div className="customer-row">
                    <div>
                      <span className="meta-label">مشتری</span>
                      {reservation.customerName}
                    </div>
                  </div>
                  <div className="timer-pill">
                    <div className="t num ltr">{formatHourMinute(reservation.startHour, reservation.startMinute)}</div>
                    <div className="cap">شروع رزرو — امروز</div>
                  </div>
                  <div className="amounts-row">
                    <span>
                      مدت رزرو <b className="num">{toPersianDigits(Math.round(reservation.durationMinutes / 60))} ساعت</b>
                    </span>
                    <span>
                      بیعانه <b className="num">{formatToman(reservation.depositToman)}</b>
                    </span>
                  </div>
                  <div className="card-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => convertReservationToSession(reservation)}
                    >
                      شروع رزرو
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onGoToReservations}>
                      جزئیات
                    </button>
                  </div>
                </>
              ) : st.status === 'CLOSED' ? (
                <>
                  <div className="customer-row">
                    <div>
                      <span className="meta-label">وضعیت</span>
                      {st.closedReason || 'خارج از سرویس'}
                    </div>
                  </div>
                  <div className="timer-pill">
                    <div className="t num ltr">--:--:--</div>
                    <div className="cap">—</div>
                  </div>
                  <div className="amounts-row">
                    <span>غیرفعال برای نگهداری</span>
                  </div>
                  <div className="card-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => db.stations.update(st.id, { status: 'FREE', closedReason: undefined, updatedAt: Date.now() })}
                    >
                      فعال‌سازی
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="customer-row">
                    <div>
                      <span className="meta-label">مشتری</span>
                      —
                    </div>
                  </div>
                  <div className="timer-pill">
                    <div className="t num ltr">۰۰:۰۰:۰۰</div>
                    <div className="cap">آماده شروع</div>
                  </div>
                  <div className="amounts-row">
                    <span>
                      تعرفه ساعتی <b className="num">{formatToman(tariff?.ratesPerHour[1] ?? 120000)}</b>
                    </span>
                  </div>
                  <div className="card-actions">
                    <button type="button" className="btn btn-primary" onClick={() => onOpenStartModal(st)}>
                      شروع بازی
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onGoToReservations}>
                      رزرو
                    </button>
                  </div>
                </>
              )}

              <div className="led-bar" />
            </article>
          );
        })}
      </section>

      <QuickBuffetModal open={Boolean(buffetSession)} session={buffetSession} onClose={() => setBuffetSession(null)} />
      <ManageSessionModal
        open={Boolean(manageTarget)}
        station={manageTarget?.station ?? null}
        session={manageTarget?.session ?? null}
        tariff={manageTarget ? metrics.tariffMap.get(manageTarget.station.tariffId) : undefined}
        freeStations={freeStations}
        onClose={() => setManageTarget(null)}
      />
    </div>
  );
}
