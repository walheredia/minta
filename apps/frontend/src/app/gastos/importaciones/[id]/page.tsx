import { StatementImportReview } from "@/components/statement-import-review"

// The import id comes from the URL on every request, and the review is
// loaded client-side; the page may block on its params when navigating.
export const instant = false

/** "Revisión de importación": review one Statement Import's pending Expenses. */
export default async function StatementImportReviewPage({ params }: PageProps<"/gastos/importaciones/[id]">) {
  const { id } = await params
  return <StatementImportReview statementImportId={id} />
}
