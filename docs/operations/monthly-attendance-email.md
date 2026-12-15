# Monthly attendance email: finding a lost one and sending the month again

On day 6 of each month at 07:00 (Rio Verde) the API queues one email with the attendance report of
the month before. It goes to the notice email set in the panel under **Frequência e avisos**. The
API sends it from the outbox like every other email.

The email can be lost in two ways. Neither is retried:

- **It failed for good.** The provider refused it 5 times (about 7.5 minutes). The row in
  `email_outbox` becomes `failed`.
- **It was suppressed.** Outside production, the address is not in `EMAIL_ALLOWLIST`. The row
  becomes `suppressed`.

Either way the report is cut to the month in the row, so the row cannot be sent again. The month
is sent again by running the job again (step 3).

## 1. Notice that it was lost

The API writes one log line when this happens. It carries the template and the month, never an
address or a name. Run this on the **VPS**, over `ssh` as your sudo-capable admin user:

```bash
sudo docker compose -f /opt/escolinha/staging/compose.yml logs --since 48h api | grep 'monthly attendance email'
```

**Success:** nothing is printed when the email was sent. A lost one prints one line:

- `monthly attendance email failed for good` with `"template":"attendance_monthly","month":"2026-11"`
- `monthly attendance email suppressed` with the same fields

**Why:** the line is the only sign. The panel shows nothing, and the email never arrives.

## 2. Look at the outbox row

On the **VPS**, to see why (the row has no names, only the month):

```bash
sudo docker compose -f /opt/escolinha/staging/compose.yml exec postgres \
  psql -U escolinha -d escolinha -c \
  "select status, attempts, error, created_at from email_outbox where template = 'attendance_monthly' order by created_at desc limit 3;"
```

**Success:** the newest row shows `failed` (see `error`, often an unverified `EMAIL_FROM` domain or
a revoked Resend key) or `suppressed` (the address is not in `EMAIL_ALLOWLIST`).

Fix the cause first (the `.env`, or the Resend settings). Otherwise the new email is lost again.
After a change to the `.env`, redeploy as in `docs/operations/staging-site.md` so the API reads it.

## 3. Send the month again

The scheduler records each month it has handled in `scheduled_runs` (`job = 'attendance_monthly'`,
`period` = the month). Every hour it looks for the month before the current one and runs it when
it has no row. Deleting the row makes the next hourly run send the month again.

Do this on the **VPS**. Replace `2026-11` with the month in the log line:

```bash
sudo docker compose -f /opt/escolinha/staging/compose.yml exec postgres \
  psql -U escolinha -d escolinha -c \
  "delete from scheduled_runs where job = 'attendance_monthly' and period = '2026-11';"
```

**Success:** `DELETE 1`. Within the hour a new `queued` row appears in `email_outbox` (step 2), then
`sent`, and the email arrives. To skip the wait, restart the API (the scheduler also runs at
start-up): `sudo docker compose -f /opt/escolinha/staging/compose.yml restart api`.

**Why:** the run and the email are written in one transaction, so a month is never sent twice by
accident. Deleting the row on purpose is the only way to repeat it.

### The time limit

This works only **while the following month lasts**. The scheduler looks at the month before the
current one and nothing else. The email of November can be sent again from December 6 at 07:00
until December 31. From January 1 on, the month it looks for is December, and the row of November
is ignored. After that, read the report in the panel (**Frequência**) or export its CSV.

`DELETE 0` means the month has no row: it was never run, or it was already deleted. Check the
`period` you typed. If the panel's notice email is empty, the run records the month without an email
and logs `monthly attendance email not sent: the notice email is empty`. Set the address, then
delete the row as above.
