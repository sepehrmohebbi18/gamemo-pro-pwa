import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { chargeCustomerWallet } from '../services/sessionActions';
import { formatDurationText, formatShamsiDateTime, formatToman, generateId, normalizeIranMobile, toPersianDigits } from '../utils/persian';
import type { Customer } from '../types/domain';
import { Modal } from '../components/Modal';

export function CustomersPage() {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const ledger = useLiveQuery(() => db.walletLedger.orderBy('createdAtMs').reverse().limit(40).toArray(), []) ?? [];
  const staff = useLiveQuery(() => db.staff.toArray(), []) ?? [];
  const controllers = useLiveQuery(() => db.controllers.toArray(), []) ?? [];
  const rentals = useLiveQuery(() => db.rentals.toArray(), []) ?? [];

  const [tab, setTab] = useState<'CUSTOMERS' | 'LEDGER' | 'STAFF' | 'ASSETS'>('CUSTOMERS');
  const [search, setSearch] = useState('');
  const [chargeTarget, setChargeTarget] = useState<Customer | null>(null);
  const [chargeAmount, setChargeAmount] = useState(200000);
  const [chargeBonus, setChargeBonus] = useState(20000);
  const [chargeMethod, setChargeMethod] = useState<'POS' | 'CASH' | 'CARD_TO_CARD'>('POS');

  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [birthDateShamsi, setBirthDateShamsi] = useState('');
  const [debtLimit, setDebtLimit] = useState(500000);

  const filteredCustomers = customers.filter(
    (c) =>
      c.fullName.includes(search) ||
      c.subscriptionCode.toLowerCase().includes(search.toLowerCase()) ||
      c.mobile.includes(search)
  );

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const normMobile = normalizeIranMobile(mobile);
    if (!fullName.trim() || !normMobile) return;
    const count = await db.customers.count();
    await db.customers.put({
      id: generateId('cust'),
      subscriptionCode: `GM-${1001 + count}`,
      fullName: fullName.trim(),
      mobile: normMobile,
      birthDateShamsi: birthDateShamsi.trim() || undefined,
      walletBalanceToman: 0,
      creditDebtLimitToman: debtLimit,
      cashbackPercent: 5,
      loyaltyTier: 'BRONZE',
      totalPlayMinutes: 0,
      totalSpentToman: 0,
      createdAtMs: Date.now()
    });
    setFullName('');
    setMobile('');
    setBirthDateShamsi('');
    setNewCustomerOpen(false);
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">مشتریان، کیف پول و دارایی‌ها</h2>
        <button type="button" className="btn btn-primary" onClick={() => setNewCustomerOpen(true)}>
          + عضو جدید باشگاه
        </button>
      </div>

      <div className="tabs-row">
        <button type="button" className={`tab-pill ${tab === 'CUSTOMERS' ? 'active' : ''}`} onClick={() => setTab('CUSTOMERS')}>
          باشگاه مشتریان ({toPersianDigits(customers.length)})
        </button>
        <button type="button" className={`tab-pill ${tab === 'LEDGER' ? 'active' : ''}`} onClick={() => setTab('LEDGER')}>
          لجر کیف پول و نسیه
        </button>
        <button type="button" className={`tab-pill ${tab === 'STAFF' ? 'active' : ''}`} onClick={() => setTab('STAFF')}>
          کارکنان و نقش‌ها
        </button>
        <button type="button" className={`tab-pill ${tab === 'ASSETS' ? 'active' : ''}`} onClick={() => setTab('ASSETS')}>
          دسته‌ها و اجاره خانگی
        </button>
      </div>

      {tab === 'CUSTOMERS' && (
        <>
          <div style={{ marginBottom: 14 }}>
            <input
              className="input"
              style={{ maxWidth: 360 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو با نام، موبایل یا کد اشتراک..."
            />
          </div>
          <div className="panel-surface table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>اشتراک</th>
                  <th>نام کامل</th>
                  <th>موبایل</th>
                  <th>سطح</th>
                  <th>زمان بازی</th>
                  <th>مجموع خرج‌کرد</th>
                  <th>مانده کیف پول / نسیه</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((c) => (
                  <tr key={c.id}>
                    <td className="num">{c.subscriptionCode}</td>
                    <td style={{ fontWeight: 600 }}>{c.fullName}</td>
                    <td className="num ltr" style={{ textAlign: 'end' }}>
                      {toPersianDigits(c.mobile)}
                    </td>
                    <td>
                      {c.loyaltyTier === 'VIP'
                        ? 'وی‌آی‌پی'
                        : c.loyaltyTier === 'GOLD'
                        ? 'طلایی'
                        : c.loyaltyTier === 'SILVER'
                        ? 'نقره‌ای'
                        : 'برنزی'}
                    </td>
                    <td className="num">{formatDurationText(c.totalPlayMinutes)}</td>
                    <td className="num">{formatToman(c.totalSpentToman)}</td>
                    <td
                      className="num"
                      style={{
                        fontWeight: 700,
                        color: c.walletBalanceToman < 0 ? 'var(--danger-text)' : 'var(--ok-text)'
                      }}
                    >
                      {formatToman(c.walletBalanceToman)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setChargeTarget(c);
                          setChargeAmount(200000);
                          setChargeBonus(20000);
                        }}
                      >
                        شارژ / تسویه بدهی
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'LEDGER' && (
        <div className="panel-surface table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>تاریخ</th>
                <th>مشتری</th>
                <th>نوع</th>
                <th>مبلغ</th>
                <th>مانده نهایی</th>
                <th>اپراتور</th>
                <th>توضیحات</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td className="num">{formatShamsiDateTime(row.createdAtMs)}</td>
                  <td style={{ fontWeight: 600 }}>{row.customerName}</td>
                  <td>
                    {row.type === 'DEPOSIT'
                      ? 'واریز'
                      : row.type === 'BONUS'
                      ? 'جایزه شارژ'
                      : row.type === 'CREDIT_DEBT'
                      ? 'نسیه'
                      : row.type === 'CASHBACK'
                      ? 'کش‌بک'
                      : 'برداشت'}
                  </td>
                  <td className="num" style={{ color: row.amountToman < 0 ? 'var(--danger-text)' : 'var(--ok-text)' }}>
                    {formatToman(row.amountToman)}
                  </td>
                  <td className="num">{formatToman(row.resultingBalanceToman)}</td>
                  <td>{row.operatorName}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'STAFF' && (
        <div className="panel-surface table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>نام و نام خانوادگی</th>
                <th>نقش</th>
                <th>موبایل</th>
                <th>شیفت</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((st) => (
                <tr key={st.id}>
                  <td style={{ fontWeight: 600 }}>{st.fullName}</td>
                  <td>{st.role === 'MANAGER' ? 'مدیر مجموعه' : 'اپراتور صندوق'}</td>
                  <td className="num ltr" style={{ textAlign: 'end' }}>
                    {toPersianDigits(st.mobile)}
                  </td>
                  <td>{st.shiftLabel}</td>
                  <td>{st.active ? 'فعال' : 'غیرفعال'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ASSETS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel-surface table-wrap">
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>بانک سلامت دسته‌ها</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>سریال</th>
                  <th>نوع</th>
                  <th>رنگ</th>
                  <th>وضعیت سلامت</th>
                </tr>
              </thead>
              <tbody>
                {controllers.map((ctrl) => (
                  <tr key={ctrl.id}>
                    <td className="num">{ctrl.serialNumber}</td>
                    <td>{ctrl.consoleType === 'PS5_DUALSENSE' ? 'دوال‌سنس PS5' : ctrl.consoleType}</td>
                    <td>{ctrl.colorLabel}</td>
                    <td>
                      {ctrl.healthStatus === 'HEALTHY'
                        ? 'سالم'
                        : ctrl.healthStatus === 'DRIFT_ISSUE'
                        ? 'دریفت آنالوگ'
                        : 'در حال تعمیر'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel-surface table-wrap">
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>اجاره خانگی کنسول</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>مشتری</th>
                  <th>اقلام</th>
                  <th>مدرک ودیعه</th>
                  <th>مبلغ دریافتی</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {rentals.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.customerName}</td>
                    <td>{r.itemsRented.map((i) => i.serialOrTitle).join('، ')}</td>
                    <td>{r.collateralSerialAndNote}</td>
                    <td className="num">{formatToman(r.totalCollectedToman)}</td>
                    <td>{r.status === 'ACTIVE_OUT' ? 'در اختیار مشتری' : r.status === 'OVERDUE' ? 'تاخیر' : 'تحویل‌شده'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={Boolean(chargeTarget)} title={`شارژ کیف پول — ${chargeTarget?.fullName ?? ''}`} onClose={() => setChargeTarget(null)}>
        {chargeTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-grid">
              <div className="field">
                <label>مبلغ واریز (تومان)</label>
                <input className="input num" type="number" min={10000} step={10000} value={chargeAmount} onChange={(e) => setChargeAmount(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>جایزه شارژ (تومان)</label>
                <input className="input num" type="number" min={0} step={5000} value={chargeBonus} onChange={(e) => setChargeBonus(Number(e.target.value))} />
              </div>
            </div>
            <div className="field">
              <label>روش پرداخت</label>
              <select className="select" value={chargeMethod} onChange={(e) => setChargeMethod(e.target.value as typeof chargeMethod)}>
                <option value="POS">کارتخوان</option>
                <option value="CASH">نقد</option>
                <option value="CARD_TO_CARD">کارت‌به‌کارت</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                await chargeCustomerWallet({
                  customer: chargeTarget,
                  amountToman: chargeAmount,
                  bonusToman: chargeBonus,
                  method: chargeMethod
                });
                setChargeTarget(null);
              }}
            >
              ثبت شارژ کیف پول
            </button>
          </div>
        )}
      </Modal>

      <Modal open={newCustomerOpen} title="ثبت عضو جدید باشگاه مشتریان" onClose={() => setNewCustomerOpen(false)}>
        <form onSubmit={handleCreateCustomer} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>نام و نام خانوادگی</label>
            <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>شماره موبایل</label>
              <input className="input num" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="0912..." required />
            </div>
            <div className="field">
              <label>تاریخ تولد شمسی (اختیاری)</label>
              <input className="input num" value={birthDateShamsi} onChange={(e) => setBirthDateShamsi(e.target.value)} placeholder="۱۳۸۰/۰۵/۱۲" />
            </div>
          </div>
          <div className="field">
            <label>سقف مجاز نسیه (تومان)</label>
            <input className="input num" type="number" step={50000} value={debtLimit} onChange={(e) => setDebtLimit(Number(e.target.value))} />
          </div>
          <button type="submit" className="btn btn-primary">
            ثبت مشتری
          </button>
        </form>
      </Modal>
    </div>
  );
}
