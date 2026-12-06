# Putting the site online

This is the runbook for issue 37. It has two parts:

1. **A private test site**, so you can click around the real app. Test data,
   Stripe test mode, no email. That part is below and is complete.
2. **The real launch**: the cafe's own domain, email through Resend, live
   Stripe keys and backups. Still to be written (issue 37).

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
2. Type `madshakscafe@gmail.com`, the one staff login the menu comes with,
   and your `TEST_SITE_CODE` in the **Test site code** box.
3. Because email is not set up, the link appears on the screen. Click
   **Open sign-in link**, then the button on the next page.

You are now in `/admin`.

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
