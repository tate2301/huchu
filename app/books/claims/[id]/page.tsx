"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BkClaimView } from "@/components/books/bk-claim-view";
import { ReasonDrawer } from "@/components/books/bk-reason-drawer";
import { BooksError, BooksLoading } from "@/components/books/books-state";
import { BooksPage } from "@/components/books/figures";
import { useUndoMenu } from "@/components/books/undo-dialogs";
import { Button, ButtonGroup, Empty, Kit } from "@/components/core";
import { MenuButton, type MenuEntry } from "@/components/core/menu";
import { PageChrome } from "@/components/layout/page-chrome";
import { useToast } from "@/components/ui/use-toast";
import { ApiError, fetchJson, getApiErrorMessage } from "@/lib/api-client";
import type { ClaimRecordPage } from "@/lib/books/claim-record";
import { money } from "@/lib/books/format";

/**
 * One expense claim in Finance (`BkClaim`, D13): review its lines and slips,
 * submit a draft, approve or reject it, reimburse from a money account, or
 * void / delete as the role allows.
 */
export default function BooksClaimDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id ?? "";
  const client = useQueryClient();
  const { toast } = useToast();
  const [rejecting, setRejecting] = React.useState(false);
  const [voidingReimbursement, setVoidingReimbursement] = React.useState(false);

  const query = useQuery({
    queryKey: ["books", "claim", id],
    queryFn: () => fetchJson<ClaimRecordPage>(`/api/books/claims/${id}`),
    enabled: Boolean(id),
    retry: (count, error) => !(error instanceof ApiError && (error.status === 404 || error.status === 403)) && count < 2,
  });
  const record = query.data;

  const submit = useMutation({
    mutationFn: () => fetchJson(`/api/books/claims/${id}`, { method: "PATCH", body: JSON.stringify({ action: "submit" }) }),
    onSuccess: async () => {
      toast({ title: "Claim sent for approval", description: "Approvers can now review and approve it.", variant: "success" });
      await client.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (error) => toast({ title: "Could not send claim", description: getApiErrorMessage(error, "Check the connection and try again."), variant: "destructive" }),
  });

  const decide = useMutation({
    mutationFn: (input: { approve: boolean; note?: string }) =>
      fetchJson(`/api/books/claims/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: input.approve ? "approve" : "reject", note: input.note ?? null }),
      }).then(() => input.approve),
    onSuccess: async (approved) => {
      toast({
        title: approved ? `${record?.number ?? "Claim"} is approved` : `${record?.number ?? "Claim"} was not approved`,
        description: approved
          ? `It is posted. Pay ${record?.claimant.name ?? "the claimant"} back when you can.`
          : `${record?.claimant.name ?? "The claimant"} is told why.`,
        variant: "success",
      });
      await client.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (error) => toast({ title: "Nothing was changed", description: getApiErrorMessage(error, "Check the connection and try again."), variant: "destructive" }),
  });

  const pay = useMutation({
    mutationFn: (bankAccountId: string) =>
      fetchJson(`/api/books/claims/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "reimburse", bankAccountId }),
      }),
    onSuccess: async () => {
      toast({
        title: `${record?.claimant.name ?? "Claimant"} is paid back ${record ? money(record.total, record.currency) : ""}`.trim(),
        description: `${record?.number ?? "Claim"} is paid.`,
        variant: "success",
      });
      await client.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (error) => toast({ title: "Could not pay back claim", description: getApiErrorMessage(error, "Check the connection and try again."), variant: "destructive" }),
  });

  const voidReimb = useMutation({
    mutationFn: (reason: string) =>
      fetchJson(`/api/books/claims/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "void-reimbursement", reason }),
      }),
    onSuccess: async () => {
      toast({
        title: "Reimbursement voided",
        description: `${record?.number ?? "Claim"} is approved and owed again.`,
        variant: "success",
      });
      await client.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (error) => toast({ title: "Could not void reimbursement", description: getApiErrorMessage(error, "Check the connection and try again."), variant: "destructive" }),
  });

  const [initial, setInitial] = React.useState<string | null>(null);
  React.useEffect(() => setInitial(new URLSearchParams(window.location.search).get("do")), []);
  const undo = useUndoMenu("claim", record?.id ?? null, {
    initial,
    onVoided: async (done) => {
      toast({ title: `${done.label} is voided`, description: done.detail, variant: "success" });
      await client.invalidateQueries({ queryKey: ["books"] });
    },
    onDeleted: async (done) => {
      toast({ title: `${done.label} is deleted`, description: "Its snapshot is in the audit trail.", variant: "success" });
      await client.invalidateQueries({ queryKey: ["books"] });
      router.push("/books/claims");
    },
  });

  const notFound = query.error instanceof ApiError && query.error.status === 404;
  const forbidden = query.error instanceof ApiError && query.error.status === 403;
  const waiting = record?.status === "SUBMITTED";
  const can = record?.can;
  const matchingAccounts = (record?.accounts ?? []).filter((account) => account.currency === record?.currency);

  const menu: MenuEntry[] = record
    ? [
        ...(waiting && can?.decide ? [{ key: "reject", icon: "x" as const, label: "Reject", onSelect: () => setRejecting(true) }] : []),
        ...(can?.voidReimbursement
          ? [{ key: "void-reimbursement", icon: "x" as const, label: "Void reimbursement", onSelect: () => setVoidingReimbursement(true) }]
          : []),
        ...undo.entries,
      ]
    : [];

  const approve = () => (decide.isPending ? undefined : decide.mutate({ approve: true }));

  return (
    <>
      <PageChrome title={record?.number ?? "Claim"} backHref="/books/claims" backLabel="Claims">
        {record ? (
          <Kit contents>
            {record.status === "DRAFT" && can?.submit ? (
              <Button variant="primary" icon="check" shortcut="S" busy={submit.isPending} disabled={submit.isPending} onClick={() => submit.mutate()}>
                Send for approval
              </Button>
            ) : null}
            {waiting && can?.decide ? (
              <ButtonGroup aria-label="Approve, and more">
                <Button variant="primary" icon="check" shortcut="A" busy={decide.isPending} disabled={decide.isPending} onClick={approve}>
                  Approve
                </Button>
                {menu.length ? (
                  <MenuButton variant="primary" iconOnly icon="down" iconEnd={undefined} align="end" label="More actions" aria-label="More actions" items={menu} />
                ) : null}
              </ButtonGroup>
            ) : record.status === "APPROVED" && can?.pay ? (
              <>
                <MenuButton
                  variant="primary"
                  icon="payments"
                  busy={pay.isPending}
                  disabled={pay.isPending}
                  label="Pay back from"
                  items={
                    matchingAccounts.length
                      ? matchingAccounts.map((account) => ({
                          key: account.id,
                          label: account.name,
                          onSelect: () => pay.mutate(account.id),
                        }))
                      : [{ key: "none", label: `No ${record.currency} account to pay from`, disabled: true, onSelect: () => undefined }]
                  }
                >
                  Pay back
                </MenuButton>
                {menu.length ? (
                  <MenuButton iconOnly icon="more" iconEnd={undefined} align="end" label="More actions" aria-label="More actions" items={menu} />
                ) : null}
              </>
            ) : menu.length ? (
              <MenuButton iconOnly icon="more" iconEnd={undefined} align="end" label="More actions" aria-label="More actions" items={menu} />
            ) : null}
          </Kit>
        ) : null}
      </PageChrome>

      <BooksPage screen="bk-a">
        {record ? (
          <>
            <BkClaimView record={record} />
            {waiting ? (
              <div className="bk-ph-acts">
                <Button
                  variant="primary"
                  icon="check"
                  shortcut="A"
                  disabled={!can?.decide || decide.isPending}
                  title={can?.why ?? undefined}
                  busy={decide.isPending}
                  onClick={approve}
                >
                  Approve
                </Button>
                <Button icon="x" disabled={!can?.decide || decide.isPending} onClick={() => setRejecting(true)}>
                  Reject
                </Button>
              </div>
            ) : record.status === "DRAFT" && can?.submit ? (
              <div className="bk-ph-acts">
                <Button variant="primary" icon="check" busy={submit.isPending} disabled={submit.isPending} onClick={() => submit.mutate()}>
                  Send for approval
                </Button>
              </div>
            ) : null}
          </>
        ) : notFound ? (
          <Empty icon="hand" title="There is no such claim here">
            It may have been deleted as a draft, or it belongs to another workspace. Claims lists every one.
          </Empty>
        ) : forbidden ? (
          <Empty icon="hand" title="You cannot open this claim">
            Ask a manager or finance officer if you need access to other people&apos;s claims.
          </Empty>
        ) : query.isError ? (
          <BooksError what="This claim" onRetry={() => query.refetch()} />
        ) : (
          <BooksLoading />
        )}
      </BooksPage>

      {undo.node}

      {record ? (
        <>
          <ReasonDrawer
            open={rejecting}
            onOpenChange={setRejecting}
            title={`Reject ${record.number}`}
            sub={`${record.claimant.name}, ${money(record.total, record.currency)}`}
            what={`${record.claimant.name} is told it was not approved, with your reason. Nothing is posted or paid back.`}
            label="Reject"
            danger={false}
            placeholder="Missing receipt or outside policy"
            onConfirm={async (reason) => {
              await decide.mutateAsync({ approve: false, note: reason });
            }}
          />
          <ReasonDrawer
            open={voidingReimbursement}
            onOpenChange={setVoidingReimbursement}
            title={`Void reimbursement on ${record.number}`}
            sub={`${record.claimant.name}, ${money(record.total, record.currency)}`}
            what="Reverses the bank payout entry. The claim goes back to Approved and can be paid again or voided."
            label="Void reimbursement"
            danger
            placeholder="Paid from the wrong account"
            onConfirm={async (reason) => {
              await voidReimb.mutateAsync(reason);
            }}
          />
        </>
      ) : null}
    </>
  );
}
