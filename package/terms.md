# Cloud Files usage terms

These terms apply to the usage plan for this package version. The scope owner accepts the plan for the whole scope.

## Storage

- **Included storage.** The scope shares 1 GB across users, virtual machines and shared files. One decimal GB is 1,000,000,000 bytes.
- **Additional storage.** Storage above 1 GB costs **USD $0.10 per decimal GB-month**, prorated for the time the extra bytes are stored.
- **File changes.** Overwriting a file changes usage by the difference in size. Deleting a file stops future storage charges for those bytes.
- **One scope charge.** The invoice rounds the scope’s storage charge once per billing period. The usage view shows current bytes by user and workload so the owner can investigate the total.

## Downloads

The scope shares **1 GB of included downloads per UTC calendar month** across its users and apps. The allowance resets at **00:00 UTC on the first day of the next month**.

- **What counts.** Files counts content bytes released for delivery, including channel attachments and previews.
- **Interrupted downloads.** If the connection breaks, bytes already released in the last response still count. Retrying those bytes uses the allowance again.
- **At the limit.** If the remaining allowance cannot cover a request, Files stops the download. A refused request uses zero bytes. Downloads can resume after the reset. There is no overage charge. Stored files and the storage rate are unaffected.

## When billing starts

The scope owner can review the package version, price, allowances and terms before accepting. Billing starts at the effective time shown to the owner, after all three steps are complete:

1. The scope owner accepts the plan.
2. The scope’s opening storage balance is verified.
3. The switch to metered writes succeeds.

Files already in storage count from that effective time. Earlier storage time is excluded.

## Changes to the plan

A change to the price or these terms requires the scope owner’s new acceptance before it applies to the scope.
