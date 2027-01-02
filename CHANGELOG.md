# ORL OT Management System changelog

This changelog records user-visible changes and major maintenance milestones in GitHub history. The dates refer to repository changes.

## 2027-01-02 — 113

- Paired each of the 14 sidebar gradients with a horizontal two-tone top bar. GTA VI fades from pink to peach and TRON from glacier blue to cyan. Workspace backgrounds, role access and selected account themes stay the same.
- Removed the two elliptical masks from the sign-in crest. The logo keeps its original aspect ratio in portrait and landscape, with a light form surface when the phone uses dark mode.

## 2027-01-02 — 112

- Restored the GTA VI pink header and original purple sidebar gradient. All 14 themes now pair a lighter top bar with a darker sidebar gradient, dark text and matching search, menu and sign-out controls.
- TRON pairs a glacier-blue header with a petrol-to-midnight sidebar, a cyan selected menu, the ice-blue workspace and white Pilihan B panels. The navigation stays free of artwork.
- Kept the existing account preferences, booking and clinical status colours, and Webmaster-only layout switch. The sidebar can scroll on shorter office displays.

## 2027-01-02 — 111

- Refreshed all 14 account themes. The active menu, main action and selected OT date now use separate colours. Capacity and clinical status indicators keep their existing meanings.
- Removed TRON city and motorcycle artwork from navigation and the dark overrides from the Webmaster Dashboard and Pilihan B schedule. TRON uses an ice-blue workspace, white date and case panels, and plain midnight-blue navigation for every role.
- Existing saved preferences, legacy names and the Webmaster layout switch continue to work without a database migration.

## 2027-01-02 — 110

- Refined empty-slot buttons in OT Schedule for Webmasters using Pilihan B. Request and Assign use the selected theme. Close and Reopen have outlined buttons with clearer focus and contrast. Narrow screens use equal widths and stack actions when needed.

## 2027-01-01 — 109

- Added a Webmaster-only switch under Account Settings for Pilihan B. It starts off, saves only this account's layout choice in the current browser and restores the classic layout when switched off. Staff and Admin keep the existing interface.
- Added a date shortcut alongside dashboard search, a date register with separate Main and Special availability, and a selected-day list with masked case details. On phones, open a day, tap a case and close the sheet to resume at the same position.
- Kept the existing OT controls, access checks, clinical actions and OT List. This release needs no database migration.

## 2026-12-31 — 108

- Aligned the Webmaster TRON mobile menu rider with the illuminated road. Request counters no longer shift the motorcycle above the skyline.

## 2026-12-31 — 107

- The Webmaster TRON theme now pairs a sharper city skyline with a small neon motorcycle in the top bar and the mobile menu. The illustration blends behind the navigation without adding a footer below the last link.

## 2026-12-31 — 106

- Simplified the Webmaster TRON sidebar by removing the rider illustration below the menu. The subtle city background and illustrated top bar remain.

## 2026-12-31 — 105

- The Webmaster TRON sidebar now shows the full rider and both wheels across the menu width. Soft lighting fades into the background, and short screens can scroll to the whole illustration below Database Management.

## 2026-12-31 — 104

- Webmaster accounts using TRON now see the illustrated sidebar and header after sign-in, with a dark dashboard and cyan controls. The artwork stays within the navigation on desktop and mobile.

## 2026-12-31 — 103

- Change OT Date now shows the original date and slot above two full-size buttons for Fast Track and Postpone. Each option shows its date boundary and the buttons stack on phones.

## 2026-12-31 — 102

- Dashboard now aligns the patient search field, Find Patient and the OT shortcuts in one row on wide screens. On smaller screens the shortcuts sit below the search hint. The existing theme colours and role-specific actions are preserved.

## 2026-12-31 — 101

- Request Management and My Requests count bookings and move requests separately. Each move shows its original requested dates and the latest accessible OT slot and booking status. An approved move is labelled when the booking subsequently changed slots. A missing or inaccessible current booking cannot be inferred from the old destination.

## 2026-12-31 — 100

- OT List reads back the draft after an interrupted save and can confirm a matching newer version without resending. Conflicting edits stay in the editor alongside a review of the saved version.
- Phone and tablet OT List previews show a masked card for each patient. View A4 layout switches back to the full sheet. A4 landscape printing keeps the sign-off with the last case where space permits.
- The mobile navigation drawer keeps keyboard focus in the menu. Escape closes the drawer and returns focus to the menu button.
- My Requests and Request Management render up to 50 records at a time, with controls above and below the list. Search and sorting cover the full result set. Editing restores the position of the matching request. ORL Assistant sits above the records to leave the action buttons accessible.

## 2026-12-31 — 099

- OT List checks both medical team sections before saving. If a custom name is still waiting, Save returns to that field. Add or Enter adds the name. Duplicate names and the six-name limit keep the text visible for correction.
- Submit Request now asks before clearing an edited form during in-app navigation, including Quick Search and ORL Assistant shortcuts. Stay on Form, Escape and the close button keep the current entries. Leave and Discard continues to the selected destination. The draft stays in the open form only.

## 2026-12-30 — 098

- Admin and Webmaster can close a saved browser OT List directly. Closing during Save waits for confirmation. Later edits and unsuccessful saves stay in the editor for review, with a retry option for the paramedic selection. A second tap during Save sends no extra draft.
- Navigation and common actions use local line icons. The sign-in, sidebar and maintenance screens load a smaller logo. OT print images and the A4 layout are preserved.
- Slot, account and block edits keep the list position and briefly highlight the updated record when visible. Common save forms indicate progress and prevent repeat submissions. Loading placeholders, touch feedback and short transitions respect reduced motion.

## 2026-12-30 — 097

- Submit Request keeps patient information, clinical information and the medical team together on one page. Diagnosis and Surgery / Procedure expand as you type. Field messages guide you to the first invalid entry. Failed saves keep the current form available for review, including the existing protected save recovery checks.
- Management search now shows a persistent label, supported fields, a clear control and result counts. Enter applies the search. Account and holiday lists can be filtered in place. Patient lookup and audit results ignore stale replies.
- Request edits refresh the filtered list in place, preserving ordering, expanded details and scroll position. A notice explains when a changed record leaves the results. The same position recovery applies to account and holiday edits.

## 2026-12-30 — 096

- Dashboard prioritises search, OT Schedule and Submit Request for Staff, and Pending Actions for Admin and Webmaster. Phone statistics use two columns. Open a count for role-scoped details, or expand secondary sections as needed. Upcoming OT days are grouped by month. Reserved request details use pending requests with assigned slots and show any count discrepancy.
- OT Schedule keeps the list in view with previous/next month arrows, a year and month picker with availability, and daily View OT and Open OT List controls. Manage OT groups the permitted day actions. Eligible Staff retain Request Slot In. Schedule refresh restores expanded days, management controls and scroll position.
- The ORL Assistant launcher fades during scrolling and returns 220 ms after scrolling stops. The open panel and keyboard focus stay visible.

## 2026-12-30 — 095

- OT Schedule now shows available and total Main and Special slots per date. Webmaster Delete has a red outline and identifies the slot and date before removal. The confirmation explains that the patient record is kept and the request stays approved.
- Management cards and the collapsible menu now cover tablet widths up to 1100 px. Wider search fields and clearer navigation and action colours improve readability across all 14 themes.
- Dialogs keep keyboard focus inside, return it to the opener on close and route Escape through the existing unsaved-change and busy-state checks.

## 2026-12-29 — 094

- Adjusted OT List print widths and padding to keep No and Sleep Surgery legible on narrower AirPrint pages. The print size stays at 10 pt. Added desktop and mobile print checks for reduced printable widths.

## 2026-12-29 — 093

- OT List now uses the latest patient remark in preview, Edit and print when it changes in OT Schedule. Review the previous print remark under Edit. Saved teams, ward, time and other print details stay attached to the case. For older drafts, check the case-specific audit time and show a review note when the source is uncertain.
- On iPhone, iPad and Android, tap Print A4 Landscape in the authorized tab after it has loaded. Keep the print table available for the system preview through early afterprint notifications, hide the screen copy on return and clear it on close, page exit or authorization expiry.

## 2026-12-29 — 092

- Staff can keep the Forgot PIN tab open and choose a new PIN after Admin or Webmaster approval. No code to relay. Approval expires after 15 minutes and is consumed once. Successful reset revokes existing Staff sessions.
- Staff can retry sign-in immediately. Admin, Webmaster and unknown usernames retain the five-attempt limit per 15-minute window. The separate limit on sending reset requests still applies.
- Apply 092 before publishing the new login page. Finish pending legacy recoveries first and refresh existing tabs.

## 2026-12-24

- Aligned patient status badges in OT Schedule, requests, search, statistics, management lists and Database Management. Added an OT Hold filter to requests and statistics. Scheduled totals still include held bookings (migration 091).

- Added clickable OT slot cards to Find Patient Data and Duplicate Detector in Webmaster Database Management (migration 090). Cards show the current date and slot, plus the requested date where available.

- Matched the historical assignment picker to the standard OT date cards and slot buttons. A matching MRN and procedure on the same date opens the existing case for review.

- Added **Assign to Past OT** in Request Management for Webmaster, with password confirmation and a reason (migration 089). The existing approved request can be linked to an empty historical slot and marked Done separately.

- Changed the Webmaster slot removal icon to **Delete** and applied the Request Management status filter to Move Requests. Reviewed moves are available under Approved, Rejected or All.

- Updated Sub-specialty Statistics with colour-coded OT slot labels for cases awaiting assignment, Slot In approval, ordinary approval, cancellation and rejection. The requested Slot In date is displayed when available (migration 088).

## 2026-12-21

- Added External Hospital patient registration (migration 087) with an optional HSB MRN, referring hospital, optional external MRN and protected IC / Passport. Supported in OT requests, historical corrections, patient search and OT List. External record identifiers are checked within their referring hospital, and full IC matching remains protected. Admin or Webmaster can enter the HSB MRN later.

- Applied migration 086 and enabled server-enforced idle logout after 2 hours for Staff, 15 minutes for Admin and 5 minutes for Webmaster. The browser warns 60 seconds before expiry, supports Stay Signed In and keeps unfinished form fields when a session is renewed. Background reads and refreshes do not renew the timer.

- Applied five signature colours to each game and film theme across sidebar, header, primary actions, background and navigation accents, with contrast-tested text and clinical status colours preserved.

- Revised all 14 game and film colour palettes with stronger signature colours and distinct active-navigation accents. Verified content, primary control, navigation and link contrast.

- Limited Account Settings to 14 game and film themes. Legacy account preferences display the closest new palette without rewriting the saved preference; TRON is the default.

## 2026-12-20

- Added 14 game- and film-inspired personal colour themes (19 total), with a compact name-only theme picker. Applied database migration 085 to support saved choices across devices.

- Renamed the Staff date-only booking action to Request Slot In in the schedule, form, feedback and bilingual Assistant, preserving the booking and approval workflow.

- Added a dedicated bilingual Request OT Date Assistant guide covering Staff date-only requests and Admin/Webmaster slot assignment.

- Fixed the Staff Request OT Date button label contrast in all five themes when Main slots are full and Special slots remain available.

- Clarified My Requests guidance as personal booking record viewing and separated cancellation actions in OT Schedule from cancellation history in Cancel Management.

- Prioritized actual Staff patient actions over My Requests keyword matches and added direct OT Schedule booking, edit and patient status guidance. My Requests is reserved for tracking personal bookings.

- Corrected Staff Assistant guidance for reschedule, postpone, Fast Track and cancellation to use OT Schedule, including cases booked by other Staff and the required approval process.

- Enabled the bilingual ORL Assistant for Staff, Admin and Webmaster, with role-specific shortcuts, approval guidance and Webmaster-only Clear Management and Undo Done topics.

- Kept OT slot quick previews within the mobile schedule card, with one tap-open preview at a time and wrapping for long clinical text.

- Fixed Management mobile card View Details footers overlapping right-side actions; footers now span the card below all content.

- Moved postpone count and History to the top-right of Postponed Management mobile cards. Fixed right-side actions on Holiday and User Management when the action column header is blank.

## 2026-12-19

- Aligned multiple Management pocket-card actions in a uniform right-side vertical column, with a two-column fallback below the details on very narrow mobile screens.

- Converted all Assistant guides to bilingual numbered flows with highlighted control names and direct navigation buttons.

- Added a first-open language selection and a language switch for the Assistant. Shortcut labels, typed answers and interface controls follow the selected language.

- Added explicit Assistant shortcuts and English/Malay guidance for rescheduling, postponement, Fast Track, slot reassignment and Postponed Management.

- Improved Assistant reply visibility, including short mobile screens, and made Ask and Enter submit directly.

- Added a lightweight Webmaster-only ORL Assistant with English and Malay system guidance, menu shortcuts, and access to existing patient and nearest-slot search. It runs in the browser without a model or external AI service.

## 2026-12-18

- Removed shadowed legacy function declarations, retaining the active scheduling, request and editing flows. Consolidated popup and toast behaviour, explicitly retained the masked DOCX compatibility fallback, and connected special OT titles to the reviewed schedule-control context.
- Applied and verified database migration 084: added 14 foreign-key-supporting indexes, including a Staff request ownership/date index, plus a normalized MRN index. Live query plans confirm indexed lookups, and the protected function and grant fingerprints match the pre-migration baseline.
- Made mobile Management cards more compact, with primary case details visible and secondary information available through View Details.
- Added mobile record cards across Request, Postponed, Cancel, Holiday and Database Management, including OT Hold, Postpone History, and Audit Log.
- Adapted User Management account cards and PIN reset controls to narrow mobile screens, including long names and usernames.
- Stabilized mobile popup animations with an in-place fade and a smoothly dismissed backdrop. Dialogs stay within the viewport while forms retain immediate close and scroll behaviour.
- Updated regression tests for Webmaster-only Clear Slot, directional OT date changes, Special OT visibility, and browser layout. Added a local test runner that separates application checks from staged PostgreSQL migration tests through 083.
- Prevented delayed OT Schedule reads and refreshes from replacing a newer month selection, including rapid Previous/Next navigation.
- Added six-digit Staff PIN sign-in and enrollment, administrator-approved one-time PIN recovery, and server-enforced sign-in attempt limits. Admin and Webmaster continue using passwords.
- Expanded encrypted application backups to include OT List drafts, Clear Management history and Booking Move Requests with safe restoration of active proposals.
- Restricted inherited PUBLIC execution grants on 17 database functions and retired browser access to the old account writer in favour of the password-policy-aware account management function.
- Updated the Submit Request sidebar icon to a note and pencil.
- Added sticky table and OT Schedule headers, consistent control styling, a shared loading indicator, gentle transitions with reduced-motion support, and clearer connection and database error messages.
- Added Quick Patient Search to the top bar, a collapsible upcoming Special OT Days list with a count, and protection against accidentally closing edited popups.

## 2026-12-17

- Fixed the duplicate Reassign label on mobile OT Schedule cards.

- Replaced the horizontally scrolling OT Schedule rows on phones with patient cards. The name, AS number or MRN, masked IC, diagnosis and procedure are visible above the expandable details.

- Staff can request an OT date without reserving a slot when Main is full and a Special slot is available. Admin and Webmaster can assign the original date or another date.
- Added Change OT Date with Fast Track for earlier dates and Postpone for later dates. Only a later move increases the postponement count. Restricted Clear Slot to Webmaster.

- Enabled the browser OT List for Admin and Webmaster, including password-authorized A4 printing with full IC and audit history. Removed the Excel export button from OT Schedule.
- Fixed the Postpone History view so it displays the current OT Slot card beside Diagnosis and opens the case in OT Schedule. Adjusted Postpone History column widths so Doctor and History fit on smaller desktop screens.
- Added Webmaster-only Clear Management under Database Management. New Clear actions record the original slot and may be restored when the slot and request are unchanged.
- Added a current OT Slot card to Postponed Management. The card opens the patient in OT Schedule.
- Added case cancellation actions to OT Schedule and renamed Deletion Management to Cancel Management. The bin icon unassigns a case while retaining the request.
- Added separate start and end time fields for each patient on the Webmaster OT List. The list shows the range under **Jangka Masa (HHMMH)**.
- Verified migration 073 in the live ORL OT System and added its reviewed SQL to the repository. Staff can find scheduled Main and Special cases by name or MRN. Protected IC matching retains its existing access rules.

## 2026-12-16

### Webmaster browser OT List

- Matched the Excel layout, including ward, sex, weight, estimated time, anaesthesia, blood, OT team, and sub-specialty. Times use the 24-hour format, for example `0800H-1030H`.
- Added a dedicated A4 landscape print view. Aligned the logos beside the heading and corrected overlapping header text.
- Added password-confirmed printing with full IC and an audit entry for authorization. The on-screen list displays masked IC.
- Opened the list in full browser view, with the print and close controls visible while scrolling.
- Made each patient's **Catatan Khas** bold and left-aligned in preview and in print.
- Set the print font to 10 pt, widened the Procedure column, abbreviated Rhinology to Rhino in print, and left 8 mm before the HOD signature line. Each patient is shown in one block.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/50de54a...aeb0772)

### Maintenance tests

- Updated installer tests to find PowerShell 7 on the current machine or use an explicit override. The historical Edge 072 checks verify the original release and confirm its installer rejects newer source files.

## 2026-12-15

- Added a browser OT List for Webmaster accounts. Select a paramedic for the day, choose or enter each patient's OT team, and save notes and layout details for the list. Admins use the existing Excel workflow.
- Added existing-record checks during historical case corrections and an authorized way for Admin and Webmaster to move a case to an earlier historical OT slot.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/0aa99bc...50de54a)

## 2026-11-03

- Added an optional Cancer marker to OT requests and case edits. Marked cases show a red badge beneath the IC in OT Schedule.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/de7b370...0aa99bc)

## 2026-10-16 to 2026-10-22

- Request Management defaults to Pending. Pending requests without an OT slot can be approved and assigned in one action. Postpone choices include the admission date.
- Added OT Hold for cases awaiting a new date, keeping the slot occupied and omitting the case from print. Added completion controls and Webmaster-only **Undo Done** with password, reason, and audit history.
- Added Webmaster tools to edit or add past cases and reorder cases in historical slots, including closed slots and completed cases. Added consistent stripes for empty closed slots.
- Refreshed the Excel template and IC formatting. Fixed Excel worksheet compatibility, set template rows to 20 pt, kept each patient in one box, and adjusted A4 print scaling.
- Simplified Audit Log summaries and placed original details under **Technical details**.
- Updated the Webmaster Duplicate Detector to compare complete protected identities and display masked IC.
- Added bold Day Notes for individual OT dates. Admin and Webmaster can manage them and Staff can read them.
- Hid past special OT days from the yearly summary while retaining their schedule and history.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/ff9d9b9...de7b370) · [Postpone and lifecycle changes](https://github.com/Nazmiadnan92/ORL-System/commit/ada43eb)

## 2026-10-05 to 2026-10-12

- Introduced protected IC entry and encrypted storage, masked routine displays, and added audited authorization for full IC access and Excel export. Verified encrypted backup recovery.
- Added Webmaster-controlled maintenance mode and refined its public and sign-in screens.
- Added shared OT statistics and access to matching cases for authorized staff. Updated the workbook layout and marked past OT months and days, with new requests blocked on past dates.
- Added reviewed booking moves and six Special slots from 2027. Staff can view Special slots while booking remains restricted.
- Enabled Staff to postpone permitted cases created by other accounts to eligible Main slots. After a successful move, the schedule opens at the new date and brings the case into view.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/2560f05...ff9d9b9)

## 2026-09-11 to 2026-10-01

- Added patient search and focused the selected case in the schedule. Improved request sorting, pending-request visibility, and occupied and Special slot reassignment.
- Added checks for stale case selections during booking changes, stronger request-review authorization, and restore validation.
- Added more precise infant ages and filtered sub-specialty statistics. Refined Main and Special availability badges and added Previous and Next month navigation.
- Introduced the Excel OT List based on the approved template and sized the worksheet to the number of cases.
- Added required password changes and began rolling out masked IC display and protected identity storage.

[GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/6ebc743...2560f05)

## 2026-09-04 to 2026-09-08

- Published the role-based OT Schedule, patient requests, approvals, postponements, cancellations, and slot management.
- Added patient search by MRN, age fields, active-request duplicate checks, and OT list generation.
- Added a special-day directory, public and Kedah holiday management, and booking restrictions on blocked dates.
- Added Webmaster database tools, encrypted backup and restore, account themes, and mobile layout improvements.

[Early GitHub changes](https://github.com/Nazmiadnan92/ORL-System/compare/c7a088a...6ebc743)
