"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { CreditCard } from "lucide-react"
import { CardAccountCard } from "@/components/card-account-card"
import { CommitmentSection } from "@/components/commitment-section"
import { CardholdersSection } from "@/components/cardholders-section"
import { LoadError, loadJson, type LoadFailure } from "@/components/load-error"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { apiFetch } from "@/lib/api-client"
import type { CardAccountsOverview, Cardholder, StatementPayment } from "@/lib/card-accounts"

type LoadState =
  | { status: "loading" }
  | { status: "error"; failure: LoadFailure }
  | { status: "ready"; overview: CardAccountsOverview }

/**
 * The Tarjetas screen: the Commitment month by month, each Card
 * Account, and the Household's Cardholders ("Titulares").
 */
export function CardsOverview() {
  const [state, setState] = useState<LoadState>({ status: "loading" })

  const load = useCallback(async () => {
    const loaded = await loadJson<CardAccountsOverview>(() => apiFetch("/api/card-accounts"))
    setState("failure" in loaded ? { status: "error", failure: loaded.failure } : { status: "ready", overview: loaded.data })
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

  /** The server's validation messages, or `fallback`. */
  async function errorsOf(response: Response, fallback: string): Promise<string[]> {
    const body = (await response.json().catch(() => null)) as { message?: unknown } | null
    if (Array.isArray(body?.message)) return body.message.map(String)
    if (typeof body?.message === "string" && body.message) return [body.message]
    return [fallback]
  }

  /** Reloads in place; a failed reload keeps what's on screen rather than replacing it with an error. */
  async function reloadQuietly() {
    const loaded = await loadJson<CardAccountsOverview>(() => apiFetch("/api/card-accounts"))
    if (!("failure" in loaded)) setState({ status: "ready", overview: loaded.data })
  }

  /** Records or removes a Statement Payment, then reloads in place: the Commitment changes with it. */
  async function changePayment(statementId: string, payment: StatementPayment | null): Promise<string[] | null> {
    try {
      const response = await apiFetch(`/api/statement-imports/${statementId}/payment`, {
        method: payment ? "PUT" : "DELETE",
        ...(payment && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payment) }),
      })
      if (!response.ok) {
        return errorsOf(response, payment ? "No pudimos guardar el pago. Probá otra vez." : "No pudimos borrar el pago. Probá otra vez.")
      }
      await reloadQuietly()
      return null
    } catch {
      return ["Sin conexión con el servidor. Revisá tu internet y probá otra vez."]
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
        <LoadError
          title="No pudimos cargar tus tarjetas."
          failure={state.failure}
          onRetry={() => {
            setState({ status: "loading" })
            void load()
          }}
        />
      )}

      {state.status === "ready" && state.overview.cardAccounts.length === 0 && <EmptyState />}

      {state.status === "ready" && state.overview.cardAccounts.length > 0 && (
        <>
          <CommitmentSection commitment={state.overview.commitment} cardAccounts={state.overview.cardAccounts} />

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {state.overview.cardAccounts.map((account) => (
              <CardAccountCard
                key={account.id}
                account={account}
                onRename={(alias) => renameAccount(account.id, alias)}
                onDismiss={dismissUpcoming}
                onSavePayment={changePayment}
                onRemovePayment={(statementId) => changePayment(statementId, null)}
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <Skeleton className="h-52 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  )
}
