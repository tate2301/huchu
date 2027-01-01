import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

type Db = typeof prisma | Prisma.TransactionClient;

/**
 * The date a newly configured salary starts paying.
 *
 * A salary entered into the employee form or guided setup has no explicit
 * effective date of its own. Anchoring it to `now` hides it from every payroll
 * period dated before today — including months that have never been run — and
 * then `assembleSalaryRun` skips the employee with a misleading "no approved
 * compensation profile" warning. Instead:
 *
 * - an employee with a hire date is paid from that date; and
 * - with no hire date, the salary is effective from the earliest open payroll
 *   period, so a month that has not been run yet can still be paid.
 *
 * A future-only open period would push the anchor after today, so `now` is the
 * cap; a salary set today is always effective for today's period too.
 */
export async function resolveSalaryEffectiveFrom(
  input: { companyId: string; hireDate?: Date | null },
  db: Db = prisma,
): Promise<Date> {
  if (input.hireDate) return input.hireDate;

  const now = new Date();
  const earliestOpenPeriod = await db.payrollPeriod.findFirst({
    where: {
      companyId: input.companyId,
      status: { notIn: ["APPROVED", "CLOSED"] },
      // A period with a submitted or approved run has already been paid; the
      // next unrun period is the first one this salary can apply to.
      runs: { none: { status: { in: ["SUBMITTED", "APPROVED", "POSTED"] } } },
    },
    orderBy: { startDate: "asc" },
    select: { startDate: true },
  });

  if (earliestOpenPeriod && earliestOpenPeriod.startDate < now) {
    return earliestOpenPeriod.startDate;
  }
  return now;
}
