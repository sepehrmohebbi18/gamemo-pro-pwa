import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { verifyAuditChain } from '../services/auditLogService';
import { addShiftExpense, closeActiveShift } from '../services/sessionActions';
import { formatShamsiDateTime, formatToman, toPersianDigits } from '../utils/persian';
import type { Expense } from '../types/domain';

export function ShiftReportPage({
  metrics
}: {
  metrics: ReturnType<typeof import('../hooks/useShiftMetrics').useShiftMetrics>;
}) {
  const auditLogs = useLiveQuery(() => db.auditLogs.orderBy('sequenceNumber').reverse().limit(30).toArray(), []) ?? [];
  const [expTitle, setExpTitle] = useState('');
  const [expCat, setExpCat] = useState<Expense['category']>('BUFFET_RESTOCK');
  const [expAmount, setExpAmount] = useState(100000);
  const [expPaidFrom, setExpPaidFrom] = useState<Expense['paidFrom']>('CASH_DRAWER');

  const [countedCash, setCountedCash] = useState(metrics.expectedCashInDrawerToman);
  const [shiftNotes, setShiftNotes] = useState('');
  const [chainStatus, setChainStatus] = useState<string | null>(null);
  const [shiftClosedMsg, setShiftClosedMsg] = useState<string | null>(null);

  const buffetGrossProfit = metrics.settledBuffetToman - metrics.settledBuffetCogsToman;

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim() || expAmount <= 0) return;
    await addShiftExpense({
      title: expTitle,
      category: expCat,
      amountToman: expAmount,
      paidFrom: expPaidFrom
    });
    setExpTitle('');
  };

  const handleCloseShift = async () => {
    if (!metrics.activeShift) return;
    await closeActiveShift({
      shiftId: metrics.activeShift.id,
      actualCountedCashToman: countedCash,
      expectedCashToman: metrics.expectedCashInDrawerToman,
      posTotalToman: metrics.posSalesToman,
      cardToCardTotalToman: metrics.cardToCardSalesToman,
      walletUsedTotalToman: metrics.walletUsedToman,
      newCreditDebtToman: metrics.creditDebtToman,
      expensesCashToman: metrics.cashExpensesToman,
      notes: shiftNotes
    });
    setShiftClosedMsg('شیفت با موفقیت بسته شد و گزارش مغایرت در لاگ حسابرسی ثبت گردید.');
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">گزارش شیفت، مالی و لاگ حسابرسی</h2>
      </div>

      {shiftClosedMsg && <div className="alert-banner alert-info">{shiftClosedMsg}</div>}

      <section className="kpis">
        <div className="kpi">
          <div className="label">فروش تسویه‌شده شیفت</div>
          <div className="value num">
            {formatToman(metrics.settledTotalToman, false)} <small>تومان</small>
          </div>
          <div className="delta num">تعداد فاکتور: {toPersianDigits(metrics.shiftInvoices.length)}</div>
        </div>
        <div className="kpi">
          <div className="label">نقد مورد انتظار صندوق</div>
          <div className="value num">
            {formatToman(metrics.expectedCashInDrawerToman, false)} <small>تومان</small>
          </div>
          <div className="delta num">هزینه نقدی: {formatToman(metrics.cashExpensesToman)}</div>
        </div>
        <div className="kpi">
          <div className="label">کارتخوان + کارت‌به‌کارت</div>
          <div className="value num">
            {formatToman(metrics.posSalesToman + metrics.cardToCardSalesToman, false)} <small>تومان</small>
          </div>
          <div className="delta num">نسیه جدید: {formatToman(metrics.creditDebtToman)}</div>
        </div>
        <div className="kpi">
          <div className="label">سود ناخالص بوفه (فروش − WAC)</div>
          <div className="value num">
            {formatToman(buffetGrossProfit, false)} <small>تومان</small>
          </div>
          <div className="delta num">فروش بوفه: {formatToman(metrics.settledBuffetToman)}</div>
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16, marginBottom: 24 }}>
        {/* بستن شیفت */}
        <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>بستن صندوق و تسویه شیفت</h3>
          <div className="panel-surface-alt" style={{ fontSize: 13 }}>
            <div>تنخواه افتتاحیه: <b className="num">{formatToman(metrics.activeShift?.openingCashToman ?? 0)}</b></div>
            <div>دریافتی نقدی فاکتورها: <b className="num">{formatToman(metrics.cashSalesToman)}</b></div>
            <div>هزینه‌های نقدی: <b className="num">{formatToman(metrics.cashExpensesToman)}</b></div>
            <div style={{ marginTop: 6 }}>نقد مورد انتظار: <b className="num">{formatToman(metrics.expectedCashInDrawerToman)}</b></div>
          </div>
          <div className="field">
            <label>مبلغ نقد شمارش‌شده در صندوق (تومان)</label>
            <input
              className="input num"
              type="number"
              step={10000}
              value={countedCash}
              onChange={(e) => setCountedCash(Number(e.target.value))}
            />
          </div>
          <div style={{ fontSize: 14 }}>
            مغایرت صندوق:{' '}
            <b
              className="num"
              style={{
                color: countedCash - metrics.expectedCashInDrawerToman === 0 ? 'var(--ok-text)' : 'var(--warn-text)'
              }}
            >
              {formatToman(countedCash - metrics.expectedCashInDrawerToman)}
            </b>
          </div>
          <div className="field">
            <label>یادداشت پایان شیفت</label>
            <input className="input" value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!metrics.activeShift || metrics.activeShift.closedAtMs !== null}
            onClick={handleCloseShift}
          >
            {metrics.activeShift?.closedAtMs ? 'شیفت بسته شده است' : 'بستن قطعی شیفت'}
          </button>
        </div>

        {/* ثبت هزینه */}
        <div className="panel-surface" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>ثبت هزینه مجموعه (GM-10)</h3>
          <form onSubmit={handleAddExpense} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field">
              <label>شرح هزینه</label>
              <input className="input" value={expTitle} onChange={(e) => setExpTitle(e.target.value)} required placeholder="مثال: خرید آب‌معدنی" />
            </div>
            <div className="form-grid">
              <div className="field">
                <label>دسته‌بندی</label>
                <select className="select" value={expCat} onChange={(e) => setExpCat(e.target.value as Expense['category'])}>
                  <option value="BUFFET_RESTOCK">خرید بوفه</option>
                  <option value="EQUIPMENT_REPAIR">تعمیرات تجهیزات</option>
                  <option value="RENT_BILLS">اجاره و قبوض</option>
                  <option value="STAFF_SALARY">حقوق پرسنل</option>
                  <option value="OTHER">سایر</option>
                </select>
              </div>
              <div className="field">
                <label>مبلغ (تومان)</label>
                <input className="input num" type="number" step={5000} value={expAmount} onChange={(e) => setExpAmount(Number(e.target.value))} />
              </div>
            </div>
            <div className="field">
              <label>مبدأ پرداخت</label>
              <select className="select" value={expPaidFrom} onChange={(e) => setExpPaidFrom(e.target.value as Expense['paidFrom'])}>
                <option value="CASH_DRAWER">صندوق نقدی</option>
                <option value="BANK_CARD">کارت بانکی مجموعه</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary">
              ثبت هزینه
            </button>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {metrics.shiftExpenses.map((ex) => (
              <div key={ex.id} className="panel-surface-alt" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span>{ex.title}</span>
                <b className="num">{formatToman(ex.amountToman)}</b>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <h3 className="sec-title" style={{ margin: 0 }}>
          لاگ حسابرسی تغییرناپذیر (SHA-256 Hash Chain)
        </h3>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            const res = await verifyAuditChain();
            setChainStatus(
              res.valid
                ? `زنجیره هش کاملاً سالم است (${toPersianDigits(res.total)} رکورد بررسی شد).`
                : `خطای یکپارچگی در ردیف ${toPersianDigits(res.brokenAtSeq ?? 0)}!`
            );
          }}
        >
          بررسی یکپارچگی زنجیره هش
        </button>
      </div>

      {chainStatus && <div className="alert-banner alert-info">{chainStatus}</div>}

      <div className="panel-surface table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>زمان</th>
              <th>اپراتور</th>
              <th>سطح</th>
              <th>شرح رویداد</th>
              <th>هش</th>
            </tr>
          </thead>
          <tbody>
            {auditLogs.map((log) => (
              <tr key={log.id}>
                <td className="num">{toPersianDigits(log.sequenceNumber)}</td>
                <td className="num">{formatShamsiDateTime(log.timestampMs)}</td>
                <td>{log.operatorName}</td>
                <td>
                  <span className={`status-pill ${log.severity === 'CRITICAL_FRAUD' ? 'st-busy' : log.severity === 'WARNING' ? 'st-res' : 'st-free'}`}>
                    {log.severity === 'CRITICAL_FRAUD' ? 'ضدتقلب' : log.severity === 'WARNING' ? 'هشدار' : 'عادی'}
                  </span>
                </td>
                <td>{log.description}</td>
                <td className="num ltr" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {log.currentHash.slice(0, 12)}…
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
