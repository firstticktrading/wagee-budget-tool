import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { testSiteCodeEnabled } from "@/lib/email";
import { SignInForm } from "./form";

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-5 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-sm text-neutral-600">
        No password. We email you a link that works once.
      </p>
      <Suspense>
        <LinkProblem searchParams={searchParams} />
      </Suspense>
      <div className="mt-6">
        <Suspense fallback={<SignInForm />}>
          <SignInFormForThisDeploy />
        </Suspense>
      </div>
      <p className="mt-6 text-sm text-neutral-600">
        Ordering for a business?{" "}
        <Link href="/account/apply" className="font-medium text-neutral-900 underline">
          Apply for an Account
        </Link>
      </p>
    </main>
  );
}

async function LinkProblem({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  if (error !== "link") return null;
  return (
    <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      That link has expired or was already used. Ask for a new one below.
    </p>
  );
}

/**
 * Read at request time, not at build: the prerendered page must not bake in
 * whether this deploy is a test site.
 */
async function SignInFormForThisDeploy() {
  await connection();
  return <SignInForm askTestSiteCode={testSiteCodeEnabled()} />;
}
