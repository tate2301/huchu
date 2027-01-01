import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";

import { resolveSalaryEffectiveFrom } from "./salary-effective";

const suite = crypto.randomUUID().slice(0, 8);
const companyIds: string[] = [];

async function makeCompany(label: string) {
  const company = await prisma.company.create({
    data: { name: `Salary effective ${label} ${suite}`, slug: `salary-effective-${label}-${suite}` },
    select: { id: true },
  });
  companyIds.push(company.id);
  const user = await prisma.user.create({
    data: {
      companyId: company.id,
      email: `salary-effective-${label}-${suite}@example.invalid`,
      name: "Payroll Manager",
      role: "MANAGER",
    },
    select: { id: true },
  });
  return { companyId: company.id, userId: user.id };
}

afterAll(async () => {
  for (const companyId of companyIds) {
    await prisma.payrollRun.deleteMany({ where: { companyId } });
    await prisma.payrollPeriod.deleteMany({ where: { companyId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.company.deleteMany({ where: { id: companyId } });
  }
}, 30_000);

async function makePeriod(input: {
  companyId: string;
  userId: string;
  periodKey: string;
  startDate: Date;
  status?: "DRAFT" | "APPROVED";
  runStatus?: "DRAFT" | "SUBMITTED" | "POSTED";
}) {
  const endDate = new Date(input.startDate.getTime() + 28 * 24 * 60 * 60 * 1000);
  const period = await prisma.payrollPeriod.create({
    data: {
      companyId: input.companyId,
      periodKey: input.periodKey,
      startDate: input.startDate,
      endDate,
      dueDate: endDate,
      status: input.status ?? "DRAFT",
      createdById: input.userId,
    },
    select: { id: true },
  });
  if (input.runStatus) {
    await prisma.payrollRun.create({
      data: {
        companyId: input.companyId,
        periodId: period.id,
        status: input.runStatus,
        createdById: input.userId,
      },
    });
  }
  return period;
}

describe("resolveSalaryEffectiveFrom", () => {
  it("anchors a salary with no hire date to the earliest open period that has not been run", async () => {
    const { companyId, userId } = await makeCompany("anchor");

    await makePeriod({
      companyId,
      userId,
      periodKey: "2026-01",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      status: "APPROVED",
    });
    await makePeriod({
      companyId,
      userId,
      periodKey: "2026-02",
      startDate: new Date("2026-02-01T00:00:00.000Z"),
    });
    await makePeriod({
      companyId,
      userId,
      periodKey: "2026-03",
      startDate: new Date("2026-03-01T00:00:00.000Z"),
      runStatus: "SUBMITTED",
    });
    await makePeriod({
      companyId,
      userId,
      periodKey: "2026-04",
      startDate: new Date("2026-04-01T00:00:00.000Z"),
    });

    await expect(
      resolveSalaryEffectiveFrom({ companyId, hireDate: null }),
    ).resolves.toEqual(new Date("2026-02-01T00:00:00.000Z"));
  }, 20_000);

  it("uses the hire date when the employee has one", async () => {
    const { companyId, userId } = await makeCompany("hire-date");
    await makePeriod({
      companyId,
      userId,
      periodKey: "2026-02",
      startDate: new Date("2026-02-01T00:00:00.000Z"),
    });

    const hireDate = new Date("2026-06-15T00:00:00.000Z");
    await expect(
      resolveSalaryEffectiveFrom({ companyId, hireDate }),
    ).resolves.toEqual(hireDate);
  }, 20_000);

  it("does not move a salary into the future when every open period is in the future", async () => {
    const { companyId, userId } = await makeCompany("future");
    await makePeriod({
      companyId,
      userId,
      periodKey: "2099-01",
      startDate: new Date("2099-01-01T00:00:00.000Z"),
    });

    const before = new Date();
    const result = await resolveSalaryEffectiveFrom({ companyId, hireDate: null });
    const after = new Date();

    expect(result.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(result.getTime()).toBeLessThanOrEqual(after.getTime());
  }, 20_000);
});
