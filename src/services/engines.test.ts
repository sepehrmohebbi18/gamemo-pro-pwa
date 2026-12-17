import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDong, calculateDongWithBuffet } from './dongCalculator';
import { calculateSessionBilling, getSessionActiveElapsedMs } from './billingEngine';
import type { GameSession, Tariff } from '../types/domain';

const sampleTariff: Tariff = {
  id: 'tariff-ps5',
  title: 'PS5 استاندارد',
  category: 'PS5',
  isVip: false,
  ratesPerHour: { 1: 90000, 2: 120000, 3: 150000, 4: 180000 },
  peakRatesPerHour: { 1: 110000, 2: 150000, 3: 180000, 4: 210000 },
  peakStartHour: 18,
  peakEndHour: 23,
  minChargeToman: 30000,
  roundingStep: 1000,
  roundingMode: 'nearest',
  specialServices: []
};

describe('dongCalculator', () => {
  it('splits 494,000 Toman among 4 people accurately', () => {
    const res = calculateDong(494000, 4);
    assert.equal(res.people, 4);
    assert.equal(res.perPersonExactToman, 123500);
    assert.equal(res.perPersonRoundedUpToman, 124000);
    assert.equal(res.roundingExtraToman, 2000);
    assert.deepEqual(res.amountsToman, [124000, 124000, 124000, 124000]);
  });

  it('clamps people count between 1 and 10', () => {
    assert.equal(calculateDong(100000, 0).people, 1);
    assert.equal(calculateDong(100000, 25).people, 10);
  });
});

describe('calculateDongWithBuffet', () => {
  it('splits game equally and buffet per person (uneven assignment, qty distributed)', () => {
    // Game 260,000 / 4 = 65,000 each. Buffet: 2x Red Bull 90,000 (1 to person1, 1 to person2),
    // 1x snack 80,000 to person3. Payable = 520,000.
    const res = calculateDongWithBuffet({
      gameTotalToman: 260000,
      discountToman: 0,
      peopleLabels: ['آرمین', 'مشتری ۲', 'مشتری ۳', 'مشتری ۴'],
      buffetItems: [
        { productId: 'p1', name: 'ردبول', qty: 2, unitPrice: 90000, assignedQty: [1, 1, 0, 0] },
        { productId: 'p2', name: 'اسنک', qty: 1, unitPrice: 80000, assignedQty: [0, 0, 1, 0] }
      ]
    });
    assert.equal(res.gamePortionToman, 260000);
    assert.equal(res.buffetPortionToman, 260000);
    assert.deepEqual(res.persons?.map((p) => p.buffetShareToman), [90000, 90000, 80000, 0]);
    assert.deepEqual(res.amountsToman, [155000, 155000, 145000, 65000]);
    assert.equal(res.amountsToman.reduce((a, b) => a + b, 0), 520000 + res.roundingExtraToman);
    assert.equal(res.persons?.[0].buffetItems[0].qty, 1);
    assert.equal(res.persons?.[3].buffetItems.length, 0);
  });

  it('rounds game share up to 1,000 and sums reconcile to payable + roundingExtra', () => {
    // Game 250,000 / 4 = 62,500 -> 63,000 each, extra 2,000. Buffet 50,000 all on person 1.
    const res = calculateDongWithBuffet({
      gameTotalToman: 250000,
      discountToman: 0,
      peopleLabels: ['مشتری ۱', 'مشتری ۲', 'مشتری ۳', 'مشتری ۴'],
      buffetItems: [{ name: 'چای', qty: 1, unitPrice: 50000, assignedQty: [1, 0, 0, 0] }]
    });
    assert.equal(res.perPersonRoundedUpToman, 63000);
    assert.equal(res.roundingExtraToman, 2000);
    assert.deepEqual(res.amountsToman, [113000, 63000, 63000, 63000]);
    assert.equal(res.amountsToman.reduce((a, b) => a + b, 0), 300000 + 2000);
  });

  it('applies discount to game first, then proportionally to buffet when it exceeds game', () => {
    // Game 100,000, buffet 200,000 (120k person1, 80k person2), discount 160,000.
    // Game portion -> 0; remaining 60,000 discount cuts buffet to 140,000 proportionally:
    // person1 84,000, person2 56,000. Payable = 140,000.
    const res = calculateDongWithBuffet({
      gameTotalToman: 100000,
      discountToman: 160000,
      peopleLabels: ['مشتری ۱', 'مشتری ۲'],
      buffetItems: [
        { name: 'ردبول', qty: 2, unitPrice: 60000, assignedQty: [2, 0] },
        { name: 'اسنک', qty: 1, unitPrice: 80000, assignedQty: [0, 1] }
      ]
    });
    assert.equal(res.gamePortionToman, 0);
    assert.equal(res.buffetPortionToman, 140000);
    assert.deepEqual(res.persons?.map((p) => p.gameShareToman), [0, 0]);
    assert.deepEqual(res.persons?.map((p) => p.buffetShareToman), [84000, 56000]);
    assert.equal(res.amountsToman.reduce((a, b) => a + b, 0), 140000);
  });

  it('proportional buffet discount sums exactly even with awkward amounts', () => {
    // Buffet 100,001 across 3 people, discount eats all game + 33,334 of buffet.
    const res = calculateDongWithBuffet({
      gameTotalToman: 50000,
      discountToman: 83334,
      peopleLabels: ['مشتری ۱', 'مشتری ۲', 'مشتری ۳'],
      buffetItems: [
        { name: 'الف', qty: 1, unitPrice: 33334, assignedQty: [1, 0, 0] },
        { name: 'ب', qty: 1, unitPrice: 33334, assignedQty: [0, 1, 0] },
        { name: 'ج', qty: 1, unitPrice: 33333, assignedQty: [0, 0, 1] }
      ]
    });
    const buffetSum = res.persons!.reduce((a, p) => a + p.buffetShareToman, 0);
    assert.equal(buffetSum, res.buffetPortionToman);
    assert.equal(res.buffetPortionToman, 66667);
    assert.ok(res.persons!.every((p) => p.totalToman >= 0));
    assert.equal(
      res.amountsToman.reduce((a, b) => a + b, 0),
      150001 - 83334 + res.roundingExtraToman
    );
  });

  it('discount within game portion leaves buffet untouched; full discount zeroes everyone', () => {
    const partial = calculateDongWithBuffet({
      gameTotalToman: 200000,
      discountToman: 50000,
      peopleLabels: ['مشتری ۱', 'مشتری ۲'],
      buffetItems: [{ name: 'ردبول', qty: 1, unitPrice: 90000, assignedQty: [0, 1] }]
    });
    assert.equal(partial.gamePortionToman, 150000);
    assert.equal(partial.buffetPortionToman, 90000);
    assert.deepEqual(partial.amountsToman, [75000, 165000]);

    const full = calculateDongWithBuffet({
      gameTotalToman: 200000,
      discountToman: 999999,
      peopleLabels: ['مشتری ۱', 'مشتری ۲'],
      buffetItems: [{ name: 'ردبول', qty: 1, unitPrice: 90000, assignedQty: [1, 0] }]
    });
    assert.deepEqual(full.amountsToman, [0, 0]);
    assert.equal(full.roundingExtraToman, 0);
  });

  it('normalizes assignments that do not sum to qty onto person 1', () => {
    const res = calculateDongWithBuffet({
      gameTotalToman: 0,
      discountToman: 0,
      peopleLabels: ['مشتری ۱', 'مشتری ۲'],
      buffetItems: [{ name: 'چای', qty: 3, unitPrice: 10000, assignedQty: [0, 1] }]
    });
    assert.deepEqual(res.persons?.map((p) => p.buffetShareToman), [20000, 10000]);
  });
});

describe('billingEngine', () => {
  it('computes canonical 130-minute off-peak session + buffet = 520,000 Toman', () => {
    const start = new Date(2026, 10, 29, 10, 0, 0).getTime();
    const now = start + (2 * 60 + 10) * 60000 + 5000; // 02:10:05
    const session: GameSession = {
      id: 'sess-ref',
      stationId: 'st-ps5-3',
      stationName: 'پلی‌استیشن ۳',
      customerId: null,
      customerName: 'آرمین صبوری',
      mode: 'OPEN_TIME',
      status: 'ACTIVE',
      startMs: start,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 2,
      updatedAt: start,
      segments: [
        {
          id: 'seg-1',
          startMs: start,
          endMs: null,
          pausedMs: 0,
          controllers: 2
        }
      ],
      buffetItems: [
        {
          productId: 'p1',
          name: 'ردبول',
          qty: 2,
          unitPrice: 90000,
          unitCostWac: 55000
        },
        {
          productId: 'p2',
          name: 'اسنک',
          qty: 1,
          unitPrice: 80000,
          unitCostWac: 45000
        }
      ],
      specialServices: [],
      transferHistory: [],
      operatorId: 'op-1'
    };

    const billing = calculateSessionBilling(session, sampleTariff, now);
    assert.equal(billing.totalActiveMinutes, 130);
    assert.equal(billing.finalRoundedToman, 260000);
    assert.equal(billing.buffetTotalToman, 260000);
    assert.equal(billing.grandTotalToman, 520000);
    assert.equal(billing.minChargeApplied, false);
  });

  it('applies minChargeToman for short sessions and excludes pausedMs', () => {
    const start = new Date(2026, 10, 29, 11, 0, 0).getTime();
    const now = start + 20 * 60000; // 20 mins elapsed, 15 mins paused => 5 mins active
    const session: GameSession = {
      id: 'sess-short',
      stationId: 'st-ps5-1',
      stationName: 'پلی‌استیشن ۱',
      customerId: null,
      customerName: 'مهمان',
      mode: 'OPEN_TIME',
      status: 'ACTIVE',
      startMs: start,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 2,
      updatedAt: start,
      segments: [
        {
          id: 'seg-1',
          startMs: start,
          endMs: null,
          pausedMs: 15 * 60000,
          controllers: 2
        }
      ],
      buffetItems: [],
      specialServices: [],
      transferHistory: [],
      operatorId: 'op-1'
    };

    assert.equal(getSessionActiveElapsedMs(session, now), 5 * 60000);
    const billing = calculateSessionBilling(session, sampleTariff, now);
    assert.equal(billing.totalActiveMinutes, 5);
    assert.equal(billing.minChargeApplied, true);
    assert.equal(billing.finalRoundedToman, 30000);
  });

  it('calculates multi-segment controller changes and peak-hour transition', () => {
    // 17:30 to 18:30 => 30 min off-peak (2 controllers @ 120K/hr = 60K) + 30 min peak (4 controllers @ 210K/hr = 105K) = 165K
    const t0 = new Date(2026, 10, 29, 17, 30, 0).getTime();
    const t1 = t0 + 30 * 60000; // 18:00
    const t2 = t1 + 30 * 60000; // 18:30
    const session: GameSession = {
      id: 'sess-multi',
      stationId: 'st-ps5-2',
      stationName: 'پلی‌استیشن ۲',
      customerId: null,
      customerName: 'سارا',
      mode: 'OPEN_TIME',
      status: 'ACTIVE',
      startMs: t0,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 4,
      updatedAt: t2,
      segments: [
        { id: 'seg-1', startMs: t0, endMs: t1, pausedMs: 0, controllers: 2 },
        { id: 'seg-2', startMs: t1, endMs: null, pausedMs: 0, controllers: 4 }
      ],
      buffetItems: [],
      specialServices: [],
      transferHistory: [],
      operatorId: 'op-1'
    };

    const billing = calculateSessionBilling(session, sampleTariff, t2);
    assert.equal(billing.totalActiveMinutes, 60);
    assert.equal(billing.segmentsBreakdown[0].offPeakMinutes, 30);
    assert.equal(billing.segmentsBreakdown[0].costToman, 60000);
    assert.equal(billing.segmentsBreakdown[1].peakMinutes, 30);
    assert.equal(billing.segmentsBreakdown[1].costToman, 105000);
    assert.equal(billing.finalRoundedToman, 165000);
  });
});
