# Vote Stream Studio

A Windows desktop app with transparent floating voting overlays and OBS Browser Source support. Each Form submission counts as one vote for its selected multiple-choice answer. The streamer can save several overlays, each tied to one question in a Google Form response sheet.

## Streamer setup

1. Link the Google Form to a Google Sheet in the Form's **Responses** tab.
2. Extract the whole desktop ZIP and double-click **Vote Stream Studio.exe** inside its folder. Keep the app open while streaming. In this source workspace, **Start Vote Stream.cmd** opens the packaged app.
3. Sign in with the Google account that can view the response sheet. The login is saved on this Windows account. While the Google Cloud app is in Testing, Google requires another sign-in after seven days.
4. Paste the response Sheet URL. Click **New overlay** and select the tab and question. The overlay is created automatically.
5. Paste every multiple-choice Form option into **Paste Form choices**, one per line. This shows all options at zero votes before the first response. The response Sheet cannot reveal unpicked options by itself. Upload optional portraits.
6. Choose **Health bars** or **Portrait cards**, select a background, and choose which title, question, vote total, rank numbers, and status appear on screen. The title starts with the selected Sheet question and can be edited. The preview changes immediately; edits save automatically. Wait for **All changes saved** before closing the app.
7. On the home page, use **Open overlay** for a transparent floating window. Hover over it for controls or use **Overlay windows** in Studio to choose size, always-on-top, or click-through mode. **Ctrl + Alt + O** brings Studio forward and unlocks overlays. The three-dot menu on each saved overlay card has **Edit overlay** and **Delete overlay**; deletion asks for confirmation.
8. Overlays start with **Always on top** off, so games and other apps can cover them while results keep updating. Turn it on in the overlay toolbar or **Overlay windows** if you want a pinned window.
9. In OBS, add a **Browser Source**, paste the overlay URL, and place it **above your game capture** in the Sources list. This shows the overlay on stream even when its desktop window is covered. A Display Capture only shows what is visible on the monitor. Suggested starting sizes are 1000 × 800 for bars and 1280 × 720 for cards.

Uploading a portrait picks an accent color from its dominant hue for the health bar and card. Use **Pick color from photo** on an existing portrait to update its accent, or choose a color manually.

The app must run on the **same computer as OBS**. The Browser Source URL uses `127.0.0.1`, so it is visible only on that computer. The overlay checks for new Sheet data about every four seconds. Google Forms can take additional time to write responses to Sheets.

The streamer chooses whether repeat submissions are allowed in **Google Forms settings**. Turning on **Limit to 1 response** requires voters to sign in with Google. The overlay counts rows as submitted; it does not enforce voter identity.

If a viewer votes for an answer that was not saved in the overlay, it appears automatically on the next refresh with a placeholder portrait and a default color. Open the existing overlay's editor and use **Add answers seen in Sheet** to give that choice a portrait or custom color; the OBS URL stays the same.

CSV import is for static previews. A downloaded CSV cannot provide live updates.

## Developer setup: Google sign-in

The app needs a Google Cloud **Desktop OAuth client**; this is a one-time developer task, not something the streamer needs to configure.

1. Enable the **Google Sheets API** in your Google Cloud project.
2. Configure the OAuth consent screen for **External** users and request the `https://www.googleapis.com/auth/spreadsheets.readonly` scope.
3. Create an OAuth client of type **Desktop app**. Download its JSON credentials.
4. Save the downloaded file as `config/google-oauth.json`. The file contains an `installed` object with `client_id` and `client_secret`. The example file shows the shape.
5. For regular use, move the OAuth app out of **Testing**. Google testing authorizations expire after seven days. A small unverified personal app may show a Google warning on first sign-in; broad distribution may require verification.

Desktop projects, portraits, and the encrypted Google token are stored in `%APPDATA%\Vote Stream Studio\data`. The token is encrypted for the Windows account that signed in. The desktop app copies an existing workspace `data/` folder on first launch when it can find it beside a parent `Start Vote Stream.cmd`; the original stays in place. Browser mode continues using the workspace `data/`. The desktop ZIP contains no personal projects, portraits, or Google login.

## Tutorial and themes

The guided practice tour runs on every new app launch. Click anywhere or press a key to advance. It highlights controls, creates a simulated overlay, and shows sample votes without writing to your real workspace. You can skip it at any step. **Don’t show today** hides it until the next local calendar day. **Practice tour** and **Help → Play practice tutorial** replay it at any time.

The theme picker saves **Dark**, **Ube** (lavender, cream, and gold), or **Café** (soft brown and cream). Themes change Studio controls; your overlay portraits, vote colors, and transparent background keep their saved design.

Closing the main Studio window quits its floating overlays and local server. No tray process remains running.

## Run from source

Requires Node.js 22.12 or newer.

```powershell
npm install
npm start
```

Run tests with `npm test`. Use `npm run start:web` for the original browser interface at `http://127.0.0.1:3217`. Each OBS URL is shown in its overlay editor. The desktop and browser versions should be run separately because they use the same port.

## Build the Windows desktop handoff

Run `npm run package:win`. The executable is written to `dist/desktop/Vote Stream Studio-win32-x64/Vote Stream Studio.exe`. Share `dist/Vote Stream Studio Desktop Windows.zip`; your friend extracts the whole folder and opens that executable. Node.js and coding tools are not required on their computer. Keep the support files beside the executable.

The package includes the configured Desktop OAuth client JSON and Electron license notices. A desktop OAuth client secret is not a security boundary; never package a service-account private key. The app is currently unsigned. Your friend still needs to be allowed by the Google Cloud app's audience/test-user settings.

## Limitations in this first build

- A Google Cloud app left in Testing expires its authorization after seven days. To meet the one-time login goal for ongoing use, finish the OAuth publishing requirements before handing it to the streamer.
- Live results require internet access and an account with permission to view the response Sheet.
- Images and settings remain on the local computer. There is no cloud sync between computers.
- For an unusually large number of active overlays across different Sheets, Google API quotas can limit the refresh rate. Overlays sharing a tab reuse one read within each short polling window.
