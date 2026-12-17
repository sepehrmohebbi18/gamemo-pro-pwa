import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { calculateSessionBilling } from '../services/billingEngine';
import { calculateDongWithBuffet } from '../services/dongCalculator';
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
  // Buffet unit assignment per product: assignedQty[personIndex]. Default: all on person 1.
  const [buffetAssignments, setBuffetAssignments] = useState<Record<string, number[]>>({});
  const [cashToman, setCashToman] = useState<number>(0);
  const [posToman, setPosToman] = useState<number>(0);
  const [cardToCardToman, setCardToCardToman] = useState<number>(0);
  const [walletToman, setWalletToman] = useState<number>(0);
  const [creditDebtToman, setCreditDebtToman] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);

  const payable = billing ? Math.max(0, billing.grandTotalToman - discountToman) : 0;

  const genericNames = ['مشتری عبوری', 'مشتری', 'مهمان', ''];
  const savedName = currentCustomer?.fullName?.trim();
  const sessionName = currentSession?.customerName?.trim() ?? '';
  const firstPersonLabel =
    savedName || (genericNames.includes(sessionName) ? `مشتری ${toPersianDigits(1)}` : sessionName);
  const peopleLabels = Array.from({ length: dongPeople }, (_, i) =>
    i === 0 ? firstPersonLabel : `مشتری ${toPersianDigits(i + 1)}`
  );

  const normalizeAssignment = (productId: string, qty: number): number[] => {
    const raw = buffetAssignments[productId] ?? [];
    const assigned = Array.from({ length: dongPeople }, (_, i) => Math.max(0, Math.floor(raw[i] ?? 0)));
    const sum = assigned.reduce((a, b) => a + b, 0);
    if (sum > qty) {
      let excess = sum - qty;
      for (let i = dongPeople - 1; i >= 0 && excess > 0; i--) {
        const take = Math.min(assigned[i], excess);
        assigned[i] -= take;
        excess -= take;
      }
    } else if (sum < qty) {
      assigned[0] += qty - sum;
    }
    return assigned;
  };

  const moveBuffetUnit = (productId: string, qty: number, personIdx: number, delta: 1 | -1) => {
    const assigned = normalizeAssignment(productId, qty);
    if (delta === 1) {
      // Take one unit from person 1 if possible, otherwise from whoever holds the most.
      let donor = -1;
      if (personIdx !== 0 && assigned[0] > 0) donor = 0;
      else {
        let best = 0;
        assigned.forEach((count, i) => {
          if (i !== personIdx && count > best) { best = count; donor = i; }
        });
      }
      if (donor === -1) return;
      assigned[donor] -= 1;
      assigned[personIdx] += 1;
    } else {
      if (assigned[personIdx] === 0) return;
      const recipient = personIdx === 0 ? 1 : 0;
      if (recipient >= dongPeople) return;
      assigned[personIdx] -= 1;
      assigned[recipient] += 1;
    }
    setBuffetAssignments((prev) => ({ ...prev, [productId]: assigned }));
  };

  const dong = calculateDongWithBuffet({
    gameTotalToman: billing ? billing.finalRoundedToman + billing.specialServicesToman : 0,
    discountToman,
    peopleLabels,
    buffetItems: (currentSession?.buffetItems ?? []).map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      unitPrice: item.unitPrice,
      assignedQty: normalizeAssignment(item.productId, item.qty)
    }))
  });
  const dongPersonsTotal = dong.amountsToman.reduce((a, b) => a + b, 0);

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
    setBuffetAssignments({});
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
        dongBreakdown: dong,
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
        <div className="cards-grid">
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
                <span>سهم بازی هر نفر (دقیق):</span>
                <b className="num">{formatToman(dong.perPersonExactToman)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, marginTop: 4 }}>
                <span>سهم بازی رند به بالا (گام ۱٬۰۰۰):</span>
                <b className="num" style={{ color: 'var(--accent)' }}>
                  {formatToman(dong.perPersonRoundedUpToman)}
                </b>
              </div>

              {dongPeople > 1 && currentSession.buffetItems.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>بوفه هر نفر</div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 10 }}>
                    پیش‌فرض همه اقلام روی نفر اول است. با دکمه + زیر اسم هر نفر، یک عدد از آن قلم به او
                    منتقل می‌شود و با دکمه − یک عدد از او کم می‌شود.
                  </div>
                  {currentSession.buffetItems.map((item) => {
                    const assigned = normalizeAssignment(item.productId, item.qty);
                    return (
                      <div key={item.productId} style={{ marginBottom: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                          <span>
                            {item.name} × <span className="num">{toPersianDigits(item.qty)}</span>
                          </span>
                          <b className="num">{formatToman(item.unitPrice)} / عدد</b>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {peopleLabels.map((label, personIdx) => (
                            <div
                              key={personIdx}
                              style={{
                                flex: '1 1 140px',
                                border: '1px solid var(--surface-border)',
                                borderRadius: 10,
                                padding: '6px 8px'
                              }}
                            >
                              <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>{label}</div>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                <button
                                  type="button"
                                  aria-label={`کم کردن یک ${item.name} از ${label}`}
                                  disabled={assigned[personIdx] === 0}
                                  onClick={() => moveBuffetUnit(item.productId, item.qty, personIdx, -1)}
                                  style={{ minWidth: 44, minHeight: 44, fontSize: 18, borderRadius: 8 }}
                                >
                                  −
                                </button>
                                <b className="num" style={{ fontSize: 16 }}>
                                  {toPersianDigits(assigned[personIdx])}
                                </b>
                                <button
                                  type="button"
                                  aria-label={`اضافه کردن یک ${item.name} به ${label}`}
                                  disabled={assigned[personIdx] >= item.qty}
                                  onClick={() => moveBuffetUnit(item.productId, item.qty, personIdx, 1)}
                                  style={{ minWidth: 44, minHeight: 44, fontSize: 18, borderRadius: 8 }}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div style={{ marginTop: 14, borderTop: '1px solid var(--surface-border)', paddingTop: 10 }}>
                {(dong.persons ?? []).map((person, i) => (
                  <div key={i} style={{ padding: '6px 0', borderBottom: '1px dashed var(--surface-border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                      <b>{person.label}</b>
                      <b className="num" style={{ color: 'var(--accent)' }}>
                        {formatToman(person.totalToman)}
                      </b>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>
                      سهم بازی <span className="num">{formatToman(person.gameShareToman)}</span>
                      {' + بوفه '}
                      <span className="num">{formatToman(person.buffetShareToman)}</span>
                      {person.buffetItems.length > 0 &&
                        ` (${person.buffetItems.map((b) => `${b.name} × ${toPersianDigits(b.qty)}`).join('، ')})`}
                    </div>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 8 }}>
                  <span>جمع سهم همه نفرها:</span>
                  <b className="num">{formatToman(dongPersonsTotal)}</b>
                </div>
                {dong.roundingExtraToman > 0 && (
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                    شامل مابه‌التفاوت رند سهم بازی: <span className="num">{formatToman(dong.roundingExtraToman)}</span>
                  </div>
                )}
              </div>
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
