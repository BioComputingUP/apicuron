# Report identifiers

Every contribution recorded in APICURON is a **report**: who did what, on which entity, for which resource, and when. Each report has a permanent identifier and a public page.

## The report ID

- APICURON assigns each report a **report ID**, a random identifier (a UUID) such as `3f2b8c1e-9a4d-4e7b-b6a2-5c0d1e8f7a93`. It carries no information about the report or the contributor.
- The report ID never changes and is never reused.
- Report lists show the first 8 characters of the ID; hover to see it in full. Click a report to open its page.

## Addresses

- **Report page** (the address to cite): `https://apicuron.org/reports/{report_id}`
- **Machine-readable form** (JSON): `https://apicuron.org/api/reports/{report_id}`

Both work without signing in and without any special request headers. The report page links to its JSON form.

## What makes a report the same report

A report is identified by its resource, its group (league), the entity address, the activity, the contributor and the activity time.

- When a resource sends the same report again, it keeps its report ID. This also applies when a resource replaces its full set of reports: reports sent again unchanged keep their ID and their dates.
- When any of these six elements changes (for example a corrected entity address or a different activity time), APICURON treats it as a new report with a new ID. The previous report is removed when the resource replaces its full set of reports, and otherwise stays until the resource removes it.

## Dates and change history

- **Created**: when APICURON first recorded the report.
- **Last modified**: the date of the most recent entry in the report's history.
- **History**: a list of dated entries: created, removed, restored.

The content of a report never changes after it is recorded; a change is a new report. Who made a change is never recorded or shown.

## Removed reports

If a resource stops sending a report, or a report is removed for another reason, its address keeps working and shows a removal notice with the report ID, the resource, and the created and removed dates. The notice does not show the contributor, the activity or the entity.

If the same report is sent again later, it is restored with its original ID and created date, and its history shows when it was removed and restored.

## Versions

Reports have no versions. Changes are tracked as history entries, and a changed contribution becomes a new report.

## Responses of the JSON address

| Status | When | Content |
|---|---|---|
| `200` | The report exists and is public | The report (see below) |
| `410 Gone` | The report was removed | `report_id`, `state` `"removed"`, `created`, `removed_at`, `resource`, `request_id` |
| `404 Not Found` | No report has this ID, or the report is private | `report_id`, `state` `"not_found"`, `request_id` |

A private report and a non-existent one give the same answer, so the response never reveals that a private report exists. A report is private when its contributor has not joined APICURON or has set their profile to private.

## Fields of a public report (JSON)

- `report_id`, `url`: the report ID and the report page address.
- `state`: `"active"`.
- `contributor`: name and ORCID iD.
- `activity`: name and term.
- `entity`: the entity address, exactly as sent by the resource.
- `resource`: ID and name.
- `origin`: `"submission"` (reported by the resource) or `"interpretation"` (derived from a GitHub contribution).
- `activity_time`: when the contribution happened, as sent by the resource.
- `created`, `last_modified`, `history`: see [Dates and change history](/docs/report-identifiers#dates-and-change-history).
- `entity_access`: `"open"` or `"restricted"` (COAR Access Rights terms: [open access](http://purl.org/coar/access_right/c_abf2), [restricted access](http://purl.org/coar/access_right/c_16ec)), and `entity_access_justification` when the resource has given one.
- `license`: a link to the licence of the data.

## Entity addresses

The entity address is provided by the resource. APICURON keeps it permanently as part of the report, but cannot guarantee that the address can still be reached. When a resource declares that some of its addresses are not publicly accessible (for example a private repository), the address is shown as text with the label "Restricted access", together with the resource's explanation if it gave one. If an address does not work, use the "Problem with this link?" link on the report page.

## Known limitations

- For resources that replaced their full set of reports before report IDs existed, the created date is the date of the last full replacement, not of the first submission.
- The report page address always answers with HTTP `200` and shows the removal notice or "not found" on the page itself. Use the JSON address to get the HTTP status.
- The activity time is as sent by the resource; some resources send a fixed date (for example a release date).

## Licence

The licence of report data is given in the [License](/about#license) section of the About page.
