"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, FileWarning, CircleDot } from "lucide-react"
import { InlineNameEdit } from "@/components/inline-name-edit"
import { cardSurface } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { StatementPaymentForm } from "@/components/statement-payment-form"
import {
  monthName,
  paymentStatus,
  shortDate,
  type CardAccount,
  type StatementPayment,
} from "@/lib/card-accounts"
import { formatAmount } from "@/lib/expenses"
import type { UpcomingInstallment } from "@/lib/statement-imports"
import { cn } from "@/lib/utils"

interface CardAccountCardProps {
  account: CardAccount
  /** Saves the alias (blank clears it); resolves false when it failed. */
  onRename: (alias: string) => Promise<boolean>
  /** Dismisses a Cuota pendiente; resolves false when it failed. */
  onDismiss: (upcomingId: string) => Promise<boolean>
  /** Records or replaces a Statement's payment; resolves to error messages, or null when it worked. */
  onSavePayment: (statementId: string, payment: StatementPayment) => Promise<string[] | null>
  /** Removes a Statement's payment; resolves to error messages, or null when it worked. */
  onRemovePayment: (statementId: string) => Promise<string[] | null>
}

const overline = "text-xs font-medium uppercase tracking-wider text-muted-foreground"

/**
 * One Card Account on the Tarjetas screen: its name (alias, editable), its
 * Cards, a Statement it is missing, its recent Statements (with what was
 * paid on each) and its Cuotas pendientes.
 */
export function CardAccountCard({ account, onRename, onDismiss, onSavePayment, onRemovePayment }: CardAccountCardProps) {
  const titleId = useId()
  const meta = [account.alias ? account.issuer : null, account.accountSuffix ? `cuenta ••${account.accountSuffix}` : null]
    .filter(Boolean)
    .join(" · ")

  return (
    <article
      aria-labelledby={titleId}
      className={cn(cardSurface, "flex min-w-0 flex-col")}
    >
      <header className="flex flex-col gap-0.5 px-4 pt-3 pb-3 sm:px-5">
        <InlineNameEdit
          name={account.displayName}
          value={account.alias ?? ""}
          label="Nombre de la cuenta"
          placeholder={account.displayName}
          maxLength={80}
          allowEmpty
          onSave={onRename}
        >
          <h2 id={titleId} className="truncate text-base font-semibold">
            {account.displayName}
          </h2>
        </InlineNameEdit>
        {meta && <p className="text-xs text-muted-foreground">{meta}</p>}
      </header>

      {account.missingStatementMonth && <MissingStatementNotice month={account.missingStatementMonth} />}

      <section aria-label="Tarjetas" className="border-t px-4 py-3 sm:px-5">
        <ul className="flex flex-col gap-2">
          {account.cards.map((card) => (
            <li key={card.id} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate font-medium">{card.label}</span>
                {card.lastFour && <span className="text-xs text-muted-foreground tabular-nums">••{card.lastFour}</span>}
              </span>
              <span className="flex shrink-0 items-baseline gap-2 text-muted-foreground">
                <span className="max-w-40 truncate">{card.cardholder.name}</span>
                {card.additional && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">adicional</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {account.recentStatements.length > 0 && (
        <section aria-label="Últimos resúmenes" className="border-t px-4 py-3 sm:px-5">
          <h3 className={overline}>Últimos resúmenes</h3>
          <ul className="mt-1 flex flex-col divide-y">
            {account.recentStatements.map((statement) => (
              <StatementRow
                key={statement.id}
                statement={statement}
                onSavePayment={(payment) => onSavePayment(statement.id, payment)}
                onRemovePayment={() => onRemovePayment(statement.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {account.upcomingInstallments.length > 0 && (
        <UpcomingInstallments upcoming={account.upcomingInstallments} onDismiss={onDismiss} />
      )}
    </article>
  )
}

/** A Statement that should have closed and wasn't imported: the Commitment misses its balance. */
function MissingStatementNotice({ month }: { month: string }) {
  return (
    <p className="flex items-start gap-2 border-t bg-muted/40 px-4 py-3 text-sm sm:px-5">
      <FileWarning aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>
        {`Ya cerró el resumen de ${monthName(month)}. `}
        <Link href="/gastos" className="font-medium text-primary underline-offset-4 hover:underline">
          Importalo
        </Link>
        {" para ver lo que tenés que pagar."}
      </span>
    </p>
  )
}

/** One recent Statement: its dates, whether it was paid, and the inline Statement Payment form. */
function StatementRow({
  statement,
  onSavePayment,
  onRemovePayment,
}: {
  statement: CardAccount["recentStatements"][number]
  onSavePayment: (payment: StatementPayment) => Promise<string[] | null>
  onRemovePayment: () => Promise<string[] | null>
}) {
  const [editing, setEditing] = useState(false)
  const { payment } = statement
  const StatusIcon = !payment ? CircleDashed : payment.kind === "FULL" ? CircleCheck : CircleDot
  const paid = payment
    ? [payment.amountArs && formatAmount(payment.amountArs, "ARS"), payment.amountUsd && formatAmount(payment.amountUsd, "USD")]
        .filter(Boolean)
        .join(" + ")
    : null

  return (
    <li className="flex flex-col py-2.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <div className="flex min-w-0 flex-col tabular-nums">
          <span>
            Cierre {shortDate(statement.closingDate)}
            <span className="text-muted-foreground"> · vence {shortDate(statement.dueDate)}</span>
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <StatusIcon aria-hidden className={cn("size-3.5 shrink-0", payment && "text-primary")} />
            <span className="truncate">
              {paymentStatus(payment)}
              {paid && ` · ${paid}`}
            </span>
          </span>
        </div>
        {!editing && (
          <Button
            type="button"
            variant="ghost"
            size="compact"
            onClick={() => setEditing(true)}
            aria-label={`${payment ? "Editar pago" : "Registrar pago"} del resumen con cierre ${shortDate(statement.closingDate)}`}
          >
            {payment ? "Editar pago" : "Registrar pago"}
          </Button>
        )}
      </div>
      {editing && (
        <StatementPaymentForm
          label={`Pago del resumen con cierre ${shortDate(statement.closingDate)}`}
          payment={payment}
          balanceDue={statement.balanceDue}
          onSave={async (next) => {
            const failure = await onSavePayment(next)
            if (!failure) setEditing(false)
            return failure
          }}
          onRemove={async () => {
            const failure = await onRemovePayment()
            if (!failure) setEditing(false)
            return failure
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </li>
  )
}

function UpcomingInstallments({
  upcoming,
  onDismiss,
}: {
  upcoming: UpcomingInstallment[]
  onDismiss: (upcomingId: string) => Promise<boolean>
}) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const missing = upcoming.filter((installment) => installment.status === "MISSING").length

  return (
    <section className="border-t">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-b-xl px-4 text-left text-sm outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-5"
      >
        <span className="flex items-baseline gap-2">
          <span className="font-medium">Cuotas pendientes</span>
          <span className="text-muted-foreground tabular-nums">{upcoming.length}</span>
          {missing > 0 && (
            <span className="text-xs text-destructive">
              · {missing === 1 ? "1 no apareció" : `${missing} no aparecieron`}
            </span>
          )}
        </span>
        <ChevronDown
          aria-hidden
          className={cn("size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      {open && (
        <ul id={listId} className="divide-y border-t">
          {upcoming.map((installment) => (
            <UpcomingInstallmentRow key={installment.id} installment={installment} onDismiss={onDismiss} />
          ))}
        </ul>
      )}
    </section>
  )
}

function UpcomingInstallmentRow({
  installment,
  onDismiss,
}: {
  installment: UpcomingInstallment
  onDismiss: (upcomingId: string) => Promise<boolean>
}) {
  const [dismissing, setDismissing] = useState(false)
  const [failed, setFailed] = useState(false)
  const isMissing = installment.status === "MISSING"
  const name = `${installment.merchantName}, cuota ${installment.number}/${installment.count}`

  async function handleDismiss() {
    setDismissing(true)
    setFailed(false)
    const dismissed = await onDismiss(installment.id)
    if (!dismissed) {
      setDismissing(false)
      setFailed(true)
    }
  }

  return (
    <li aria-label={name} className="flex flex-col gap-1 px-4 py-2.5 sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm">{installment.merchantName}</span>
          <span className="text-xs text-muted-foreground">
            Cuota {installment.number}/{installment.count} · {monthName(installment.expectedBillingMonth)}
          </span>
        </div>
        <span className="shrink-0 text-sm tabular-nums">{formatAmount(installment.amount, installment.currency)}</span>
      </div>
      {isMissing && (
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-xs text-destructive">
            <CircleAlert aria-hidden className="size-3.5" />
            No apareció
          </span>
          <Button
            type="button"
            variant="ghost"
            size="compact"
            disabled={dismissing}
            onClick={() => void handleDismiss()}
          >
            Descartar
          </Button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          No pudimos descartarla. Probá otra vez.
        </p>
      )}
    </li>
  )
}
