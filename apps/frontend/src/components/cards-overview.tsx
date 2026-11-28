"use client"

import { cn } from "cn"
import { useCallback, useEffect, useId, useState } from "react"
import Link from "next/link"
import { CircleAlert, CreditCard } from "lucide-react"
import { CardAccountCard } from "@/components/card-account-card"
import { CardholdersSection } from "@/components/cardholders-section"
import { cardSurface } from "@/components/ui/card"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { apiFetch } from "@/lib/api-client"
import { CURRENCIES, type CardAccountsOverview, type Cardholder } from "@/lib/card-accounts"
import { formatAmount } from "@/lib/expenses"

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; overview: CardAccountsOverview }

const overline = "text-xs font-medium uppercase tracking-wider text-muted-foreground"

/**
 * The Tarjetas screen: what's committed for the next Statements, each Card
 * Account, and the Household's Cardholders ("Titulares").
 */
export function CardsOverview() {
  const [state, setState] = useState<LoadState>({ status: "loading" })

  const load = useCallback(async () => {
    try {
      const response = await apiFetch("/api/card-accounts")
      if (!response.ok) {
        setState({ status: "error", message: "No pudimos cargar tus tarjetas. Probá otra vez." })
        return
      }
      setState({ status: "ready", overview: (await response.json()) as CardAccountsOverview })
    } catch {
      setState({ status: "error", message: "Sin conexión con el servidor. Revisá tu internet y probá otra vez." })
    }
  }, [])

  useEffect(() => {
    // Fetching on mount is the point of this effect: the state is set once the response arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  function update(change: (overview: CardAccountsOverview) => CardAccountsOverview) {
    setState((current) => (current.status === "ready" ? { status: "ready", overview: change(current.overview) } : current))
  }

  async function renameAccount(id: string, alias: string): Promise<boolean> {
    try {
      const response = await apiFetch(`/api/card-accounts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alias }),
      })
      if (!response.ok) return false
      // The display name falls back to issuer and network, which only the server knows: reload quietly.
      const saved = (await response.json()) as { id: string; alias: string | null }
      update((overview) => ({
        ...overview,
        cardAccounts: overview.cardAccounts.map((account) =>
          account.id === id ? { ...account, alias: saved.alias, displayName: saved.alias ?? account.displayName } : account
        ),
      }))
      if (!saved.alias) void load()
      return true
    } catch {
      return false
    }
  }

  async function dismissUpcoming(upcomingId: string): Promise<boolean> {
    try {
      const response = await apiFetch(`/api/upcoming-installments/${upcomingId}/dismiss`, { method: "POST" })
      if (!response.ok) return false
      update((overview) => ({
        ...overview,
        cardAccounts: overview.cardAccounts.map((account) => ({
          ...account,
          upcomingInstallments: account.upcomingInstallments.filter((upcoming) => upcoming.id !== upcomingId),
        })),
      }))
      return true
    } catch {
      return false
    }
  }

  async function updateCardholder(id: string, change: { name?: string; userId?: string | null }): Promise<boolean> {
    try {
      const response = await apiFetch(`/api/cardholders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      })
      if (!response.ok) return false
      const saved = (await response.json()) as Cardholder
      update((overview) => ({
        ...overview,
        cardholders: overview.cardholders.map((cardholder) => (cardholder.id === id ? saved : cardholder)),
        cardAccounts: overview.cardAccounts.map((account) => ({
          ...account,
          cards: account.cards.map((card) =>
            card.cardholder.id === id ? { ...card, cardholder: { id, name: saved.name } } : card
          ),
        })),
      }))
      return true
    } catch {
      return false
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">Tarjetas</h1>

      {state.status === "loading" && <LoadingState />}

      {state.status === "error" && (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-2">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{state.message}</span>
          </span>
          <Button
            variant="outline"
            onClick={() => {
              setState({ status: "loading" })
              void load()
            }}
          >
            Reintentar
          </Button>
        </div>
      )}

      {state.status === "ready" && state.overview.cardAccounts.length === 0 && <EmptyState />}

      {state.status === "ready" && state.overview.cardAccounts.length > 0 && (
        <>
          <CommitmentTiles commitment={state.overview.commitment} />

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {state.overview.cardAccounts.map((account) => (
              <CardAccountCard
                key={account.id}
                account={account}
                onRename={(alias) => renameAccount(account.id, alias)}
                onDismiss={dismissUpcoming}
              />
            ))}
          </div>

          {state.overview.cardholders.length > 0 && (
            <CardholdersSection
              cardholders={state.overview.cardholders}
              members={state.overview.members}
              onUpdate={updateCardholder}
            />
          )}
        </>
      )}
    </main>
  )
}

/** "Comprometido para los próximos resúmenes": ARS and USD side by side, never added up. */
function CommitmentTiles({ commitment }: { commitment: CardAccountsOverview["commitment"] }) {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className={overline}>
        Comprometido para los próximos resúmenes
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:max-w-xl">
        {CURRENCIES.map((currency) => (
          <div
            key={currency}
            className={cn(cardSurface, "flex min-w-0 flex-col gap-1 px-4 py-3")}
          >
            <span className="text-xs text-muted-foreground">{currency === "ARS" ? "Pesos" : "Dólares"}</span>
            <span className="truncate text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
              {formatAmount(commitment[currency] ?? 0, currency)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
      <CreditCard aria-hidden className="size-6 text-muted-foreground" />
      <div className="flex flex-col gap-1">
        <p className="text-base font-semibold">Todavía no importaste resúmenes</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Cuando importes el resumen de una tarjeta en Gastos, acá vas a ver sus cuotas y lo que ya tenés comprometido.
        </p>
      </div>
      <Link href="/gastos" className={buttonVariants({ size: "lg", className: "mt-2" })}>
        Importar un resumen
      </Link>
    </div>
  )
}

function LoadingState() {
  return (
    <div aria-busy="true" aria-label="Cargando tarjetas" className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-64" />
        <div className="grid grid-cols-2 gap-3 sm:max-w-xl">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  )
}
