# Putting the site online

This is the runbook for issue 37. It has two parts:

1. **A private test site**, so you can click around the real app. Test data,
   Stripe test mode, no email. That part is below and is complete.
2. **The real launch**: the cafe's own domain, email through Resend, live
   Stripe keys and backups. See part 2.

## Part 1: a private test site

You need a GitHub login (you have one) and about 15 minutes. Nothing here
costs money: Vercel's Hobby plan and Neon's Free plan are both free.

### 1. Make a Vercel account

1. Go to <https://vercel.com/signup>.
2. Pick **Hobby**, type a name, and choose **Continue with GitHub**.
3. Approve Vercel on the GitHub screen that pops up.

### 2. Bring the app in from GitHub

1. On your Vercel dashboard, click **Add New…** then **Project**.
2. Find **wagee-budget-tool** in the list and click **Import**. If it is not
   listed, click **Adjust GitHub App Permissions**, give Vercel access to that
   repository, then come back.
3. Leave the settings as they are. Open **Environment Variables** and add:

   | Key | Value |
   | --- | --- |
   | `TEST_SITE_CODE` | a long code only you know, such as four random words: `marble-kettle-orbit-cushion` (make up your own) |

4. Click **Deploy**. **This first deploy fails, and that is expected**: the
   site has no database yet. The error says
   `DATABASE_URL is not set`. Carry on to step 3.

### 3. Add the database

1. Go to the project (click its name), then the **Storage** tab.
2. Click **Create Database**, pick **Neon** (Serverless Postgres), then
   **Continue**.
3. Region: **Sydney**. Plan: **Free**. Leave the other options as they are and
   click **Continue**, then **Create**.
4. When it asks which project to connect, pick this one, keep **Production**
   and **Preview** ticked, and click **Connect**.

### 4. Deploy again

1. Open the **Deployments** tab.
2. On the failed deploy, click the **⋯** menu, then **Redeploy**, then
   **Redeploy** again.
3. Wait two or three minutes. When it says **Ready**, click **Visit**.

That address (ending in `.vercel.app`) is your test site. Every deploy sets up
the database tables by itself, and the very first one fills in Mad Shak's menu
and 60 days of delivery slots. Later deploys never wipe anything.

### 5. Sign in as the cafe

1. On the test site, go to `/signin` (add it to the end of the address).
2. Type `madshakscafe@gmail.com`, the manager login the menu comes with,
   and your `TEST_SITE_CODE` in the **Test site code** box.
3. Because email is not set up, the link appears on the screen. Click
   **Open sign-in link**, then the button on the next page.

You are now in `/admin`. To give staff their own login, open **Team** and add
their email. They sign in the same way, with the same code while this is a test
site, and only see orders.

**How safe is this?** The menu and checkout are public, like the real site
will be. The admin is not: without the code, the sign-in page shows the
usual "a link is on its way" and nothing else. The one risk is someone
guessing the code, which is why it should be long. Guessing is slow anyway:
each email gets at most 5 sign-in tries every 15 minutes, right or wrong. If
you mistype it five times, wait 15 minutes and try again. Treat it like a password,
and remove `TEST_SITE_CODE` before the real launch.

### 6. Optional: let test card payments through

Checkout refuses to take an order until Stripe is connected. To try it:

1. In Stripe, turn on **Test mode** and copy the **Secret key** (it starts
   with `sk_test_`) from **Developers → API keys**.
2. In Vercel, open the project's **Settings → Environment Variables**, add
   `STRIPE_SECRET_KEY` with that value, and save.
3. Redeploy as in step 4.
4. Pay with the card number `4242 4242 4242 4242`, any future date and any
   three digits.

Orders confirm when the customer comes back from Stripe, so no webhook is
needed for a test.

### What the test site does not do yet

- **No emails.** Order confirmations and sign-in links are not sent.
- **No live payments.** Only Stripe test cards work.

## Part 2: the real launch

Do these in order. Each one can be left for another day without breaking the
test site. Steps 1 and 4 can take a day or more to be approved, so start
those first.

After you change anything under **Environment Variables** in Vercel, it only
takes effect once you redeploy: **Deployments** tab, **⋯** on the top one,
**Redeploy**.

### Starting without a web address

You can open on the free `.vercel.app` address and do step 1 later. Do steps
2, 4, 5 and 6 as written, using the `.vercel.app` address wherever they say
`YOUR-ADDRESS`. Replace step 3 with this:

1. Make the Resend account **with the cafe's own email**, the one used to sign
   in to the admin. Without a verified address, Resend
   [only sends to the account's own email](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain),
   which is enough for the manager login.
2. Create an API key. In Vercel, add `RESEND_API_KEY` with that key, and
   `EMAIL_FROM` with `Mad Shak's Catering <onboarding@resend.dev>`.
3. Delete `TEST_SITE_CODE`, redeploy, and check that a sign-in link arrives.
4. In **Admin → Settings**, check the cafe's email is that same address, so
   new order alerts arrive.

What is different until there is a web address:

- **Only the cafe's own email can sign in.** Sign-in links to anyone else added
  under **Team** do not arrive.
- **Customers do not get our confirmation email.** They see their order on
  screen after paying, and Stripe emails them a payment receipt. The receipt
  has the order number but not the pickup time or the items.
- **Business accounts cannot sign in**, because their sign-in links are not
  delivered. Do not approve any yet.

### 1. Get a web address

The cafe needs its own address (such as `madshaks.com.au`). Customers visit
it, and email cannot be sent without one. If the cafe already owns one, use a
part of it, such as `catering.madshaks.com.au`.

1. In Vercel, open the project, then **Settings → Domains**.
2. Add the address. Vercel shows one or two records to copy to wherever the
   address was bought. If you buy it through Vercel, there is nothing to copy.
3. Wait until Vercel shows the address as valid, then open it. You should see
   the menu.
4. Under **Environment Variables**, add `NEXT_PUBLIC_APP_URL` with the full
   address, such as `https://catering.madshaks.com.au`. Redeploy.

### 2. Move Vercel to the paid plan

Vercel's free plan is only for
[personal or non-commercial use](https://vercel.com/terms), so a cafe taking
orders needs **Pro**, US$20 a month for one person.

1. In the Vercel dashboard, open **Settings → Billing**.
2. Under **Plan**, click **Upgrade**, enter a card, and confirm.

### 3. Turn on email

Resend's free plan sends 100 emails a day, and each order uses two.

1. Make an account at <https://resend.com>.
2. Open **Domains**, add the address from step 1, and follow its instructions
   to add the records. If the address is managed by Vercel, **Auto Configure**
   does it for you. Wait until it says **Verified**.
3. Open **API Keys**, create one, and copy it.
4. In Vercel, add two Environment Variables:

   | Key | Value |
   | --- | --- |
   | `RESEND_API_KEY` | the key you copied |
   | `EMAIL_FROM` | `Mad Shak's Catering <orders@YOUR-ADDRESS>`, using the address Resend verified |

5. **Delete `TEST_SITE_CODE`**, then redeploy.
6. Go to `/signin` and enter the cafe's email. The link should now arrive in
   the inbox. Check spam the first time.

New orders are emailed to the cafe address set in **Admin → Settings**.

### 4. Turn on real card payments

1. In [Stripe](https://dashboard.stripe.com), finish **Activate payments**. It
   asks for the ABN, the owner's ID and the bank account to pay into.
2. **First, prove it with a test payment.** Set `STRIPE_SECRET_KEY` in Vercel to
   the test key (`sk_test_…`) if it is not there already, redeploy, and place an
   order with the card `4242 4242 4242 4242`. It should show as paid in
   **Admin → Orders**. Refund it there too. Then cancel the order so it does not
   take up a slot.
3. Switch Stripe out of test mode. Under **Developers → API keys**, copy the live
   secret key (`sk_live_…`). Never paste it into a chat or an email.
4. In Stripe's [Webhooks](https://dashboard.stripe.com/webhooks) page, still out
   of test mode, click **Create new destination**. Choose events on your account
   and tick these four:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`

   Pick **Webhook**, and for the endpoint URL enter
   `https://YOUR-ADDRESS/api/stripe/webhook`. Create it, then copy its signing
   secret (`whsec_…`).
5. In Vercel, set `STRIPE_SECRET_KEY` to the live key and
   `STRIPE_WEBHOOK_SECRET` to the signing secret. Redeploy.

From here on, real cards are charged.

### 5. Check the cafe's details

In the admin:

1. **Settings**: address, phone, order email, delivery suburbs and fees.
2. **Menu**: prices, and how many people each item serves. An item with no
   number counts as feeding nobody, so the kitchen can be overbooked.
3. **Slots → Close for a holiday**: close any days the cafe is shut.
4. **Slots → Generate slots**: customers can only order for days that have
   slots. The site starts with 60 days. Run this about once a month.

### 6. Place one real order

On your phone, order the cheapest thing on the menu with a real card. Check that:

- the order page says it is paid,
- both emails arrive, and their links open the right site,
- the order is in **Admin → Orders**,
- in Stripe, the webhook's **Event deliveries** tab says **Delivered**.

Then refund and cancel it from **Admin → Orders**. If all four worked, put the
address in the Instagram bio.

### Backups

Neon can rewind the database to an earlier moment: 6 hours back on the Free
plan, up to 7 days on the paid Launch plan (**Settings → Postgres → History
window** in Neon). Six hours is too short to notice a problem over a weekend, so
move to Launch once real orders are coming in. To rewind, follow Neon's
[instant restore guide](https://neon.com/docs/postgres/backup-restore/branch-restore).
Orders placed after the moment you rewind to are lost, so ask for help first.
