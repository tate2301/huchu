import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { validateSessionMock } = vi.hoisted(() => ({
  validateSessionMock: vi.fn(),
}));

vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils");
  return { ...actual, validateSession: validateSessionMock };
});

import { prisma } from "@/lib/prisma";

import { POST } from "./route";

const suite = crypto.randomUUID().slice(0, 8);
const PERIOD_START = new Date("2026-02-01T00:00:00.000Z");

let companyId: string;
let userId: string;

beforeAll(async () => {
  const company = await prisma.company.create({
    data: { name: `Employees route ${suite}`, slug: `employees-route-${suite}` },
    select: { id: true },
  });
  companyId = company.id;
  const user = await prisma.user.create({
    data: {
      companyId,
      email: `employees-route-${suite}@example.invalid`,
      name: "Payroll Manager",
      role: "MANAGER",
    },
    select: { id: true },
  });
  userId = user.id;
  await prisma.payrollPeriod.create({
    data: {
      companyId,
      periodKey: "2026-02",
      startDate: PERIOD_START,
      endDate: new Date("2026-02-28T23:59:59.999Z"),
      dueDate: new Date("2026-02-28T23:59:59.999Z"),
      createdById: userId,
    },
  });
  validateSessionMock.mockResolvedValue({
    session: {
      user: {
        id: userId,
        companyId,
        role: "MANAGER",
        workspaceProfile: "GENERAL",
        enabledFeatures: [],
      },
    },
  });
});

afterAll(async () => {
  if (!companyId) return;
  await prisma.compensationProfile.deleteMany({ where: { employee: { companyId } } });
  await prisma.fixedSalary.deleteMany({ where: { employee: { companyId } } });
  await prisma.employee.deleteMany({ where: { companyId } });
  await prisma.payrollPeriod.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
});

describe("POST /api/employees", () => {
  it("accepts the employee sheet's nullable fields and saves its salaries", async () => {
    const request = new NextRequest("http://test.local/api/employees", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Ada Moyo",
        phone: "0772000000",
        nationalIdNumber: null,
        dateOfBirth: null,
        villageOfOrigin: "Unspecified",
        nextOfKinName: "Not provided",
        nextOfKinPhone: "0772000000",
        jobTitle: null,
        departmentId: null,
        gradeId: null,
        supervisorId: null,
        employmentType: "FULL_TIME",
        hireDate: null,
        defaultCurrency: "USD",
        bankName: null,
        bankAccountNumber: null,
        bankBranchCode: null,
        mobileMoneyProvider: "EcoCash",
        mobileMoneyNumber: null,
        taxNumber: null,
        nssaNumber: null,
        taxStatus: "STANDARD",
        hasDisability: false,
        salaries: [{ currency: "USD", monthlyAmount: 500 }],
      }),
    });

    const response = await POST(request);
    const body = await response.json();
    expect(response.status).toBe(201);

    const employee = await prisma.employee.findUniqueOrThrow({
      where: { id: body.employee.id },
      include: { fixedSalary: true, compensationProfiles: true },
    });
    expect(employee.hireDate).toBeNull();
    expect(employee.nationalIdNumber).toBeNull();
    expect(employee.fixedSalary?.monthlyAmount).toBe(500);
    expect(employee.compensationProfiles).toHaveLength(1);
    const profile = employee.compensationProfiles[0]!;
    expect(profile.currency).toBe("USD");
    expect(Number(profile.baseAmount)).toBe(500);
    expect(profile.status).toBe("ACTIVE");
    expect(profile.workflowStatus).toBe("APPROVED");
    expect(profile.effectiveFrom.toISOString()).toBe(PERIOD_START.toISOString());
  });
});
