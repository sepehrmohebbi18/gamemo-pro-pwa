import type { DongBreakdown } from '../types/domain';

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
