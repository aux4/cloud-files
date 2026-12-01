# Cloud Files usage terms

These terms apply to the usage plan shown for this package version.

## Billing and storage

The scope owner accepts the plan for the scope. The scope shares one storage allowance across users, virtual machines and shared files. The usage view attributes stored bytes to each owner so the scope can investigate its total.

The scope shares 1 GB of included storage across its users, virtual machines and shared files. Storage above this allowance costs USD $0.10 per decimal GB-month, prorated by time. One decimal GB is 1,000,000,000 bytes. The scope receives one storage charge. The usage view attributes current bytes to each user and workload for investigation, but those rows do not create separate user charges. An overwrite changes usage by the size difference. A deletion stops future storage accrual for the deleted bytes. The invoice rounds the scope's storage charge once per billing period.

Usage billing starts at the effective time shown to the scope owner, after acceptance and verification of the scope's opening storage balance. Existing files count toward usage from that time. Earlier storage time is excluded.

## Downloads

The scope shares 1 GB (1,000,000,000 bytes) of included downloads across its users and apps each UTC calendar month. The allowance resets at 00:00 UTC on the first day of the next month. Files counts the content bytes it releases for delivery, including channel attachments and previews. If a connection breaks, the last response released for delivery still counts. Retrying those bytes uses allowance again. A request refused because the allowance is exhausted consumes no download bytes.

When the remaining allowance cannot cover the requested bytes, Files stops the download. Downloads can resume after the allowance resets. Reaching the limit incurs no overage charge and does not change the storage rate or delete stored files.

## Changes to the plan

The scope owner can review the package version, price, allowance and applicable terms before accepting. Changes to the price or these terms require new acceptance before they apply to the scope. Billing begins at the effective time recorded for the scope after acceptance, opening-balance verification and successful writer cutover.
