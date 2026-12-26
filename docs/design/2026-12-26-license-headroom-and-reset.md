# One license page ordered by headroom, and a reset for each field

2026-12-26. Agreed with Alexis from four clickable prototypes; this is the one called Headroom.

```mermaid
flowchart LR
  T["Tier<br/>max_flows 2,000"] -->|template sync| L["Organization license<br/>max_flows 5,000<br/>adjusted_fields: max_flows"]
  A["PATCH values: max_flows 5,000"] -->|sets, stops following| L
  R["PATCH reset_fields: max_flows"] -->|back to 2,000, follows again| L
  L --> P["One page<br/>fullest limit first, one save"]
```

## Problem

One organization's license was split over three tabs. Usage showed what was about to run out but could not change it, Values changed it but showed no usage, and Changes stood apart from both.

An adjusted field stayed adjusted for good. Typing the tier's value back kept the field in `adjusted_fields`, so later changes to the tier skipped it. The only way back was a `DISCARD` migration, which released every field at once.

## Decision

**One page.** Each limit is a row with its usage, its limit and the tier's own limit on one line. Rows are ordered by how full they are. Fields without usage follow, then the past changes. Edits from anywhere on the page go in one save bar that lists old and new values.

**Reset is part of the adjustment.** `PATCH .../license` accepts `reset_fields` beside `values`:

- a reset field takes the template's value and leaves `adjusted_fields`;
- sets and resets commit in one transaction, with one `organization.license.updated` event;
- history records each reset as `RESET`, with the same `changed_at` as the other fields of that save;
- a field in both lists is refused with `LICENSE_FIELD_SET_AND_RESET`, and one the template has no value for with `LICENSE_FIELD_NOT_IN_TEMPLATE`. Nothing is written in either case.

`values` stays required, and `{}` is valid, so existing callers are unaffected.

## Alternatives

- **A separate `POST .../license/reset`.** One save that sets a field and resets another would become two writes that can half fail.
- **Release a field when it is set to the tier's value.** An operator who pins 2,000 on purpose would lose the pin silently at the next change to the tier.
- **`null` in `values` means reset.** Every field is mandatory, so `null` is refused today; the new meaning would hide a caller's mistake.

## Links that already exist

`/usage`, `/values` and `/changes` redirect to the page. `?field=` still opens that limit's usage history.

## Known limit

A field set here at the tier's own value, then reset, cannot be undone from the page: an adjustment records a field only when its value moves. The page offers no Undo in that case.
