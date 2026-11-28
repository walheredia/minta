"use client"

import { useId, useState } from "react"
import { ChevronDown, CircleAlert, Info } from "lucide-react"
import { InlineNameEdit } from "@/components/inline-name-edit"
import { Button } from "@/components/ui/button"
import {
  CURRENCIES,
  commitmentDiffers,
  monthName,
  shortDate,
  type CardAccount,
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
}

const overline = "text-xs font-medium uppercase tracking-wider text-muted-foreground"

/**
 * One Card Account on the Tarjetas screen: its name (alias, editable), its
 * Cards, what its next Statement already carries, its recent Statements and
 * its Cuotas pendientes.
 */
export function CardAccountCard({ account, onRename, onDismiss }: CardAccountCardProps) {
  const titleId = useId()
  const meta = [account.alias ? account.issuer : null, account.accountSuffix ? `cuenta ••${account.accountSuffix}` : null]
    .filter(Boolean)
    .join(" · ")

  return (
    <article
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10 dark:shadow-none"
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

      <NextStatement account={account} />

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
          <ul className="mt-2 flex flex-col gap-1 text-sm tabular-nums">
            {account.recentStatements.map((statement) => (
              <li key={statement.id} className="flex justify-between gap-3">
                <span>Cierre {shortDate(statement.closingDate)}</span>
                <span className="text-muted-foreground">vence {shortDate(statement.dueDate)}</span>
              </li>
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

/** What the next Statement already carries, per Currency, with a note when the sources disagree. */
function NextStatement({ account }: { account: CardAccount }) {
  const next = account.nextStatement
  const committed = next ? CURRENCIES.flatMap((currency) => (next[currency] ? [{ currency, ...next[currency] }] : [])) : []
  const differing = committed.filter(commitmentDiffers)

  return (
    <section aria-label="Próximo resumen" className="border-t bg-muted/40 px-4 py-3 sm:px-5">
      <h3 className={overline}>{next ? `Próximo resumen · ${monthName(next.month)}` : "Próximo resumen"}</h3>
      {committed.length > 0 ? (
        <div className="mt-1 flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {committed.map((commitment) => (
            <p key={commitment.currency} className="flex items-baseline gap-1.5">
              <span className="text-xl font-semibold tracking-tight tabular-nums">
                {formatAmount(commitment.amount, commitment.currency)}
              </span>
              <span className="text-xs text-muted-foreground">{commitment.currency}</span>
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">No hay cuotas anotadas para ese resumen.</p>
      )}
      {differing.map((commitment) => (
        <p key={commitment.currency} className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>
            {`El último resumen dice ${formatAmount(commitment.amount, commitment.currency)}. Las cuotas que tenemos anotadas suman ${formatAmount(commitment.fromInstallments!, commitment.currency)}.`}
          </span>
        </p>
      ))}
    </section>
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
            size="sm"
            className="h-10 pointer-fine:h-7"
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
