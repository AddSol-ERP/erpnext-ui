# BOM and Work Order notifications: implementation plan

Status: discussion plan. The choice between manual notifications alone and
additional automatic notifications is still open; no delivery channel beyond
the existing in-app inbox has been agreed.

## Existing functionality

- ERP UI's notification bell reads the current user's Frappe Notification Log
  and supports unread counts, read state and realtime updates.
- Frappe Notification rules already support configurable events, conditions,
  recipients and channels. The app can optionally create ToDos from matching
  rules, subject to the recipient's access to the source document.
- The inbox currently opens most linked documents in ERPNext Desk; ToDos have a
  dedicated ERP UI route.

## Proposed manual action

1. Add a **Notify** action to saved BOM and Work Order forms and relevant review
   pages. Require the document to be saved before sending, so the notification
   links to a real record. Keep existing save, submission and approval behavior.
2. Open a responsive dialog for selecting one or more enabled users and adding
   an optional short message. Include the document type and number and a link
   automatically. Clearly identify which document will be shared.
3. Check the sender's permission on the source document and each recipient's
   read permission on that specific document on the server. Do not expose
   document details to unauthorized recipients. Define the outcome for mixed
   valid and invalid recipients explicitly and report delivery failures.
4. Deliver through the existing in-app notification mechanism and retain an
   auditable notification record. Avoid duplicate deliveries on retries and
   report the result to the sender.
5. Route notification clicks to the corresponding ERP UI BOM or Work Order
   screen where available. Recheck access when the recipient opens it; retain a
   safe fallback when the document is unavailable or no appropriate route exists.

## Optional automatic notifications

If requested, configure Frappe Notification rules for agreed events, such as
BOM submission or Work Order release. Confirm event timing, recipients and
conditions before enabling rules; avoid notifying on every save by default.
Consider ToDo creation only when a notification requires an actionable task.

## Verification

- Test saved and unsaved documents, both document types, multiple recipients,
  disabled users, missing permissions, delivery failures and retries.
- Verify that links and content remain protected if recipient permissions change,
  and that notifications open the intended ERP UI document.
- Test configured automatic rules separately if they are approved.
- Check dialog, recipient selection and inbox navigation on mobile, tablet and
  desktop; verify keyboard access and avoid unnecessary nested scrolling.

## Open decision

Should Notify be a manual action only, or should specific events also send
notifications automatically? If automatic notifications are wanted, agree on
the events, recipients and any additional delivery channels before implementing.
