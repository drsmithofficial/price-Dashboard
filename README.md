# SWM Rates Portal

## Temporary GitHub Pages showcase

[Open the browser demo](https://drsmithofficial.github.io/price-Dashboard/dist/dashboard/index.html). The public profiles are `demo` (owner), `admin` and `employee`. All use `SWMdemo`. These credentials only select a demo role. They do not protect private information.

Use fictional information throughout. All prices and conversion factors are examples. Try [the sample upload](https://drsmithofficial.github.io/price-Dashboard/dist/assets/demo/sample.csv) with **Upload PI or Excel**. The spreadsheet and PDF readers run in the browser. You can upload a sample photo to populate the demo gallery.

This version only runs under the published project URL. It has no application server or central database. Drafts, quotations, photos, manual rates and prices stay in that browser profile's site storage. Clearing site data removes them. Use a separate browser profile for presentations. No signed-in session is restored after a reload.

**Share** copies a demo quotation with a PIN-protected snapshot in the link fragment. Send the PIN separately. This works in another browser, but the PIN cannot be protected against offline guessing and expiry depends on the recipient's clock. An existing copy cannot be recalled or updated. Copy a new link after any change. Large photos can make a link too long for messaging apps.

The installed portal below remains separate. The demo build takes its sample data from `src/assets/demo` and public office labels from the map. Never publish the installed data directory.

## Local use on this PC

**In VS Code**, right-click the portal's **index.html** and choose **Open with Live Server**. The Windows launcher starts SWM in the background, waits for it to respond, then opens the [employee login](http://127.0.0.1:4317/dist/dashboard/index.html). No separate command or browser confirmation is needed. Opening it again reuses the running service. Other projects in the same workspace still open at their Live Server URLs.

**In File Explorer**, double-click **index.html**. The browser checks the local service and may ask you to select **Open** to start it. You can enter your details while it starts. If the browser blocked startup, select **Sign in** again and allow the portal to open.

Enter your user ID and password each time you open or refresh the portal. Each tab signs in independently. You can return to your saved drafts after signing in again.

The service runs in the background after launch. Nothing starts at Windows sign-in. The [direct portal URL](http://127.0.0.1:4317/dist/dashboard/index.html) works while the service is running. **Start SWM Portal.cmd** remains available as a backup. For a foreground session, run `npm start` and stop it with Ctrl+C.

### Windows launcher setup

The Live Server integration is already configured on this PC for both the `code` workspace and the portal folder. For a new installation, run `.\server\configure-live-server.ps1` from the portal folder in PowerShell. If VS Code opens a parent folder instead, supply its path with `-WorkspaceRoot`, for example `.\server\configure-live-server.ps1 -WorkspaceRoot ..\..` for the `code` workspace. This installs the launcher and writes the local executable path to that workspace's `.vscode/settings.json`. Keep that setting local to this PC. To remove the integration, repeat the command with `-Uninstall` for each configured workspace before removing the launcher.

The launcher is installed for the current Windows account. After moving the project, changing the Node.js installation path or setting up another Windows account, run `.\server\register-launcher.ps1` from the project folder in PowerShell. This builds the small Windows launcher with the .NET Framework compiler and registers only `swm-rates://open/`. The launcher runs the configured local `server/launch.mjs` without passing any link data to Node.

To remove the link handler and its executable, run `.\server\register-launcher.ps1 -Uninstall`. This leaves the database, browser settings and other file associations alone.

Use the assigned user ID in the email field. The signed-in account menu contains sign-out, exchange rate overrides and the administrator inbox. Password and access requests stay in the local database. The inbox does not send email or change credentials.

## Looking up and correcting prices

Choose **Upload PI or Excel** from the dashboard, Product rates or the quotation editor. Upload a text-based PI PDF, XLSX, XLS or CSV file up to 15 MB. Scanned PDFs need a searchable text layer. The portal matches items to the local catalogue and calculates unit selling prices in the selected currency. Amounts printed in uploaded files never set rates. Review any suggested variants before adding items.

Use the white **Back to…** button to return to the previous page or dialog. From a quotation, **Back to upload results** lets you correct the selection and update the same draft. File review stays available during that navigation and ends when the page reloads. The quotation draft is saved separately.

For missing rates, choose **Add price** or enter a final selling price in a quotation. Review the item, currency and amount, then tick the declaration and confirm. The first confirmed price is recorded with the account, time and exchange rate. All staff use it for future quotations without an additional margin. Draft entries alone never publish prices.

## Sharing a quotation

Enter a validity period of 1 to 365 days and save the quotation. **Share** copies only the link. Send the six-digit PIN separately. The first share starts the validity period for the quotation and its images. Sharing again leaves the expiry unchanged. Renewing access creates a new link and PIN and invalidates the previous link.

Opening or refreshing the link requires the PIN. The server checks the PIN before returning quotation details. Recipients can view product images from the unlocked page. After 15 minutes, opening an image may require the PIN again. The portal does not offer a quotation download.

The creator can open a saved quotation and choose **Edit validity**. The period is measured from the first share. Saving changes keeps the link and PIN and applies the new expiry to the quotation and its images. For expired links, use **Renew access**.

## Finding a saved quotation PIN

Every signed-in account can open **Quotations → Quotation PINs**, search by quotation number and choose **Show PIN**. The same control appears in saved quotation details. Select **Copy PIN** to copy only the six digits. The directory lists quotation numbers, revision numbers and dates for all staff. The usual history and original price permissions still apply.

Each reveal records the staff account, time and quotation ID without logging the PIN. Viewing a PIN does not start or extend the link's validity. After a renewal, only the replacement PIN is shown. Expired and archived quotation links remain inactive.

## Unfinished quotations

Open **Drafts** on the dashboard or Quotations page to search your own unfinished quotations, newest first. Choose **New quotation** to start separately, or **Resume** to continue one. Editing autosaves into the same draft. Going back to the drafts list or leaving for the dashboard or Quotations closes it. A blank form without edits is not saved.

Choose **Discard** on a closed draft and confirm to remove it. Saving a quotation also clears only its own draft. Neither action clears other drafts, saved quotations, previous revisions or confirmed product prices. The first start after this update carries forward each staff member's existing draft.

## Storage and migration

The local store is in `%LOCALAPPDATA%\SWM Rates Portal`. Never place it inside `src`, `dist` or a public web directory. The SQLite file contains account verifiers, products, rates, offices, drafts, quotation revisions, access records and the photo library. The separate `portal.key` is needed to read encrypted PINs, gallery references and drafts.

Stop the service before copying the entire data directory, including the key and any SQLite sidecar files, into a protected backup. Keep the application source and lockfile with the migration plan. Set `SWM_DATA` before running setup or starting the service to select another private directory. A fresh directory starts empty. Use this installed directory for the real presentation. Never put passwords, gallery URLs or stock costs in frontend JavaScript.

The app binds only to 127.0.0.1. Shared links currently work only on this computer. For hosting, configure the public HTTPS origin, proxy and cookies, migrate the private database and key, and regenerate local links. Rotate local credentials before making the service available to other machines.

## Private maintenance

Run commands from the project directory in PowerShell. User setup creates or updates one account, prompts privately for the password and signs that account out. Use the same command to reset a password. Keep shell access restricted to the owner.

```powershell
node server/setup.mjs user danjalimahajan "Danjali Mahajan" CEO owner
node server/setup.mjs offices
node server/setup.mjs fx
node server/setup.mjs gallery
```

Supported roles are `owner`, `admin` and `employee`. Gallery setup prompts for the selection URL. Names and still-image references are indexed locally. The first view of a remote photo needs a valid gallery and network access. The server stores a local image and thumbnail on first access. Uploaded images are local immediately. Select photos by name and confirm the correct variant before attaching. The portal never guesses from image codes.

Stock maintenance is intentionally command-line only. Use `node server/setup.mjs stock "C:\private\stock.json"` with a private JSON array. Each object has `code`, `name`, `sheet`, `row`, optional `group` and `cost` in INR as a positive number or null. Use the seven category sheets. Import updates by stock code and keeps previous quotation snapshots. Empty costs require a final manual selling price. The portal adds a percentage to priced items and records the rate and currency on save. The daily currency feed falls back to the last saved rate. Manual overrides are available under the account menu.

## Development

Use Node.js 26 and Chrome or Edge, or set `SWM_BROWSER` to a Chromium executable. Run `npm ci` for a new installation, `npm run build` after editing source assets, and `npm test` for the isolated tests. The build generates both entry pages from the login form in `src/html/dashboard/index.html` and the wrapper in `src/html/index.html`. The browser checks run on a private temporary database and exercise login, pricing, draft recovery, client history, photo uploads, PDF input, link sharing, PIN access and mobile widths. The portal serves a restricted set of dashboard assets. Static site publishing cannot run the SQLite service.
