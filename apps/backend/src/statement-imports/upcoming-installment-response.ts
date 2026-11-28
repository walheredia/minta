import type { UpcomingInstallment } from '../generated/prisma/client.js';

/** API shape of an Upcoming Installment ("Cuota pendiente"). */
export function toUpcomingInstallmentResponse(upcoming: UpcomingInstallment) {
  return {
    id: upcoming.id,
    cardAccountId: upcoming.cardAccountId,
    merchantName: upcoming.merchantName,
    purchaseDate: upcoming.purchaseDate.toISOString().slice(0, 10),
    number: upcoming.number,
    count: upcoming.count,
    amount: upcoming.amount.toString(),
    currency: upcoming.currency,
    /** "YYYY-MM": the month whose Statement is expected to bill it. */
    expectedBillingMonth: upcoming.expectedBillingMonth.toISOString().slice(0, 7),
    status: upcoming.status,
  };
}

export type UpcomingInstallmentResponse = ReturnType<typeof toUpcomingInstallmentResponse>;

/** Upcoming Installments in the order they are due, then by Merchant and number. */
export const upcomingInstallmentOrder = [
  { expectedBillingMonth: 'asc' as const },
  { merchantName: 'asc' as const },
  { number: 'asc' as const },
  { id: 'asc' as const },
];
