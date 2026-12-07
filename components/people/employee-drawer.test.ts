import { describe, expect, it } from "vitest";

import { employeeRequestBody, type EmployeeDrawerForm } from "./employee-drawer";

const form = (over: Partial<EmployeeDrawerForm> = {}): EmployeeDrawerForm => ({
  name: "Ruva Moyo",
  phone: "+263771234567",
  email: "",
  nationalIdNumber: "",
  passportPhotoUrl: "https://corelith.app/assets/placeholder-avatar.png",
  nextOfKinName: "Ruva Moyo",
  nextOfKinPhone: "+263771234567",
  villageOfOrigin: "Harare",
  departmentId: "",
  position: "MANAGER",
  gradeId: "",
  supervisorId: "",
  employmentType: "FULL_TIME",
  compensationTemplateId: "",
  hireDate: "2026-12-05",
  defaultCurrency: "USD",
  isActive: true,
  ...over,
});

describe("the employee request body", () => {
  it("leaves out every field a new employee left empty, so the API does not refuse it", () => {
    const body = employeeRequestBody(form(), false);
    for (const key of ["nationalIdNumber", "departmentId", "gradeId", "supervisorId", "compensationTemplateId", "email"]) expect(body, key).not.toHaveProperty(key);
    expect(body).toMatchObject({ name: "Ruva Moyo", phone: "+263771234567", position: "MANAGER", employmentType: "FULL_TIME", hireDate: "2026-12-05", isActive: true });
  });

  it("keeps what was filled in", () => {
    const id = "6f2c0f8e-3d0b-4c9a-9a57-0a6f6f3a9b11";
    expect(employeeRequestBody(form({ departmentId: id, nationalIdNumber: "63-123456-X-78" }), false)).toMatchObject({ departmentId: id, nationalIdNumber: "63-123456-X-78" });
  });

  it("clears the fields an edit may clear with null, and leaves the rest out", () => {
    const body = employeeRequestBody(form(), true);
    expect(body).toMatchObject({ nationalIdNumber: null, departmentId: null, gradeId: null, supervisorId: null });
    expect(body).not.toHaveProperty("compensationTemplateId");
    expect(body).not.toHaveProperty("email");
  });
});
