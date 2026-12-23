import type { ExpenseClaimStatus, FdmsCheckStatus, PrismaClient } from "@prisma/client";

import { CLAIM_STATE } from "./claims-list";
import { dayOf, money, shortDay, weekdayDay } from "./format";
import { facesOf, historyOf, historyWhen, postingRows, type Faces, type HistoryItem, type PostingRow } from "./record-view";
import { CATEGORY_WORD } from "./requisition-record";

/**
 * One expense claim in Finance (`BkClaim`, D13): what someone spent from their
 * own pocket, its lines and receipts, what it posted (against 2190 Staff claims
 * payable, and out of a money account when reimbursed), and its history.
 */

export type ClaimLineRecord = {
  id: string;
  date: string | null;
  category: string;
  description: string;
  receipt: { url: string; name: string } | null;
  ftiNumber: string | null;
  fdmsStatus: FdmsCheckStatus;
  vat: number;
  amount: number;
  project: string | null;
  costCentre: string | null;
};

export type ClaimRecord = {
  id: string;
  number: string;
  status: ExpenseClaimStatus;
  state: string;
  title: string;
  currency: string;
  total: number;
  vatTotal: number;
  notes: string | null;
  needsReview: boolean;
  reviewNote: string | null;
  claimant: { id: string; name: string; role: string | null };
  lines: ClaimLineRecord[];
  posting: PostingRow[];
  entries: number;
  history: HistoryItem[];
  faces: Faces;
  details: {
    submitted: string | null;
    paidFrom: string | null;
    paidOn: string | null;
    projects: string | null;
    costCentres: string | null;
  };
  people: {
    approved: string | null;
    paidBy: string | null;
    voidedBy: string | null;
  };
  claimantId: string;
  overLimit: boolean;
  decisionNote: string | null;
  voidReason: string | null;
};

export type ClaimRecordPage = ClaimRecord & {
  can: {
    submit: boolean;
    decide: boolean;
    why: string | null;
    pay: boolean;
    payWhy: string | null;
    voidReimbursement: boolean;
  };
  accounts: Array<{ id: string; name: string; currency: string; isFloat: boolean }>;
};

type Db = Pick<PrismaClient, "expenseClaim" | "journalEntry" | "user" | "crmProject" | "costCenter">;

const round = (n: number) => Math.round(n * 100) / 100;
const ROLE_WORD: Record<string, string> = {
  SUPERADMIN: "owner",
  MANAGER: "manager",
  FINANCE_OFFICER: "accountant",
  SALES_REP: "rep",
  SALES_EXEC: "rep",
  CLERK: "clerk",
  CASHIER: "cashier",
  STOCK_CLERK: "stock clerk",
  SHOP_MANAGER: "shop manager",
};

const SOURCES = ["EXPENSE_CLAIM", "EXPENSE_CLAIM_PAYMENT"] as const;

export async function readClaimRecord(db: Db, companyId: string, id: string, now = new Date()): Promise<ClaimRecord | null> {
  const row = await db.expenseClaim.findFirst({
    where: { id, companyId },
    include: {
      claimant: { select: { id: true, name: true, role: true, image: true } },
      bankAccount: { select: { name: true } },
      lines: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!row) return null;

  const actorIds = [...new Set([row.approvedById, row.paidById, row.voidedById].filter((value): value is string => Boolean(value)))];
  const projectIds = [...new Set(row.lines.map((line) => line.projectId).filter((value): value is string => Boolean(value)))];
  const costCenterIds = [...new Set(row.lines.map((line) => line.costCenterId).filter((value): value is string => Boolean(value)))];

  const [entries, actors, projects, costCenters] = await Promise.all([
    db.journalEntry.findMany({
      where: {
        companyId,
        sourceType: { in: [...SOURCES] },
        OR: [{ sourceId: id }, { sourceId: { startsWith: `${id}:` } }, { sourceId: `void:${id}` }, { sourceId: { startsWith: `void:${id}:` } }],
      },
      orderBy: [{ entryDate: "asc" }, { entryNumber: "asc" }],
      select: { entryNumber: true, entryDate: true, lines: { select: { debit: true, credit: true, account: { select: { code: true, name: true } } } } },
    }),
    actorIds.length
      ? db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, image: true } })
      : Promise.resolve([]),
    projectIds.length
      ? db.crmProject.findMany({ where: { companyId, id: { in: projectIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    costCenterIds.length
      ? db.costCenter.findMany({ where: { companyId, id: { in: costCenterIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);

  const userMap = new Map(actors.map((user) => [user.id, user]));
  const projectMap = new Map(projects.map((project) => [project.id, project.name]));
  const costCenterMap = new Map(costCenters.map((cc) => [cc.id, cc.name]));

  const approvedBy = row.approvedById ? (userMap.get(row.approvedById) ?? null) : null;
  const paidBy = row.paidById ? (userMap.get(row.paidById) ?? null) : null;
  const voidedBy = row.voidedById ? (userMap.get(row.voidedById) ?? null) : null;

  const lines: ClaimLineRecord[] = row.lines.map((line) => ({
    id: line.id,
    date: line.spentOn ? shortDay(dayOf(line.spentOn)) : null,
    category: CATEGORY_WORD[line.category] ?? "Other",
    description: line.description,
    receipt: line.receiptUrl ? { url: line.receiptUrl, name: "Slip" } : null,
    ftiNumber: line.ftiNumber,
    fdmsStatus: line.fdmsStatus,
    vat: round(Number(line.taxAmount)),
    amount: round(Number(line.amount)),
    project: line.projectId ? (projectMap.get(line.projectId) ?? null) : null,
    costCentre: line.costCenterId ? (costCenterMap.get(line.costCenterId) ?? null) : null,
  }));

  const total = round(Number(row.total));
  const vatTotal = round(lines.reduce((sum, line) => sum + (line.fdmsStatus === "VALID" ? line.vat : 0), 0));

  const firstDesc = lines[0]?.description ?? row.notes ?? "Expense claim";
  const title = lines.length > 1 ? `${firstDesc} (+${lines.length - 1} more)` : firstDesc;

  const history: Array<HistoryItem & { at: Date }> = [];
  const when = (value: Date) => historyWhen(value, now);
  history.push({
    tone: "",
    text: `${row.claimant.name} recorded ${money(total, row.currency)}`,
    when: when(row.createdAt),
    at: row.createdAt,
  });
  if (row.submittedAt) {
    history.push({
      tone: "in",
      text: `${row.claimant.name} sent it for approval`,
      when: when(row.submittedAt),
      at: row.submittedAt,
    });
  }
  if (row.approvedAt && row.status !== "REJECTED") {
    history.push({
      tone: "ok",
      text: `${approvedBy?.name ?? "Someone"} approved it`,
      when: when(row.approvedAt),
      at: row.approvedAt,
    });
  }
  if (row.status === "REJECTED" && row.approvedAt) {
    history.push({
      tone: "wa",
      text: `${approvedBy?.name ?? "Someone"} did not approve it${row.decisionNote ? `: ${row.decisionNote}` : ""}`,
      when: when(row.approvedAt),
      at: row.approvedAt,
    });
  }
  if (row.paidAt) {
    history.push({
      tone: "ok",
      text: `${paidBy?.name ?? "Someone"} paid back ${money(total, row.currency)}${row.bankAccount ? ` from ${row.bankAccount.name}` : ""}`,
      when: when(row.paidAt),
      at: row.paidAt,
    });
  }
  if (row.voidedAt) {
    history.push({
      tone: "wa",
      text: `${voidedBy?.name ?? "Someone"} voided it${row.voidReason ? `: ${row.voidReason}` : ""}`,
      when: when(row.voidedAt),
      at: row.voidedAt,
    });
  }

  const projectNames = [...new Set(lines.map((line) => line.project).filter((v): v is string => Boolean(v)))];
  const costCentreNames = [...new Set(lines.map((line) => line.costCentre).filter((v): v is string => Boolean(v)))];

  return {
    id: row.id,
    number: row.claimNo ?? "Draft",
    status: row.status,
    state: CLAIM_STATE[row.status],
    title,
    currency: row.currency,
    total,
    vatTotal,
    notes: row.notes,
    needsReview: row.needsReview,
    reviewNote: row.reviewNote,
    claimant: {
      id: row.claimant.id,
      name: row.claimant.name,
      role: ROLE_WORD[(row.claimant.role ?? "").toUpperCase()] ?? null,
    },
    lines,
    posting: postingRows(entries),
    entries: entries.length,
    history: historyOf(history),
    faces: facesOf(row.claimant, approvedBy, paidBy, voidedBy),
    details: {
      submitted: row.submittedAt ? weekdayDay(dayOf(row.submittedAt)) : null,
      paidFrom: row.bankAccount?.name ?? null,
      paidOn: row.paidAt ? weekdayDay(dayOf(row.paidAt)) : null,
      projects: projectNames.length ? projectNames.join(", ") : null,
      costCentres: costCentreNames.length ? costCentreNames.join(", ") : null,
    },
    people: {
      approved: row.status === "REJECTED" ? null : (approvedBy?.name ?? null),
      paidBy: paidBy?.name ?? null,
      voidedBy: voidedBy?.name ?? null,
    },
    claimantId: row.claimantId,
    overLimit: row.approvalLimit != null && total > Number(row.approvalLimit) + 0.004,
    decisionNote: row.decisionNote,
    voidReason: row.voidReason,
  };
}
