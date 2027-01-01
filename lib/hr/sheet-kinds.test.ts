import { describe, expect, it } from "vitest";

import type { SheetCtx, SheetValues } from "@/lib/workspace/sheet-kind";

import { HR_SHEETS } from "./sheet-kinds";

const employee = HR_SHEETS["hr-employee"]!;

function ctx(id: string | null): SheetCtx {
  return {
    params: new URLSearchParams(),
    id,
    user: { id: "user-1", name: "Payroll Manager", role: "MANAGER" },
    can: () => true,
  };
}

function values(overrides: Partial<SheetValues> = {}): SheetValues {
  return {
    name: "Ada Moyo",
    employeeId: "",
    phone: "0772000000",
    nationalIdNumber: "",
    dateOfBirth: null,
    villageOfOrigin: "",
    nextOfKinName: "",
    nextOfKinPhone: "",
    jobTitle: "",
    department: null,
    grade: null,
    supervisor: null,
    employmentType: "Full time",
    hireDate: null,
    salaryMode: "USD only",
    usdSalary: "500",
    zwgSalary: "",
    payoutMethod: "Mobile money",
    bankName: "",
    bankAccountNumber: "",
    bankBranchCode: "",
    mobileMoneyProvider: "EcoCash",
    mobileMoneyNumber: "",
    taxNumber: "",
    nssaNumber: "",
    taxStatus: "Standard PAYE",
    hasDisability: false,
    ...overrides,
  };
}

describe("the hr-employee sheet request", () => {
  it("sends the salary and does not invent a position the API rejects", () => {
    const request = employee.submit(values(), ctx(null));
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("/api/employees");
    const body = request?.body as Record<string, unknown>;
    expect(body.salaries).toEqual([{ currency: "USD", monthlyAmount: 500 }]);
    expect(body).not.toHaveProperty("position");
    expect(body).not.toHaveProperty("passportPhotoUrl");
    expect(body).not.toHaveProperty("monthlySalary");
  });

  it("keeps a missing hire date missing when editing an employee", () => {
    const request = employee.submit(values({ hireDate: null }), ctx("emp-1"));
    expect(request?.method).toBe("PATCH");
    expect(request?.url).toBe("/api/employees/emp-1");
    expect((request?.body as Record<string, unknown>).hireDate).toBeNull();
  });
});
