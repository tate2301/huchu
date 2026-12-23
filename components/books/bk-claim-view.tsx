"use client";

import * as React from "react";

import { Person } from "@/components/core";
import type { ClaimRecordPage } from "@/lib/books/claim-record";
import { money } from "@/lib/books/format";

import { BkState } from "./bk-list";
import { Bleed, Callout, History, Named, PostingTable, RailSection, RecordHead, Section, Strip } from "./bk-record";

const PILL: Record<string, string> = {
  DRAFT: "pill-n",
  SUBMITTED: "pill-warn",
  APPROVED: "pill-info",
  REJECTED: "pill-plain",
  PAID: "pill-ok",
  VOIDED: "pill-plain",
};

const FDMS_LABEL = {
  VALID: { text: "Valid", tone: "success" as const },
  NOT_VALID: { text: "Not valid", tone: "warning" as const },
  NOT_CHECKED: { text: "Not checked", tone: "plain" as const },
};

/**
 * One expense claim in Finance (`BkClaim`, D13): who spent what from their own
 * pocket, its lines and slips, what it posted, and its history. On the right,
 * the claim's metadata and who approved or paid it back. Pure.
 */
export function BkClaimView({ record }: { record: ClaimRecordPage }) {
  const c = record.currency;
  const receiptsCount = record.lines.filter((line) => line.receipt).length;
  const tiles = [
    { label: "Total", value: money(record.total, c), note: record.currency },
    {
      label: "Claimable VAT",
      value: record.vatTotal ? money(record.vatTotal, c) : "—",
      note: record.vatTotal ? "Valid FDMS slips" : "None claimed",
    },
    {
      label: "Lines",
      value: String(record.lines.length),
      note: receiptsCount ? `${receiptsCount} ${receiptsCount === 1 ? "slip" : "slips"} attached` : "No slips attached",
    },
    {
      label: record.status === "PAID" ? "Paid from" : "Status",
      value: record.status === "PAID" ? (record.details.paidFrom ?? "Paid") : record.state,
      note:
        record.status === "PAID"
          ? (record.details.paidOn ?? "Reimbursed")
          : record.status === "APPROVED"
            ? "Ready to pay back"
            : record.status === "SUBMITTED"
              ? "Waiting for approval"
              : record.status === "DRAFT"
                ? "Not sent yet"
                : record.state,
    },
  ];

  const totalLineVat = record.lines.reduce((sum, line) => sum + line.vat, 0);

  return (
    <>
      <div className="bk bk-rec bk-has-ph">
        <div className="bk-main">
          <RecordHead
            title={record.title}
            pill={<span className={`pill ${PILL[record.status] ?? "pill-n"}`}>{record.state}</span>}
            line={[
              <Person key="by" name={record.claimant.name} src={record.faces[record.claimant.name]}>
                {record.claimant.role ? `${record.claimant.name}, ${record.claimant.role}` : record.claimant.name}
              </Person>,
              record.number === "Draft" ? "Draft claim" : record.number,
            ]}
          />
          <Strip tiles={tiles} />

          {record.needsReview && record.reviewNote ? (
            <Callout tone="warn" icon="warn">
              <b>Check before sending.</b> {record.reviewNote}
            </Callout>
          ) : null}

          {record.status === "REJECTED" && record.decisionNote ? (
            <Callout tone="plain" icon="warn">
              <b>Not approved.</b> {record.decisionNote}
            </Callout>
          ) : null}

          {record.status === "VOIDED" && record.voidReason ? (
            <Callout tone="plain" icon="warn">
              <b>Voided.</b> {record.voidReason}
            </Callout>
          ) : null}

          <Section id="c1" title="Lines" sum={record.lines.length || null}>
            {record.lines.length ? (
              <Bleed>
                <table className="table" aria-label="Claim lines">
                  <colgroup>
                    <col style={{ width: 96 }} />
                    <col />
                    <col style={{ width: 120 }} />
                    <col style={{ width: 112 }} />
                    <col style={{ width: 92 }} />
                    <col style={{ width: 88 }} />
                    <col style={{ width: 108 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>What</th>
                      <th>Expense</th>
                      <th>FDMS</th>
                      <th>Slip</th>
                      <th className="num">VAT</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {record.lines.map((line) => {
                      const fdms = FDMS_LABEL[line.fdmsStatus] ?? FDMS_LABEL.NOT_CHECKED;
                      return (
                        <tr key={line.id}>
                          <td className="muted">{line.date ?? "—"}</td>
                          <td className="truncate">
                            <span className="cell-lead">{line.description}</span>
                          </td>
                          <td className="muted">{line.category}</td>
                          <td>
                            <BkState tone={fdms.tone}>{fdms.text}</BkState>
                          </td>
                          <td className="truncate">
                            {line.receipt ? (
                              <a href={line.receipt.url} target="_blank" rel="noopener noreferrer">
                                {line.receipt.name}
                              </a>
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </td>
                          <td className="num muted">{line.vat ? money(line.vat, c) : "—"}</td>
                          <td className="num">{money(line.amount, c)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="tot">
                      <td>{record.lines.length === 1 ? "1 line" : `${record.lines.length} lines`}</td>
                      <td />
                      <td />
                      <td />
                      <td />
                      <td className="num">{totalLineVat ? money(totalLineVat, c) : "—"}</td>
                      <td className="num">{money(record.total, c)}</td>
                    </tr>
                  </tfoot>
                </table>
              </Bleed>
            ) : (
              <p className="bk-note">No expense lines recorded.</p>
            )}
          </Section>

          {record.posting.length ? (
            <Section id="c2" title="Posting" sum={record.entries === 1 ? "1 entry" : `${record.entries} entries`}>
              <PostingTable rows={record.posting} />
            </Section>
          ) : null}

          <Section id="c3" title="History">
            <History items={record.history} faces={record.faces} />
          </Section>
        </div>

        <aside className="rail" aria-label={`About ${record.number}`}>
          <RailSection
            title="Claim"
            rows={[
              ["Submitted", record.details.submitted ?? "Not sent yet"],
              ["Paid from", record.details.paidFrom ?? "Not paid yet"],
              ...(record.details.paidOn ? [["Paid on", record.details.paidOn] as [string, React.ReactNode]] : []),
              ...(record.details.projects ? [["Project", record.details.projects] as [string, React.ReactNode]] : []),
              ["Cost centre", record.details.costCentres ?? "None"],
              ...(record.notes ? [["Notes", record.notes] as [string, React.ReactNode]] : []),
            ]}
          />
          <RailSection
            title="Who did what"
            rows={[
              ["Claimant", <Named key="cl" name={record.claimant.name} faces={record.faces} fallback="—" />],
              ["Approved", <Named key="a" name={record.people.approved} faces={record.faces} fallback="Not yet" />],
              ["Paid back", <Named key="p" name={record.people.paidBy} faces={record.faces} fallback="Not yet" />],
              ...(record.people.voidedBy
                ? [["Voided", <Named key="v" name={record.people.voidedBy} faces={record.faces} fallback="—" />] as [string, React.ReactNode]]
                : []),
            ]}
          />
        </aside>
      </div>

      {/* Phone width summary */}
      <div className="bk-ph-only">
        <div className="bk-ph-b">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 15, color: "var(--color-ink-2)" }}>
                <Person name={record.claimant.name} src={record.faces[record.claimant.name]}>
                  {record.claimant.name}
                </Person>{" "}
                claims
              </span>
              <span className={`pill ${PILL[record.status] ?? "pill-n"}`}>{record.state}</span>
            </span>
            <div className="num" style={{ fontSize: 34, fontWeight: 600, color: "var(--color-ink)", letterSpacing: "var(--tracking-display)", textAlign: "left" }}>
              {money(record.total, c)}
            </div>
            <span style={{ fontSize: 15, lineHeight: 1.45, color: "var(--color-ink)" }}>{record.title}</span>
          </div>
          <div className="bk-ph-list">
            <div className="bk-ph-row">
              <span>Lines</span>
              <span>{record.lines.length}</span>
            </div>
            <div className="bk-ph-row">
              <span>Submitted</span>
              <span>{record.details.submitted ?? "Not sent yet"}</span>
            </div>
            <div className="bk-ph-row">
              <span>Paid from</span>
              <span className="truncate">{record.details.paidFrom ?? "Not paid yet"}</span>
            </div>
          </div>
          {record.can.why ? <span style={{ fontSize: 14, color: "var(--color-muted)" }}>{record.can.why}</span> : null}
        </div>
      </div>
    </>
  );
}
