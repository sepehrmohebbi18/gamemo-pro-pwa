import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { calculateSessionBilling } from '../services/billingEngine';
import { calculateDong } from '../services/dongCalculator';
import { settleSessionAndCreateInvoice } from '../services/sessionActions';
import { formatShamsiDateTime, formatToman, toPersianDigits } from '../utils/persian';

interface CheckoutPageProps {
  nowMs: number;
  selectedSessionId: string | null;
  onSelectSession: (id: string | null) => void;
  metrics: ReturnType<typeof import('../hooks/useShiftMetrics').useShiftMetrics>;
  onSettled?: () => void;
}

export function CheckoutPage({ nowMs, selectedSessionId, onSelectSession, metrics, onSettled }: CheckoutPageProps) {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const activeSessions = metrics.activeSessions;

  const currentSession =
    activeSessions.find((s) => s.id === selectedSessionId) ??
    activeSessions.find((s) => s.id === 'sess_ps5_3_ref') ??
    activeSessions[0] ??
    null;

  const currentStation = currentSession ? metrics.stations.find((st) => st.id === currentSession.stationId) : undefined;
  const currentTariff = currentStation ? metrics.tariffMap.get(currentStation.tariffId) : undefined;
  const currentCustomer = currentSession?.customerId
    ? customers.find((c) => c.id === currentSession.customerId)
    : undefined;

  const billing = currentSession ? calculateSessionBilling(currentSession, currentTariff, nowMs) : null;

  const [discountToman, setDiscountToman] = useState<number>(0);
  const [dongPeople, setDongPeople] = useState<number>(4);
  const [cashToman, setCashToman] = useState<number>(0);
  const [posToman, setPosToman] = useState<number>(0);
  const [cardToCardToman, setCardToCardToman] = useState<number>(0);
  const [walletToman, setWalletToman] = useState<number>(0);
  const [creditDebtToman, setCreditDebtToman] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);

  const payable = billing ? Math.max(0, billing.grandTotalToman - discountToman) : 0;
  const dong = calculateDong(payable, dongPeople);

  useEffect(() => {
    if (!currentSession || !billing) return;
    const defaultDisc = currentSession.defaultDiscountToman ?? 0;
    const nextPayable = Math.max(0, billing.grandTotalToman - defaultDisc);
    setDiscountToman(defaultDisc);
    setCashToman(0);
    setPosToman(nextPayable);
    setCardToCardToman(0);
    setWalletToman(0);
    setCreditDebtToman(0);
    setErrorMsg(null);
  }, [currentSession?.id]);

  const paidSum = cashToman + posToman + cardToCardToman + walletToman + creditDebtToman;
  const remaining = payable - paidSum;

  const fillFull = (channel: 'CASH' | 'POS' | 'CARD' | 'WALLET' | 'CREDIT') => {
    setCashToman(channel === 'CASH' ? payable : 0);
    setPosToman(channel === 'POS' ? payable : 0);
    setCardToCardToman(channel === 'CARD' ? payable : 0);
    setWalletToman(channel === 'WALLET' ? payable : 0);
    setCreditDebtToman(channel === 'CREDIT' ? payable : 0);
  };

  const handleSettle = async () => {
    if (!currentSession || !currentStation || settling) return;
    if (remaining !== 0) {
      setErrorMsg('جمع پرداخت‌های پنج‌گانه باید دقیقاً برابر مبلغ قابل پرداخت باشد.');
      return;
    }
    setErrorMsg(null);
    setSettling(true);
    try {
      const inv = await settleSessionAndCreateInvoice({
        session: currentSession,
        station: currentStation,
        tariff: currentTariff,
        discountToman,
        dongPeople,
        payments: {
          cashToman,
          posToman,
          cardToCardToman,
          walletDeductToman: walletToman,
          creditDebtToman
        }
      });
      setSuccessMsg(`فاکتور ${inv.invoiceNumber} با موفقیت صادر و دستگاه خاموش شد.`);
      onSelectSession(null);
      if (onSettled) onSettled();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در تسویه سشن');
    } finally {
      setSettling(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">تسویه و صورت‌حساب</h2>
      </div>

      {successMsg && <div className="alert-banner alert-info">{successMsg}</div>}
      {errorMsg && <div className="alert-banner alert-danger">{errorMsg}</div>}

      <div className="tabs-row">
        {activeSessions.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`tab-pill ${currentSession?.id === s.id ? 'active' : ''}`}
            onClick={() => onSelectSession(s.id)}
          >
            {s.stationName} — {s.customerName}
          </button>
        ))}
      </div>

      {!currentSession || !billing ? (
        <div className="panel-surface">در حال حاضر هیچ سشن فعالی برای تسویه وجود ندارد.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16 }}>
          {/* ستون صورت‌حساب */}
          <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: 18, fontWeight: 700 }}>{currentSession.stationName}</h3>
                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                  مشتری: {currentSession.customerName} — مدت فعال:{' '}
                  <span className="num">{toPersianDigits(billing.totalActiveMinutes)}</span> دقیقه
                </div>
              </div>
              {currentCustomer && (
                <span className="chip">
                  کیف پول <b className="num">{formatToman(currentCustomer.walletBalanceToman)}</b>
                </span>
              )}
            </div>

            <div className="panel-surface-alt">
              <div style={{ fontWeight: 600, marginBottom: 8 }}>ریز سگمنت‌های بازی</div>
              {billing.segmentsBreakdown.map((seg, i) => (
                <div key={seg.segmentId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0' }}>
                  <span>
                    سگمنت {toPersianDigits(i + 1)} ({toPersianDigits(seg.controllers)} دسته —{' '}
                    <span className="num">{toPersianDigits(seg.activeMinutes)}</span> دقیقه)
                  </span>
                  <b className="num">{formatToman(seg.costToman)}</b>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--surface-border)', paddingTop: 8, marginTop: 8 }}>
                <span>مبلغ کنسول (نهایی رندشده)</span>
                <b className="num">{formatToman(billing.finalRoundedToman + billing.specialServicesToman)}</b>
              </div>
            </div>

            <div className="panel-surface-alt">
              <div style={{ fontWeight: 600, marginBottom: 8 }}>اقلام بوفه</div>
              {currentSession.buffetItems.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-3)' }}>اقلام بوفه ثبت نشده است.</div>
              ) : (
                currentSession.buffetItems.map((item) => (
                  <div key={item.productId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '4px 0' }}>
                    <span>
                      {item.name} × <span className="num">{toPersianDigits(item.qty)}</span>
                    </span>
                    <b className="num">{formatToman(item.unitPrice * item.qty)}</b>
                  </div>
                ))
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--surface-border)', paddingTop: 8, marginTop: 8 }}>
                <span>جمع بوفه</span>
                <b className="num">{formatToman(billing.buffetTotalToman)}</b>
              </div>
            </div>

            <div className="panel-surface-alt">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span>جمع کل</span>
                <b className="num">{formatToman(billing.grandTotalToman)}</b>
              </div>
              <div className="field" style={{ marginBottom: 10 }}>
                <label>تخفیف (تومان)</label>
                <input
                  className="input num"
                  type="number"
                  min={0}
                  max={billing.grandTotalToman}
                  step={1000}
                  value={discountToman}
                  onChange={(e) => setDiscountToman(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18, fontWeight: 800 }}>
                <span>قابل پرداخت</span>
                <span className="num" style={{ color: 'var(--ok-text)' }}>
                  {formatToman(payable)}
                </span>
              </div>
            </div>
          </div>

          {/* ستون دُنگ و پرداخت ترکیبی */}
          <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="panel-surface-alt">
              <div style={{ fontWeight: 700, marginBottom: 8 }}>محاسبه‌گر دُنگ (۱ الی ۱۰ نفر)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`tab-pill ${dongPeople === n ? 'active' : ''}`}
                    onClick={() => setDongPeople(n)}
                  >
                    {toPersianDigits(n)} نفر
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span>سهم دقیق هر نفر:</span>
                <b className="num">{formatToman(dong.perPersonExactToman)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, marginTop: 4 }}>
                <span>سهم رند به بالا (گام ۱٬۰۰۰):</span>
                <b className="num" style={{ color: 'var(--accent)' }}>
                  {formatToman(dong.perPersonRoundedUpToman)}
                </b>
              </div>
              {dong.roundingExtraToman > 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                  مابه التفاوت رند: <span className="num">{formatToman(dong.roundingExtraToman)}</span>
                </div>
              )}
            </div>

            <div className="panel-surface-alt">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontWeight: 700 }}>پرداخت ترکیبی پنج‌کاناله</span>
                <span className="num" style={{ fontSize: 13, color: remaining === 0 ? 'var(--ok-text)' : 'var(--warn-text)' }}>
                  مانده: {formatToman(remaining)}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => fillFull('POS')}>
                  کل مبلغ کارتخوان
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => fillFull('CASH')}>
                  کل مبلغ نقد
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => fillFull('CARD')}>
                  کارت‌به‌کارت
                </button>
                {currentCustomer && (
                  <>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => fillFull('WALLET')}>
                      کیف پول
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => fillFull('CREDIT')}>
                      نسیه
                    </button>
                  </>
                )}
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>نقد (تومان)</label>
                  <input className="input num" type="number" min={0} step={1000} value={cashToman} onChange={(e) => setCashToman(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>کارتخوان (POS)</label>
                  <input className="input num" type="number" min={0} step={1000} value={posToman} onChange={(e) => setPosToman(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>کارت‌به‌کارت</label>
                  <input className="input num" type="number" min={0} step={1000} value={cardToCardToman} onChange={(e) => setCardToCardToman(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>کسر از کیف پول</label>
                  <input
                    className="input num"
                    type="number"
                    min={0}
                    step={1000}
                    disabled={!currentCustomer}
                    value={walletToman}
                    onChange={(e) => setWalletToman(Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label>ثبت نسیه مشتری</label>
                  <input
                    className="input num"
                    type="number"
                    min={0}
                    step={1000}
                    disabled={!currentCustomer}
                    value={creditDebtToman}
                    onChange={(e) => setCreditDebtToman(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={remaining !== 0 || settling}
              onClick={handleSettle}
            >
              {settling ? 'در حال ثبت فاکتور...' : `ثبت قطعی تسویه (${formatToman(payable)})`}
            </button>
          </div>
        </div>
      )}

      <h3 className="sec-title" style={{ marginTop: 28 }}>
        فاکتورهای صادرشده اخیر
      </h3>
      <div className="panel-surface table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>شماره فاکتور</th>
              <th>ایستگاه / نوع</th>
              <th>مشتری</th>
              <th>کنسول</th>
              <th>بوفه</th>
              <th>خالص</th>
              <th>زمان</th>
            </tr>
          </thead>
          <tbody>
            {metrics.invoices
              .slice()
              .sort((a, b) => b.createdAtMs - a.createdAtMs)
              .slice(0, 10)
              .map((inv) => (
                <tr key={inv.id}>
                  <td className="num">{inv.invoiceNumber}</td>
                  <td>{inv.stationName}</td>
                  <td>{inv.customerName}</td>
                  <td className="num">{formatToman(inv.gameRoundedToman + inv.specialServicesToman)}</td>
                  <td className="num">{formatToman(inv.buffetTotalToman)}</td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {formatToman(inv.totalPayableToman)}
                  </td>
                  <td className="num">{formatShamsiDateTime(inv.createdAtMs)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
