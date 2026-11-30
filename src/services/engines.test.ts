import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateDong } from './dongCalculator';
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
