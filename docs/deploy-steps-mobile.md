# Deploying Maharani Mart — phone-friendly checklist

One step at a time. ✅ Do a step only after the previous one is green.
You can do most of this from the Cloudflare dashboard in a mobile browser.

---

## Step 1 — Create the D1 backup
1. Open **dash.cloudflare.com** → **Workers & Pages** → **D1** → **maharani**.
2. Tap **Console** and confirm it says your real data (for example the number of
   products you have added).
3. Do **not** tap anything that says *Delete*, *Reset*, *Drop* or *Migrate*.

🟢 Green when: you can see your existing tables and rows.

---

## Step 2 — Check migration history
1. Still in the Console, run:
   `SELECT name FROM d1_migrations ORDER BY id;`
2. Write down what it shows.
   * Lists `0001`, `0002`, `0003` → history is complete, nothing to do.
   * Empty or partial → **stop** and share the output; the fix is a history-only
     insert (no data touched), prepared in `scripts/baseline-migrations.mjs`.

🟢 Green when: the list matches the three migration files in the repo.

---

## Step 3 — Create the image bucket (optional, only if you want photos)
1. **R2 Object Storage** → **Create bucket** → name it `maharani-media`.
2. Leave it **private** (no public URL, no custom domain).

🟢 Green when: the bucket exists and is private.
Costs: free tier, no card needed for 10 GB.

---

## Step 4 — Create your real admin account
On a computer terminal (or ask me to give you the exact command):

`node scripts/create-admin.mjs you@yourdomain.com --remote --confirm-production`

It will ask you to type the database id and then type a password twice (nothing is shown
while typing — that is normal). Nothing is written to any file.

🟢 Green when: it prints "Administrator created".

---

## Step 5 — Publish the storefront
`npm run cf:deploy:web`

🟢 Green when: it prints a URL ending in `.workers.dev`.

---

## Step 6 — Test on your phone
Open the URL and check, in this order:
1. Home page shows your categories/products.
2. Tap a product → add to cart → open cart.
3. Login with the admin account → open `/admin`.
4. Add one product → it appears on the storefront.
5. Add a delivery pincode **starting with 823** (Gaya). A pincode like 800001
   (Patna) is rejected — that is correct, delivery is Gaya only.

🟢 Green when: all five work.

---

## Step 7 — Watch for the CPU limit
If pages show **"Error 1102"** or "Worker exceeded resource limits":
1. Dashboard → **Workers & Pages** → **maharani-web** → **Metrics**.
2. Look at *CPU time* per request. Above ~10 ms on the free plan is the cause.
3. Tell me — the fix is Workers Paid ($5/month, ≈₹430) and it needs **your**
   approval in the dashboard. I will not activate it.

---

## Things to never tap
- ❌ Delete / Drop database
- ❌ Reset migrations / Delete table
- ❌ Any "Upgrade plan" button (unless you decide to)
- ❌ Make the R2 bucket public
