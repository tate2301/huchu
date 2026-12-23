import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, successResponse, validateSession } from "@/lib/api-utils";
import { readClaimRecord } from "@/lib/books/claim-record";
import { booksActor, canDo, tierOf, voidDocument } from "@/lib/books/core";
import { decideClaim, reimburseClaim, submitClaim, voidClaimReimbursement } from "@/lib/books/core/claims";
import { refusedResponse } from "@/lib/books/core/refused";
import { prisma } from "@/lib/prisma";

/** One claim in Books (`BkClaim`, D13), with what this person may do. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { id } = await params;
    const actor = await booksActor(sessionResult.session);
    const record = await readClaimRecord(prisma, actor.companyId, id);
    if (!record) return errorResponse("Claim not found", 404);

    const canViewAll =
      canDo(actor, "approve", { kind: "claim" }).allowed ||
      canDo(actor, "view", { area: "bills" }).allowed;
    if (!canViewAll && record.claimantId !== actor.userId) {
      return errorResponse("You cannot view this claim.", 403);
    }

    const isOwner = tierOf(actor) === "owner";
    const decide = canDo(actor, "approve", { kind: "claim", ownerId: record.claimantId });
    const ownerOnly = record.overLimit && !isOwner;
    const waiting = record.status === "SUBMITTED";
    const payCheck = canDo(actor, "pay", { kind: "claim" });
    const canPaySelfOrOther = isOwner || record.claimantId !== actor.userId;

    const accounts = await prisma.bankAccount.findMany({
      where: { companyId: actor.companyId, isActive: true, isFloat: false },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      select: { id: true, name: true, currency: true, isFloat: true },
    });

    return successResponse({
      ...record,
      can: {
        submit:
          record.status === "DRAFT" &&
          (record.claimantId === actor.userId || canDo(actor, "draft.edit", { kind: "claim", ownerId: record.claimantId }).allowed),
        decide: waiting && decide.allowed && !ownerOnly,
        why: !waiting ? null : !decide.allowed ? decide.reason : ownerOnly ? "Over its limit, only the owner approves it." : null,
        pay: record.status === "APPROVED" && payCheck.allowed && canPaySelfOrOther,
        payWhy:
          record.status !== "APPROVED"
            ? null
            : !payCheck.allowed
              ? payCheck.reason
              : !canPaySelfOrOther
                ? "Someone else must pay back your own claim."
                : null,
        voidReimbursement: record.status === "PAID" && canDo(actor, "void", { kind: "claim" }).allowed,
      },
      accounts,
    });
  } catch (error) {
    console.error("[API] GET /api/books/claims/[id] error:", error);
    return errorResponse("Could not read the claim");
  }
}

/** A claim's moves (D13, books-final §4.12): submit, approve or reject, reimburse, void either. */
const actionSchema = z.object({
  action: z.enum(["submit", "approve", "reject", "reimburse", "void", "void-reimbursement"]),
  note: z.string().trim().max(1000).nullable().optional(),
  reason: z.string().trim().min(3).max(300).optional(),
  bankAccountId: z.string().uuid().optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const sessionResult = await validateSession(request);
    if (sessionResult instanceof NextResponse) return sessionResult;
    const { id } = await params;
    const body = actionSchema.parse(await request.json());
    const actor = await booksActor(sessionResult.session);
    switch (body.action) {
      case "submit":
        return successResponse(await submitClaim(actor, id));
      case "approve":
      case "reject":
        return successResponse((await decideClaim(actor, id, { approve: body.action === "approve", note: body.note })).claim);
      case "reimburse":
        if (!body.bankAccountId) return errorResponse("Choose the account it is paid from.", 400);
        return successResponse((await reimburseClaim(actor, id, { bankAccountId: body.bankAccountId })).claim);
      case "void":
      case "void-reimbursement":
        if (!body.reason) return errorResponse("Say why, in a few words. The reason is kept in the audit trail.", 400);
        return successResponse(body.action === "void" ? await voidDocument(actor, "claim", id, { reason: body.reason }) : await voidClaimReimbursement(actor, id, body.reason));
    }
  } catch (error) {
    const refused = refusedResponse(error);
    if (refused) return refused;
    console.error("[API] PATCH /api/books/claims/[id] error:", error);
    return errorResponse("Could not change the claim");
  }
}
