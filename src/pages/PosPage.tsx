import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import {
  attachBuffetItemsToSession,
  createWalkInBuffetInvoice,
  stockInProductWithWac
} from '../services/sessionActions';
import { formatShamsiDateTime, formatToman, toPersianDigits } from '../utils/persian';
import type { BuffetProduct } from '../types/domain';
import { Modal } from '../components/Modal';

export function PosPage({
  metrics
}: {
  metrics: ReturnType<typeof import('../hooks/useShiftMetrics').useShiftMetrics>;
}) {
  const categories = useLiveQuery(() => db.buffetCategories.orderBy('sortOrder').toArray(), []) ?? [];
  const products = useLiveQuery(() => db.buffetProducts.toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const inventoryLogs = useLiveQuery(() => db.inventoryLogs.orderBy('timestampMs').reverse().limit(25).toArray(), []) ?? [];

  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [targetMode, setTargetMode] = useState<'WALK_IN' | 'SESSION'>('WALK_IN');
  const [targetSessionId, setTargetSessionId] = useState<string>('');
  const [customerId, setCustomerId] = useState<string>('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'POS' | 'CARD_TO_CARD' | 'WALLET'>('POS');
  const [stockModalProduct, setStockModalProduct] = useState<BuffetProduct | null>(null);
  const [stockQtyAdded, setStockQtyAdded] = useState<number>(12);
  const [stockPurchasePrice, setStockPurchasePrice] = useState<number>(50000);
  const [message, setMessage] = useState<string | null>(null);

  const visibleProducts = products.filter((p) => selectedCat === 'ALL' || p.categoryId === selectedCat);
  const cartItems = Object.entries(cart)
    .map(([id, qty]) => ({ product: products.find((p) => p.id === id)!, qty }))
    .filter((i) => i.product && i.qty > 0);

  const cartTotal = cartItems.reduce((acc, i) => acc + i.product.salePrice * i.qty, 0);

  const adjustCart = (productId: string, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, (prev[productId] ?? 0) + delta);
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleCheckoutCart = async () => {
    if (cartItems.length === 0) return;
    if (targetMode === 'SESSION') {
      const sid = targetSessionId || metrics.activeSessions[0]?.id;
      if (!sid) {
        setMessage('هیچ سشن فعالی برای الصاق سفارش وجود ندارد.');
        return;
      }
      await attachBuffetItemsToSession(sid, cartItems);
      setCart({});
      setMessage('اقلام سبد با موفقیت به سشن انتخابی اضافه و از انبار کسر شد.');
      return;
    }

    const cust = customers.find((c) => c.id === customerId) ?? null;
    const inv = await createWalkInBuffetInvoice({
      items: cartItems,
      customer: cust,
      discountToman: 0,
      paymentMethod: payMethod
    });
    setCart({});
    setMessage(`فاکتور عبوری ${inv.invoiceNumber} به مبلغ ${formatToman(inv.totalPayableToman)} ثبت شد.`);
  };

  const handleApproveQrOrder = async (orderId: string) => {
    const order = await db.qrOrders.get(orderId);
    if (!order) return;
    const session = metrics.activeSessions.find((s) => s.stationId === order.stationId);
    if (!session) {
      setMessage(`ایستگاه ${order.stationName} سشن فعال ندارد.`);
      return;
    }
    const itemsToAttach = order.items
      .map((i) => ({ product: products.find((p) => p.id === i.productId)!, qty: i.qty }))
      .filter((x) => x.product);
    await attachBuffetItemsToSession(session.id, itemsToAttach);
    await db.qrOrders.update(orderId, { status: 'APPROVED_ATTACHED' });
    setMessage(`سفارش QR ایستگاه ${order.stationName} تأیید و روی سشن ثبت شد.`);
  };

  return (
    <div>
      <div className="page-header">
        <h2 className="page-title">صندوق بوفه و انبار (POS)</h2>
      </div>

      {message && <div className="alert-banner alert-info">{message}</div>}

      {metrics.qrOrders.length > 0 && (
        <div className="panel-surface" style={{ marginBottom: 20 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>سفارش‌های QR سر میز در انتظار تأیید</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {metrics.qrOrders.map((ord) => (
              <div
                key={ord.id}
                className="panel-surface-alt"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
              >
                <div>
                  <b>{ord.stationName}</b> —{' '}
                  {ord.items.map((it) => `${it.name} (${toPersianDigits(it.qty)})`).join('، ')}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => handleApproveQrOrder(ord.id)}>
                    تأیید و الصاق به سشن
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => db.qrOrders.update(ord.id, { status: 'REJECTED' })}
                  >
                    رد سفارش
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(300px, 1fr)', gap: 16 }}>
        {/* گرید کالاها */}
        <div>
          <div className="tabs-row">
            <button
              type="button"
              className={`tab-pill ${selectedCat === 'ALL' ? 'active' : ''}`}
              onClick={() => setSelectedCat('ALL')}
            >
              همه کالاها
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`tab-pill ${selectedCat === cat.id ? 'active' : ''}`}
                onClick={() => setSelectedCat(cat.id)}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 12 }}>
            {visibleProducts.map((prod) => {
              const lowStock = prod.stockQty <= prod.minStockAlert;
              const inCart = cart[prod.id] ?? 0;
              return (
                <div key={prod.id} className="panel-surface" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{prod.name}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-2)' }}>
                    <span>کد: {prod.sku}</span>
                    <span className="num" style={{ color: lowStock ? 'var(--warn-text)' : 'var(--ok-text)' }}>
                      موجودی: {toPersianDigits(prod.stockQty)}
                    </span>
                  </div>
                  <div className="num" style={{ fontSize: 17, fontWeight: 800 }}>
                    {formatToman(prod.salePrice)}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    میانگین موزون (WAC): <span className="num">{formatToman(prod.weightedAverageCost)}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ flex: 1 }}
                      disabled={inCart >= prod.stockQty}
                      onClick={() => adjustCart(prod.id, 1)}
                    >
                      + افزودن {inCart > 0 ? `(${toPersianDigits(inCart)})` : ''}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setStockModalProduct(prod);
                        setStockQtyAdded(12);
                        setStockPurchasePrice(prod.purchasePriceLast);
                      }}
                    >
                      ورود انبار
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* سبد فاکتور بوفه */}
        <div className="panel-surface" style={{ height: 'fit-content', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700 }}>فاکتور بوفه</h3>

          <div className="tabs-row" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`tab-pill ${targetMode === 'WALK_IN' ? 'active' : ''}`}
              onClick={() => setTargetMode('WALK_IN')}
            >
              فروش عبوری (F2)
            </button>
            <button
              type="button"
              className={`tab-pill ${targetMode === 'SESSION' ? 'active' : ''}`}
              onClick={() => setTargetMode('SESSION')}
            >
              چسباندن به سشن فعال
            </button>
          </div>

          {targetMode === 'SESSION' ? (
            <div className="field">
              <label>انتخاب ایستگاه فعال</label>
              <select
                className="select"
                value={targetSessionId || metrics.activeSessions[0]?.id || ''}
                onChange={(e) => setTargetSessionId(e.target.value)}
              >
                {metrics.activeSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.stationName} ({s.customerName})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="form-grid">
              <div className="field">
                <label>مشتری</label>
                <select className="select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">مشتری عبوری</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>روش پرداخت</label>
                <select
                  className="select"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                >
                  <option value="POS">کارتخوان</option>
                  <option value="CASH">نقد</option>
                  <option value="CARD_TO_CARD">کارت‌به‌کارت</option>
                  <option value="WALLET">کیف پول مشتری</option>
                </select>
              </div>
            </div>
          )}

          <div className="panel-surface-alt" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {cartItems.length === 0 ? (
              <div style={{ color: 'var(--text-3)', fontSize: 13 }}>سبد خرید خالی است.</div>
            ) : (
              cartItems.map((item) => (
                <div key={item.product.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{item.product.name}</div>
                    <div className="num" style={{ fontSize: 12, color: 'var(--text-2)' }}>
                      {formatToman(item.product.salePrice * item.qty)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustCart(item.product.id, -1)}>
                      −
                    </button>
                    <span className="num">{toPersianDigits(item.qty)}</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => adjustCart(item.product.id, 1)}>
                      +
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 17, fontWeight: 800 }}>
            <span>جمع فاکتور</span>
            <span className="num">{formatToman(cartTotal)}</span>
          </div>

          <button type="button" className="btn btn-primary" disabled={cartItems.length === 0} onClick={handleCheckoutCart}>
            {targetMode === 'SESSION' ? 'ثبت روی صورت‌حساب سشن' : 'ثبت فروش عبوری'}
          </button>
        </div>
      </div>

      <h3 className="sec-title" style={{ marginTop: 28 }}>
        کاردکس و حرکات انبار (WAC)
      </h3>
      <div className="panel-surface table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>کالا</th>
              <th>نوع حرکت</th>
              <th>تغییر تعداد</th>
              <th>قیمت خرید/بها</th>
              <th>موجودی بعد</th>
              <th>WAC جدید</th>
              <th>زمان</th>
            </tr>
          </thead>
          <tbody>
            {inventoryLogs.map((log) => (
              <tr key={log.id}>
                <td>{log.productName}</td>
                <td>{log.type === 'PURCHASE_IN' ? 'ورود بار' : log.type === 'SALE_OUT' ? 'فروش' : 'تنظیم'}</td>
                <td className="num">{toPersianDigits(log.qtyDelta)}</td>
                <td className="num">{formatToman(log.unitCost)}</td>
                <td className="num">{toPersianDigits(log.resultingStock)}</td>
                <td className="num">{formatToman(log.resultingWac)}</td>
                <td className="num">{formatShamsiDateTime(log.timestampMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(stockModalProduct)}
        title={`ورود کالا به انبار — ${stockModalProduct?.name ?? ''}`}
        onClose={() => setStockModalProduct(null)}
      >
        {stockModalProduct && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-grid">
              <div className="field">
                <label>تعداد ورودی</label>
                <input
                  className="input num"
                  type="number"
                  min={1}
                  value={stockQtyAdded}
                  onChange={(e) => setStockQtyAdded(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>قیمت خرید هر عدد (تومان)</label>
                <input
                  className="input num"
                  type="number"
                  min={0}
                  step={500}
                  value={stockPurchasePrice}
                  onChange={(e) => setStockPurchasePrice(Number(e.target.value))}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                await stockInProductWithWac({
                  product: stockModalProduct,
                  qtyAdded: stockQtyAdded,
                  purchasePrice: stockPurchasePrice
                });
                setStockModalProduct(null);
              }}
            >
              ثبت ورود و به‌روزرسانی WAC
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
