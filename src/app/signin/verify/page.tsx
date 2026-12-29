import Link from "next/link";
import { Suspense } from "react";
import { verifySignIn } from "../actions";
import { SignInButton } from "./button";

/**
 * The emailed link lands here and shows a button. Signing in happens on the
 * button press, not on load, because mail scanners open links to check them and
 * would otherwise spend the single use before the person ever saw it.
 */
export default function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-5 py-16">
      <Suspense>
        <Confirm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Confirm({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;

  if (!token) {
    return (
      <p className="text-sm">
        This link is incomplete.{" "}
        <Link href="/signin" className="underline">
          Ask for a new one
        </Link>
        .
      </p>
    );
  }

  return (
    <form action={verifySignIn} className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Finish signing in</h1>
      <input type="hidden" name="token" value={token} />
      <SignInButton />
    </form>
  );
}
