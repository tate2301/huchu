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

import { PATCH } from "./route";

const suite = crypto.randomUUID().slice(0, 8);
const PERIOD_START = new Date("2026-02-01T00:00:00.000Z");

let companyId: string;
let userId: string;

beforeAll(async () => {
  const company = await prisma.company.create({
    data: { name: `Employee patch ${suite}`, slug: `employee-patch-${suite}` },
    select: { id: true },
  });
  companyId = company.id;
  const user = await prisma.user.create({
    data: {
      companyId,
      email: `employee-patch-${suite}@example.invalid`,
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

describe("PATCH /api/employees/[id]", () => {
  it("accepts cleared nullable fields and anchors a new salary to the earliest unrun period", async () => {
    const employee = await prisma.employee.create({
      data: {
        companyId,
        employeeId: `EMP-${suite}`,
        name: "Ada Moyo",
        phone: "0772000000",
        nextOfKinName: "Not provided",
        nextOfKinPhone: "0772000000",
        passportPhotoUrl: "",
        villageOfOrigin: "Unspecified",
        defaultCurrency: "USD",
      },
      select: { id: true },
    });

    const request = new NextRequest(`http://test.local/api/employees/${employee.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nationalIdNumber: null,
        dateOfBirth: null,
        jobTitle: null,
        departmentId: null,
        gradeId: null,
        supervisorId: null,
        hireDate: null,
        villageOfOrigin: null,
        nextOfKinName: null,
        nextOfKinPhone: null,
        passportPhotoUrl: null,
        bankName: null,
        bankAccountNumber: null,
        bankBranchCode: null,
        mobileMoneyProvider: null,
        mobileMoneyNumber: null,
        taxNumber: null,
        nssaNumber: null,
        salaries: [
          { currency: "USD", monthlyAmount: 750 },
          { currency: "ZWG", monthlyAmount: 0 },
        ],
      }),
    });

    const response = await PATCH(request, { params: Promise.resolve({ id: employee.id }) });
    expect(response.status).toBe(200);

    const updated = await prisma.employee.findUniqueOrThrow({
      where: { id: employee.id },
      include: { fixedSalary: true, compensationProfiles: true },
    });
    expect(updated.hireDate).toBeNull();
    expect(updated.nationalIdNumber).toBeNull();
    expect(updated.villageOfOrigin).toBe("");
    expect(updated.nextOfKinName).toBe("");
    expect(updated.nextOfKinPhone).toBe("");
    expect(updated.passportPhotoUrl).toBe("");
    expect(updated.fixedSalary?.monthlyAmount).toBe(750);
    expect(updated.compensationProfiles).toHaveLength(1);
    const profile = updated.compensationProfiles[0]!;
    expect(profile.currency).toBe("USD");
    expect(Number(profile.baseAmount)).toBe(750);
    expect(profile.status).toBe("ACTIVE");
    expect(profile.workflowStatus).toBe("APPROVED");
    expect(profile.effectiveFrom.toISOString()).toBe(PERIOD_START.toISOString());
  });
});
