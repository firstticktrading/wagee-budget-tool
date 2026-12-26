import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">We can&rsquo;t find that page</h1>
      <p className="mt-2 text-sm text-neutral-600">The link may be old, or it may have been typed wrong.</p>
      <Link href="/" className="mt-6 inline-block text-sm font-medium underline">
        Back to the menu
      </Link>
    </main>
  );
}
