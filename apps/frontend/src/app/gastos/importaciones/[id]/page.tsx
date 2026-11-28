import { redirect } from "next/navigation"
import { StatementImportReview } from "@/components/statement-import-review"
import { getCurrentUser } from "@/lib/current-user"

// The import id comes from the URL on every request, the viewer from the
// session cookie, and the review is loaded client-side; the page may block
// on its params when navigating.
export const instant = false

/** "Revisión de importación": review one Statement Import's pending Expenses. */
export default async function StatementImportReviewPage({ params }: PageProps<"/gastos/importaciones/[id]">) {
  const [{ id }, user] = await Promise.all([params, getCurrentUser()])
  if (!user) redirect("/ingresar")
  return <StatementImportReview statementImportId={id} viewerId={user.id} />
}
