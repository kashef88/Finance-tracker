# Install Passbook on iPhone for free (SideStore)

No Mac and no $99 Apple Developer account needed. The trade-off: apps
installed with a free Apple Account expire after **7 days** unless SideStore
refreshes them, and a free account can have only **3 sideloaded apps at once**
(SideStore itself counts as one) and **10 new app IDs per week**.

Based on the official SideStore docs: https://docs.sidestore.io/docs/installation/prerequisites
and https://docs.sidestore.io/docs/installation/install. SideStore is in public
beta; if a step below no longer matches, follow their docs.

## Part 1: Build finance-tracker.ipa (free, on GitHub)

1. Create a GitHub repository and push this project to it (a **public** repo
   gets unlimited free macOS build minutes; a private repo gets a small monthly
   allowance, roughly 5 to 8 builds).
2. On GitHub, open the repo, go to **Actions**, choose **iOS unsigned IPA**,
   and click **Run workflow**. A build takes about 20 to 40 minutes.
3. When it finishes, open the run and download **finance-tracker-ipa** under
   **Artifacts**. Unzip it to get `finance-tracker.ipa`.
4. Send `finance-tracker.ipa` to your iPhone (AirDrop from a friend's Mac, iCloud
   Drive, email to yourself, or a cloud drive) and save it in the **Files** app.

## Part 2: Install SideStore (one time, needs the Windows PC)

What you need:
- Windows 8 or newer (64-bit; not Windows on ARM).
- iPhone on iOS 15 or newer, with a passcode set, on **Wi-Fi** (mobile data
  doesn't work for SideStore).
- An Apple Account (a free one is fine; it doesn't have to be the iPhone's own).
- **iTunes** (Apple's download from apple.com is recommended over the
  Microsoft Store version; the "Apple Devices" app also works).
- **iloader** for Windows (download link on the SideStore install page).
- **LocalDevVPN** from the App Store on the iPhone.

Steps:
1. Plug the iPhone into the PC with a cable. On the iPhone tap **Trust** and
   enter your passcode.
2. Open **iloader** on the PC, sign in with your Apple Account (case-sensitive),
   select your iPhone, and choose **Install SideStore (Stable)**.
3. On the iPhone: **Settings → General → VPN & Device Management**, tap your
   Apple Account under *Developer App*, then **Trust**.
4. On iOS 16 or newer: **Settings → Privacy & Security → Developer Mode** → on.
   The iPhone restarts.
5. Open **LocalDevVPN** and tap **Connect** (allow the VPN if asked).
6. Open **SideStore**, sign in with the same Apple Account you used in iloader.
7. In **My Apps**, tap the **7 DAYS** counter next to SideStore to refresh it.
   If asked to revoke or create a certificate, tap **Yes** / **Refresh Now**.

## Part 3: Install Passbook

1. Turn on **LocalDevVPN** (Connect).
2. Open **SideStore → My Apps**, tap **+**, and pick `finance-tracker.ipa` from Files.
3. Wait for it to sign and install, then open Passbook from the Home Screen.

## Keeping it working

- SideStore refreshes apps in the background over Wi-Fi when **LocalDevVPN is
  connected**. If an app shows few days left, open SideStore and tap its
  days counter to refresh. No PC is needed after the first install.
- If refreshing fails after an iOS update or reset, the pairing file may need
  replacing: in iloader click **Delete Stored Pairing**, select the iPhone, tap
  **Trust** on the phone, then **Manage Pairing File → Place** next to SideStore.
- **Your data stays when you install a newer finance-tracker.ipa** the same way (it
  updates the app in place). Still, use **Settings → Create a backup copy** in
  Passbook before updating, just in case.
- If an app expires, its data is kept; refresh it in SideStore to open it again.

## Updating Passbook

Run the GitHub build again (or push a tag like `v1.0.1`), download the new
`finance-tracker.ipa`, and install it over the old one from SideStore.
