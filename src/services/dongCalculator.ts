import type { DongBreakdown, DongPersonBreakdown } from '../types/domain';
import { toPersianDigits } from '../utils/persian';

export function calculateDong(totalPayableToman: number, peopleCount: number): DongBreakdown {
  const people = Math.min(10, Math.max(1, Math.floor(peopleCount)));
  const total = Math.max(0, Math.round(totalPayableToman));
  const perPersonExactToman = total / people;
  const perPersonRoundedUpToman = Math.ceil(perPersonExactToman / 1000) * 1000;
  const amountsToman = Array.from({ length: people }, () => perPersonRoundedUpToman);
  const roundingExtraToman = Math.max(0, perPersonRoundedUpToman * people - total);

  return {
    people,
    perPersonExactToman: Math.round(perPersonExactToman),
    amountsToman,
    perPersonRoundedUpToman,
    roundingExtraToman
  };
}

export interface DongBuffetAssignmentItem {
  productId?: string;
  name: string;
  qty: number;
  unitPrice: number;
  /** Units assigned to each person; index = person index. Must sum to qty. */
  assignedQty: number[];
}

/**
 * Per-person dong split where buffet items belong to specific people.
 *
 * Money rules (single source of truth for checkout UI and invoice):
 * - Discount is taken from the game portion first. If the discount exceeds
 *   the game portion, the remainder reduces the buffet portion
 *   proportionally across the assigned buffet amounts.
 * - The (discount-adjusted) game portion is split equally, each share
 *   rounded up to the nearest 1,000 Toman (same as calculateDong).
 * - Each person's total = rounded game share + their own buffet amount.
 * - Sum of person totals = payable + roundingExtraToman, and buffet shares
 *   sum exactly to the discount-adjusted buffet portion (integer Toman,
 *   largest-remainder allocation when proportional discount applies).
 *
 * In the returned breakdown, perPersonExactToman/perPersonRoundedUpToman
 * describe the game share; amountsToman holds each person's total.
 */
export function calculateDongWithBuffet(params: {
  gameTotalToman: number;
  discountToman: number;
  peopleLabels: string[];
  buffetItems: DongBuffetAssignmentItem[];
}): DongBreakdown {
  const people = Math.min(10, Math.max(1, params.peopleLabels.length || 1));
  const labels = Array.from({ length: people }, (_, i) => params.peopleLabels[i]?.trim() || `مشتری ${toPersianDigits(i + 1)}`);

  const gameTotal = Math.max(0, Math.round(params.gameTotalToman));
  const items = params.buffetItems.map((item) => {
    const qty = Math.max(0, Math.floor(item.qty));
    const assigned = normalizeAssignment(item.assignedQty, qty, people);
    return {
      productId: item.productId,
      name: item.name,
      qty,
      unitPrice: Math.max(0, Math.round(item.unitPrice)),
      assigned
    };
  });
  const buffetTotal = items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  const grandTotal = gameTotal + buffetTotal;
  const discount = Math.max(0, Math.min(grandTotal, Math.round(params.discountToman)));

  const gamePortionToman = Math.max(0, gameTotal - discount);
  const buffetDiscount = Math.max(0, discount - gameTotal);
  const buffetPortionToman = Math.max(0, buffetTotal - buffetDiscount);

  // Raw (pre-discount) buffet amount per person per item.
  const rawCells = items.map((item) => item.assigned.map((q) => q * item.unitPrice));
  const adjustedCells =
    buffetDiscount > 0 && buffetTotal > 0
      ? scaleCellsToTotal(rawCells, buffetTotal, buffetPortionToman)
      : rawCells;

  const gameExact = gamePortionToman / people;
  const gameShareRounded = Math.ceil(gameExact / 1000) * 1000;
  const roundingExtraToman = Math.max(0, gameShareRounded * people - gamePortionToman);

  const persons: DongPersonBreakdown[] = labels.map((label, personIdx) => {
    const buffetItems = items
      .map((item, itemIdx) => ({
        productId: item.productId,
        name: item.name,
        qty: item.assigned[personIdx],
        amountToman: adjustedCells[itemIdx][personIdx]
      }))
      .filter((entry) => entry.qty > 0);
    const buffetShareToman = buffetItems.reduce((sum, entry) => sum + entry.amountToman, 0);
    return {
      label,
      gameShareToman: gameShareRounded,
      buffetShareToman,
      totalToman: gameShareRounded + buffetShareToman,
      buffetItems
    };
  });

  return {
    people,
    perPersonExactToman: Math.round(gameExact),
    amountsToman: persons.map((p) => p.totalToman),
    perPersonRoundedUpToman: gameShareRounded,
    roundingExtraToman,
    persons,
    gamePortionToman,
    buffetPortionToman
  };
}

/** Clamp an assignment to `people` entries summing exactly to qty (excess/shortfall goes to person 1). */
function normalizeAssignment(assignedQty: number[], qty: number, people: number): number[] {
  const assigned = Array.from({ length: people }, (_, i) =>
    Math.max(0, Math.floor(assignedQty[i] ?? 0))
  );
  const sum = assigned.reduce((a, b) => a + b, 0);
  if (sum > qty) {
    let excess = sum - qty;
    for (let i = people - 1; i >= 0 && excess > 0; i--) {
      const take = Math.min(assigned[i], excess);
      assigned[i] -= take;
      excess -= take;
    }
  } else if (sum < qty) {
    assigned[0] += qty - sum;
  }
  return assigned;
}

/** Scale raw amounts proportionally so integer results sum exactly to targetTotal (largest remainder). */
function scaleCellsToTotal(rawCells: number[][], rawTotal: number, targetTotal: number): number[][] {
  const flat: { itemIdx: number; personIdx: number; exact: number; floor: number }[] = [];
  rawCells.forEach((row, itemIdx) => {
    row.forEach((raw, personIdx) => {
      const exact = rawTotal > 0 ? (raw * targetTotal) / rawTotal : 0;
      flat.push({ itemIdx, personIdx, exact, floor: Math.floor(exact) });
    });
  });
  let remainder = targetTotal - flat.reduce((sum, c) => sum + c.floor, 0);
  const byFraction = [...flat].sort((a, b) => b.exact - b.floor - (a.exact - a.floor));
  for (const cell of byFraction) {
    if (remainder <= 0) break;
    if (cell.exact > 0) {
      cell.floor += 1;
      remainder -= 1;
    }
  }
  const result = rawCells.map((row) => row.map(() => 0));
  for (const cell of flat) {
    result[cell.itemIdx][cell.personIdx] = cell.floor;
  }
  return result;
}
