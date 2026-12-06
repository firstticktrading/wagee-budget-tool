const built = [
  "Domain language, agreed and written down",
  "Database schema covering accounts, orders, quotes, charges and invoices",
  "Four decision records, including the deliberate omissions",
];

const next = [
  "Catering menu and checkout",
  "Enquiry, quote and one-click acceptance",
  "Corporate accounts, authorised staff and spend limits",
  "Run sheet, dockets and name labels, printable",
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-10 px-6 py-20">
      <header className="space-y-3">
        <p className="text-xs font-medium uppercase tracking-widest text-neutral-500">
          Scaffold
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Mad Shak&rsquo;s Catering
        </h1>
        <p className="text-base leading-relaxed text-neutral-600">
          Corporate accounts and catering ordering for Mad Shak&rsquo;s at 56 Letcon
          Drive, Bangholme. Businesses hold an account, order catering ahead of time,
          and have their approved staff charge counter purchases to the same
          monthly invoice.
        </p>
      </header>

      <div className="grid gap-8 sm:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">In place</h2>
          <ul className="space-y-2 text-sm text-neutral-600">
            {built.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="text-neutral-400">
                  &mdash;
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Next</h2>
          <ul className="space-y-2 text-sm text-neutral-600">
            {next.map((item) => (
              <li key={item} className="flex gap-2">
                <span aria-hidden className="text-neutral-400">
                  &mdash;
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <footer className="border-t border-neutral-200 pt-6 text-sm text-neutral-500">
        Read <code className="font-mono text-neutral-700">GLOSSARY.md</code> for
        the language and{" "}
        <code className="font-mono text-neutral-700">docs/adr/</code> for the
        decisions.
      </footer>
    </main>
  );
}
