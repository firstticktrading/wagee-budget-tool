import { ApplyForm } from "./form";

export default function ApplyPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-12">
      <h1 className="page-title">Open a business Account</h1>
      <p className="mt-2 text-sm text-neutral-600">
        An Account lets your team order catering ahead and, once we&rsquo;ve set it up,
        put it and their counter lunches on one monthly invoice. You choose which of
        your staff can order, and how much each can spend.
      </p>
      <div className="card mt-6 p-4 sm:p-6">
        <ApplyForm />
      </div>
    </main>
  );
}
