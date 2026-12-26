Cashflow Planner 0.6.0 fits Business Suite 0.19.0: one language and one sign-out in the whole suite, the same link back in every header, and a more complete **Today** on the dashboard. Without the suite the app works as before, and it can also be isolated from all networks.

## Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells why, so that nobody opens connections by mistake.

## Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name. The app's other texts call the suite Business Suite too, in both languages.
- In Finnish, the app and the other apps of Business Suite are called by their Finnish names everywhere, as here *Kassavirtasuunnittelu*, also in the forecast's lines from other apps and when the app is installed. Earlier the names were partly in English.
- The names of Staff Manager and Timesheet no longer have *JSP-* in front of them.
- The dashboard's Today can show only your own changes of the plan (**Only my tasks**). Payments and balances belong to the shared plan, so they are not in that choice.
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with the other JSP-IT applications.

## Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the language in the app changes it in the whole suite, and restoring a backup in server mode no longer changes it.
- Changing the language no longer clears what you have typed in the plan's settings but not saved.
- The header fits at every width. In server mode the menu went under the link to the suite and the sign-out button on laptops, and scrolled sideways on phones. The menu is now on a row of its own when there is no room beside it, and behind a menu button on small screens.
- The report page no longer scrolls sideways as a whole on phones: its tables scroll on their own. The printed report is as before.
- A shortage of cash that is already over is no longer listed as waiting in the dashboard's Today in Business Suite, and it no longer hides the next shortage ahead. Today now tells of the same shortage as the bell.
- A grey smudge in the top left corner is gone: it was the shadow of the hidden link that skips to the content.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The database is updated by itself at the start. `ISOLATED_MODE` is a new, optional setting; without it nothing changes.

Business Suite 0.19.0 uses this version. Update there the whole suite and run its `upgrade.sh`, which makes signing out reach every app; an older suite stays with version 0.5.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.6.0.zip` and `cashflow-planner-v0.6.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.6.0` (also `:0.6`) for `linux/amd64` and `linux/arm64`, with local and server mode.
