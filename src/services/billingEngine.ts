import type { GameSession, Tariff } from '../types/domain';

export interface SegmentBreakdownItem {
  segmentId: string;
  controllers: 1 | 2 | 3 | 4;
  activeMinutes: number;
  offPeakMinutes: number;
  peakMinutes: number;
  costToman: number;
}

export interface BillingCalculationResult {
  totalActiveMinutes: number;
  rawCostToman: number;
  minChargeApplied: boolean;
  finalRoundedToman: number;
  specialServicesToman: number;
  buffetTotalToman: number;
  buffetCogsToman: number;
  grandTotalToman: number;
  segmentsBreakdown: SegmentBreakdownItem[];
}

function isPeakMinute(minuteTimestampMs: number, peakStartHour: number, peakEndHour: number): boolean {
  if (peakStartHour === peakEndHour) return false;
  const hour = new Date(minuteTimestampMs).getHours();
  if (peakStartHour < peakEndHour) {
    return hour >= peakStartHour && hour < peakEndHour;
  }
  // بازه پیچان شبانه مثلاً ۲۲ الی ۲
  return hour >= peakStartHour || hour < peakEndHour;
}

function roundToman(amount: number, step: 0 | 1000 | 5000, mode: 'nearest' | 'ceil' | 'floor'): number {
  if (step === 0) return Math.round(amount);
  if (mode === 'ceil') return Math.ceil(amount / step) * step;
  if (mode === 'floor') return Math.floor(amount / step) * step;
  return Math.round(amount / step) * step;
}

export function getSessionActiveElapsedMs(session: GameSession, nowMs: number): number {
  const effectiveEnd = session.endMs ?? (session.status === 'PAUSED' && session.pausedAtMs ? session.pausedAtMs : nowMs);
  let totalPaused = 0;
  for (const seg of session.segments) {
    totalPaused += seg.pausedMs;
  }
  return Math.max(0, effectiveEnd - session.startMs - totalPaused);
}

export function calculateSessionBilling(
  session: GameSession,
  tariff: Tariff | undefined,
  nowMs: number = Date.now()
): BillingCalculationResult {
  const activeReferenceEnd =
    session.endMs ?? (session.status === 'PAUSED' && session.pausedAtMs ? session.pausedAtMs : nowMs);

  let totalActiveMinutes = 0;
  let rawCostToman = 0;
  const segmentsBreakdown: SegmentBreakdownItem[] = [];

  for (const seg of session.segments) {
    const segEnd = seg.endMs ?? activeReferenceEnd;
    const activeMs = Math.max(0, segEnd - seg.startMs - seg.pausedMs);
    const activeMinutes = Math.floor(activeMs / 60000);
    totalActiveMinutes += activeMinutes;

    const baseRate = tariff?.ratesPerHour[seg.controllers] ?? 120000;
    const peakRate = tariff?.peakRatesPerHour[seg.controllers] ?? baseRate;
    const peakStart = tariff?.peakStartHour ?? 18;
    const peakEnd = tariff?.peakEndHour ?? 23;

    let offPeakMinutes = 0;
    let peakMinutes = 0;

    // نمونه‌برداری دقیقه‌ای برای محاسبه دقیق مرزهای پیک/آف‌پیک
    for (let m = 0; m < activeMinutes; m++) {
      const sampleMs = seg.startMs + m * 60000;
      if (isPeakMinute(sampleMs, peakStart, peakEnd)) {
        peakMinutes++;
      } else {
        offPeakMinutes++;
      }
    }

    const segCost = (offPeakMinutes * baseRate) / 60 + (peakMinutes * peakRate) / 60;
    rawCostToman += segCost;

    segmentsBreakdown.push({
      segmentId: seg.id,
      controllers: seg.controllers,
      activeMinutes,
      offPeakMinutes,
      peakMinutes,
      costToman: Math.round(segCost)
    });
  }

  const minCharge = tariff?.minChargeToman ?? 0;
  const minChargeApplied = rawCostToman < minCharge && totalActiveMinutes > 0;
  const afterMin = minChargeApplied ? minCharge : rawCostToman;
  const finalRoundedToman =
    totalActiveMinutes === 0 && rawCostToman === 0
      ? 0
      : roundToman(afterMin, tariff?.roundingStep ?? 1000, tariff?.roundingMode ?? 'nearest');

  const totalHours = totalActiveMinutes / 60;
  const specialServicesToman = session.specialServices.reduce((acc, srv) => {
    const lineCost =
      srv.pricingMode === 'HOURLY' ? Math.round(srv.unitPriceToman * totalHours * srv.qty) : srv.unitPriceToman * srv.qty;
    return acc + lineCost;
  }, 0);

  const buffetTotalToman = session.buffetItems.reduce((acc, item) => acc + item.unitPrice * item.qty, 0);
  const buffetCogsToman = session.buffetItems.reduce((acc, item) => acc + item.unitCostWac * item.qty, 0);

  return {
    totalActiveMinutes,
    rawCostToman: Math.round(rawCostToman),
    minChargeApplied,
    finalRoundedToman,
    specialServicesToman,
    buffetTotalToman,
    buffetCogsToman,
    grandTotalToman: finalRoundedToman + specialServicesToman + buffetTotalToman,
    segmentsBreakdown
  };
}
