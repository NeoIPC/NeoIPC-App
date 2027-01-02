# Changelog

Notable changes to the NeoIPC DHIS2 app.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version lives in
[package.json](package.json). The release workflow reads the section matching the released version
out of this file and publishes it as the GitHub Release body, so a release cannot be cut for a
version this file does not describe. Work on `main` since the last release is listed under
Unreleased until it is versioned.

## [Unreleased]

### Added

- Whoever leaves a report's page and comes back, by the browser's Back or Forward or by the
  menu, finds the report, the form, and the place in the report as they left them. After a link
  inside a report, Back returns to where it was followed. The place is kept as the reader's
  distance into the report, so it stands when the form above the report grows or shrinks in
  the meantime.
- When the login session is lost, a report's form comes back as on a first visit: nothing
  of the lost session carries into the next one. The message of the run that the loss
  interrupted stays on the page.

## [0.4.0-alpha] - 2027-01-02

### Added

- The app comes in Afrikaans, Dutch, Estonian, French, German, Greek, Hebrew, Italian, Lithuanian, Nepali,
  Spanish, Swedish, Turkish, and Ukrainian, where 0.3.0-alpha had a part of its texts in German alone.
  Most of these translations are machine drafts that nobody has reviewed yet. Corrections are welcome on
  [Weblate](https://hosted.weblate.org/engage/neoipc/).

### Changed

- The app speaks the language that the account has chosen as its DHIS2 database language, which is also
  the language of the forms, and offers its reports in it first. DHIS2's interface languages are built
  into DHIS2 and lack German, Italian, Greek, and several others that the app has, while an administrator
  can add any language to the database languages. Where no database language is set, or the app has no
  texts in it, the interface language counts as before, and English where the app lacks that, too. From
  DHIS2 2.42 on, DHIS2 gives the same answer for an account without a database language and for one that
  has chosen "English", and the app takes both as having none. An account that wants the app in English
  beside another interface language chooses "English (United Kingdom)" or "English (United States)" there
  instead, once an administrator has added it to the database languages. On DHIS2 2.40 and 2.41, the menus
  of the header bar follow the app's language where DHIS2 has it, and are in English where it does not;
  from 2.42 on, they stay in the interface language.
- The app's layout turns round in a language that is written from right to left, and the names of the
  report languages, the calendar, and the order of the countries follow the app's language rather than
  the browser's.
- The pull-request checks and the release build run on Node.js 26, supported until 30 April 2029,
  instead of Node.js 20, which reached its end of life on 30 April 2026 and on which current versions
  of the build tools' dependencies no longer install. `.nvmrc` holds the version for both workflows.
- The `i18n/en.pot` template is committed in a fixed order: the build's postbuild step
  `scripts/sort-pot.mjs` sorts every entry and drops the extractor's date headers, so the file
  changes only when a translatable string does, and the pull-request checks fail when the committed
  template is not what the build wrote.
- The report forms' department picker recognises test departments by asking for their ids — the
  organisation units the `IsTestunit` attribute marks — and reads no attribute value. The
  departments group's load carries the marks, so the "Include test data" switch applies them at
  once and starts no read of its own. The exclusion itself is unchanged: a test department is
  offered only while "Include test data" is on.
- The department picker accounts for every departure from the selection it was given: it says so when
  a selected department is left out because it holds test data or is no longer available, it names the
  account's missing organisation-unit assignment where the account holds no organisation unit at all,
  and it adds that an empty selection makes the report cover all departments — only beside a notice
  naming what left the selection, only while at least one department can still be picked, and only
  while the form takes an empty selection for everything:
  the Validation Report's form always, the Reference Report's only while neither a saved dataset nor
  a chosen country narrows the report.
- The department, hospital, and country pickers and the names of pre-selected units read the
  account's capture-unit subtrees up to four at a time instead of one after another — a bound on
  each picker's own reads, so a form holding several pickers can have the sum of theirs in flight —
  and the pickers of one form share a single `/api/me` read where each made its own.

### Removed

- The "Sparse data threshold" field from the Partner and the Reference Report forms: how sparse data
  may be before a figure is left out is set where the figures are calculated, so it is no longer a
  choice the app offers. A request that still sends `sparseDataThreshold` reaches a report that uses
  the threshold it holds itself.
- The empty dataset picker of the Reference Report form and of the Partner Report's dataset selection
  where no reference dataset is stored: the notice that says so stands alone. A dataset picked before
  the list came back empty is no longer sent with the request.
- The `yarn i18n:extract` script: its extraction wrote the template without the app manifest's
  strings — the app title, its description, and the command-palette shortcuts — which only the
  build's extraction carries. `yarn build` is the only writer of the template as it is committed;
  `yarn start` and `yarn test` rewrite it unsorted, and a template in that state is never committed.

### Fixed

- The department, hospital, and country pickers and the names of pre-selected units no longer come up
  empty for an account whose capture units sit in separate subtrees: the app now reads each of the
  account's own capture units' subtrees and joins the answers, where it had relied on DHIS2's
  `withinUserHierarchy` filter — on 2.42.0 to 2.42.7.1 and 2.43.0 to 2.43.2.1 that filter matches
  only organisation units holding *every* capture unit in their path, so it matched nothing
  (repaired in 2.43.3).
- Departments marked as test units by the `IsTestunit` attribute — which the reports' data layer
  leaves out like `TEST_UNITS` group members do — are no longer offered by, or left in, the report
  forms' department picker unless test data is included: one picked alone failed the render, and one
  picked with others vanished from the report.
- Screen readers announce the app's status, error, and success messages as they appear (WCAG 2.1,
  success criterion 4.1.3): the fields to correct after a refused generate, again at each further
  press, failed loads, the rendering of a report and its end, and uploads, deletions, and removals,
  which now show a short line when they succeed.
- The end-to-end suite's render tests wait for a render as long as their render helpers do: the suite's
  90-second test timeout cut that wait short, and a Partner Report PDF, which the reporting service takes
  over a minute to render in CI, failed its test while it was still rendering. The rest of a test keeps
  the 90 seconds, and in CI the whole suite stops after an hour.
- A department row carrying no `code` at all — DHIS2 leaves the field out entirely where a unit has
  none — is counted with the other codeless rows instead of passing the picker's guard: it is announced
  as missing a code, stays unoffered, and can no longer reach a form as an undefined selection.
- The organisation-unit reads are scoped to the account's own capture units even where the account data
  hands over a capture unit without a usable id: no read goes out for such a unit, where a subtree
  filter with nothing behind it would have matched the whole instance, and the department picker reads
  that as the account holding no organisation unit.

## [0.3.0-alpha] - 2026-10-09

### Added

- Two administrator checkboxes on the Validation Report form, beside "Include test data": one renders
  the report without the stored validation-exception list, the other adds an appendix listing the
  list's records for the departments in scope that match no record or exempt nothing. They need
  NeoIPC-Reporting 0.5.0 or later, which refuses both from anyone else.
- The Validation Report form shows administrators the address the report's patient links point to, as
  the reporting service read it when it started, so a changed setting the service has not taken up
  shows.
- A message asking for a reload when the reporting service finds no DHIS2 session on a request.

### Changed

- A validation-exception list the reporting service refuses on upload reports the reason, one line per
  point, and the file picker offers CSV files, the only kind the service accepts. The display name's
  help says it is a label for administrators, where it said partners pick the file by its id.

### Fixed

- The organisation unit picker shows why it could not load the organisation units as the error words
  it, where i18next's HTML escaping showed slashes and quotation marks as entities and a placeholder
  in the message was read as one.

## [0.2.0-alpha] - 2026-10-01

### Added

- A test that fails when a report form's initial value disagrees with the report schema's default
  for a field the request always sends, so an untouched form cannot silently render something other
  than the report's own default. Fields the form leaves unset are held to being omitted from the
  request instead.
- A Validation Report page, for holders of the report authority, with a shortcut in the command
  palette. It renders the NeoIPC Validation Report as HTML or PDF for the departments picked, every
  department the user can see when none is. Its "More options" section lists every validation rule
  with a one-sentence summary of what it checks, read from the report itself in the interface
  language where it is translated, so a rule the report gains appears without an app release; every
  rule is applied until the user narrows the selection. "Select all" restores every rule, and "Clear
  all" unticks them all so a few can be picked. Administrators can also include the test
  departments. The page needs NeoIPC-Reporting 0.4.0 or later, which serves the
  `/validation-report` endpoints.
- A "Data validation summary table" content toggle on the Partner and Reference Report forms, for
  the table the reports show first after their header. It is on by default and follows the content
  presets like the other tables; it needs NeoIPC-Reporting 0.4.0 or later, which accepts
  `includeValidationSummaryTable`.

### Changed

- The Reference Report's department filter labels each department with its hospital, as the Partner
  Report's picker does, so departments of the same name in different hospitals can be told apart.

### Fixed

- A link to a place in an HTML report shown in the app, such as a cross-reference to a table or to a
  problem's details, sent the app to its first page and discarded the report, because the app routes
  on the part of the address such a link changes. It now scrolls to its target and moves the focus
  there. A web link that leaves the report, such as a patient's Tracker Capture dashboard, opens in a
  new tab, so the report stays on screen.
- The page's scrollbar could not be dragged to the end of a long report: the app's pages were as tall
  as the whole window although they start below the DHIS2 header bar, so the scrollbar's lower end
  lay below the window's edge. The pages now fill only the area below the header bar.
- With the report language left blank, the Partner and Reference Reports were rendered in the
  browser's language, although the form said they would follow the DHIS2 user setting. A blank
  report language now selects the DHIS2 interface language when the report is available in it, and
  English otherwise, on these two forms and on the Validation Report's. Generate waits for the list
  of the report's languages to load; when the list cannot be loaded, the request carries no
  language, and the reporting service chooses one from the browser's languages. The Partner
  Report's JSON dataset download, which carries codes rather than text, sends no language, not even
  one picked in the form, since the reporting service can refuse a language for that download that
  it accepts for the report.
- A failure to load a report's content presets hid the language choice on the Partner and Reference
  Report forms and left their preset picker loading for good, with the content options locked. The
  presets and the languages now load independently, and without the presets the forms fall back to
  Custom, with the content options unlocked and a note that the presets could not be loaded.

## [0.1.0-alpha] - 2026-09-07

### Added

- A JSON download of the partner data the reporting service computes for the chosen department and
  period — the file the Partner Report's data-file mode renders from. Choosing it disables the file
  upload, since only the live data produces it.
- The interface catalogues for all nine languages now carry the full source-string set and are
  translated on Weblate, which is their only writer; German has its first translations.
- End-to-end coverage of the Reference Report's admin-only live-fetch filters, of the JSON download,
  and of accessibility — axe-core, WCAG 2.1 A and AA, over the main routes for each persona — and a
  suite login that works on DHIS2 2.40 as well as 2.41 and later.
- Continuous-integration gates for text-file hygiene (LF, UTF-8, no byte-order mark), for catalogue
  ownership (a pull request may not hand-edit an `i18n/<lang>.po`), and for this file describing
  `package.json`'s version.

### Changed

- The app is named `NeoIPC`: that is its manifest short name, the key it is served under
  (`/api/apps/NeoIPC/`), the See-App authority DHIS2 derives from it (`M_NeoIPC`), and its dataStore
  namespace. The renamed bundle installs alongside an existing `neoipc-app` install rather than
  replacing it.
- The Partner Report form names a partner's single selectable department instead of offering a
  picker with one entry, its label and value paired as a description list; the picker returns as
  soon as there is a real choice.
- The Reference Report's hospitals filter is a departments filter, which is the level surveillance
  is observed at.
- A GitHub Release's body is this file's section for the released version; a release cannot be cut
  while that section is missing or empty.

### Fixed

- The Reference Report's test-unit control did the opposite of what it said: choosing *Include*
  excluded test units and *Exclude* admitted them. It is now a checkbox, "Include test data", that
  names the outcome it produces.
- The header bar's unread-count badges fell below the WCAG AA contrast threshold.

## [0.0.1-alpha] - 2026-07-06

First published version.

### Added

- The Partner Report and Reference Report forms, rendering to inline HTML or a PDF download through
  the NeoIPC reporting service.
- Administration of the reference datasets the Reference Report is rendered from, and of the
  validation-exception file.
- Authority-filtered navigation: what a user sees follows the `F_NEOIPC_*` authorities they hold, so
  a report-only user is offered neither admin view.
- Per-user org-unit scoping on the department picker, so a partner reaches their own department and
  no other.
- A user interface that follows the DHIS2 user's own locale setting. The catalogues for the nine
  target languages hold a single translated label (German) in this version, so the interface is in
  practice English.

[Unreleased]: https://github.com/NeoIPC/NeoIPC-App/compare/v0.4.0-alpha...HEAD
[0.4.0-alpha]: https://github.com/NeoIPC/NeoIPC-App/compare/v0.3.0-alpha...v0.4.0-alpha
[0.3.0-alpha]: https://github.com/NeoIPC/NeoIPC-App/compare/v0.2.0-alpha...v0.3.0-alpha
[0.2.0-alpha]: https://github.com/NeoIPC/NeoIPC-App/compare/v0.1.0-alpha...v0.2.0-alpha
[0.1.0-alpha]: https://github.com/NeoIPC/NeoIPC-App/compare/v0.0.1-alpha...v0.1.0-alpha
[0.0.1-alpha]: https://github.com/NeoIPC/NeoIPC-App/releases/tag/v0.0.1-alpha
