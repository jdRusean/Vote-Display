# Vote Stream Studio

Live Google Forms voting results as stream overlays. Vote Stream Studio is a Windows desktop app: it reads a Form's response Google Sheet and displays the results in a transparent floating window or as an OBS Browser Source, updating every few seconds while you stream.

![Portrait cards overlay](example/2nd_version_example.png)

## Features

- **Live results from Google Sheets**, refreshed about every 4 seconds
- **Two display styles:** health bars and portrait cards
- **Several saved overlays**, each tied to one question in a response Sheet
- **Transparent floating windows** with always-on-top, click-through and three sizes
- **OBS Browser Source support**, which keeps showing results while the window is covered
- **Portraits and accent colors**, with the color picked automatically from the photo
- **Aliases**, so spelling variants count toward the same choice
- **Customizable display:** colors, an enlarged leader, and a choice of which details appear on screen
- **Studio themes:** Dark, Ube and Café
- **Guided practice tutorial** using simulated votes
- **CSV import** for offline previews

## Download

Download **Vote Stream Studio Desktop Windows.zip** from the [latest release](https://github.com/jdRusean/Vote-Display/releases/latest). The app is in the release's **Assets**. **Code → Download ZIP** gives you the source code instead.

1. Extract the **entire** ZIP.
2. Open the extracted folder and run **Vote Stream Studio.exe**.

You don't need Node.js or any programming tools. The app is unsigned, so Windows SmartScreen may ask you to confirm the first launch.

## Google sign-in access

The app's Google sign-in is in Google's OAuth **Testing** mode, so only Google accounts on the app's approved test-user list can connect Sheets. Ask the maintainer to add your account, then sign in with that same account.

- **Sheet permission:** your account also needs permission to view the response Sheet. Being on the tester list doesn't grant access to someone else's spreadsheet.
- **Seven-day limit:** in Testing mode Google ends the sign-in after **seven days**, and you'll need to reconnect (see [Google's testing limits](https://support.google.com/cloud/answer/15549945)).
- **No sign-in needed for CSV:** CSV previews work without Google sign-in.

## Getting started

1. In your Google Form's **Responses** tab, link the responses to a Google Sheet.
2. Open Vote Stream Studio and sign in with your approved Google account.
3. Paste the response Sheet's URL, then click **New overlay** and choose the tab and question.
4. Paste every answer option into **Paste Form choices**, one per line. Then every choice shows, at zero votes, before the first response arrives.
5. Optionally add portraits, colors and aliases.
6. Choose **Health bars** or **Portrait cards**, then adjust colors and on-screen details under **Appearance**.
7. Wait for **All changes saved**.
8. Show the overlay in either way:
   - **On your desktop:** click **Open overlay** on the home page.
   - **In OBS:** copy the overlay URL into a **Browser Source** and place that source above your game capture. Suggested sizes are 1000 × 800 for bars and 1280 × 720 for cards.

Keep Studio running on the **same computer as OBS**. The overlay URL uses `127.0.0.1`, so it only works on that computer.

## Desktop controls

- **Overlay toolbar:** hover near the top of a floating overlay to show its toolbar: Studio, Size, Pin (always on top), Click through and Close.
- **Overlay windows panel:** Studio's **Overlay windows** panel offers the same controls for every open overlay.
- **Ctrl + Alt + O:** brings Studio forward and turns click-through off.
- **Covered or minimized windows** keep updating. A **Display Capture** in OBS shows only what's visible on your monitor, so use a Browser Source for stream output.
- **Closing Studio** closes all its overlays and stops updates.

## How votes are counted

- **One vote per row:** each response row counts as one vote for the answer in the chosen question column.
- **Matching:** answers are matched ignoring capitalization and extra spaces. Aliases add to their choice.
- **Blank answers** are skipped and aren't part of the total.
- **Unexpected answers:** an answer that matches no saved choice still counts and appears automatically. To give it a portrait or color, use **Add answers seen in Sheet** in the editor.
- **Ties:** tied leaders share the crown and are emphasized equally.
- **Repeat votes:** whether viewers can vote more than once is set in Google Forms (**Limit to 1 response**). The app counts the rows that exist; it doesn't check voter identity.
- **Delay:** Google Forms can take a few seconds to write new responses to the Sheet.

## Troubleshooting

| Message | What to do |
|---|---|
| **● CONNECTION ISSUE** on an overlay | The app couldn't reach Google. The last results stay on screen and the overlay recovers by itself once the connection returns. |
| "Google sign-in expired or was removed" | Choose **Reconnect Google** in Studio. Your overlays are kept. |
| "This Google account can't open that Sheet" | Check the Sheet's sharing settings, or sign in with an account that can view it. |
| "The response tab … wasn't found" | The tab was renamed. Open the overlay in Studio and choose the tab again. |
| "Google is limiting how often Sheets can be read" | Too many Sheets are being read at once. The app waits 30 seconds and continues automatically. |
| "Port 3217 is already in use" | Another copy of Vote Stream (desktop or browser mode) is running. Close it and reopen the app. |

**If you edit the Sheet:** overlays remember the question's column *position*. If you insert or move columns in the response Sheet, open the overlay and choose the question again.

## Where data is stored

Projects, portraits and the Google login are stored on your computer in `%APPDATA%\Vote Stream Studio\data`.

- **Google login:** encrypted for your Windows account.
- **No sync:** nothing is synced between computers.
- **Downloads are clean:** the downloaded ZIP contains no personal data.

## Run from source

Requires **Node.js 22.12 or newer**.

```powershell
npm install
npm start
```

| Command | What it does |
|---|---|
| `npm start` | Runs the desktop app (Electron) |
| `npm run start:web` | Runs browser mode at `http://127.0.0.1:3217` |
| `npm test` | Runs the test suite |
| `npm run package:win` | Builds `dist/Vote Stream Studio Desktop Windows.zip` |

Don't run desktop and browser mode together, because they use the same port.

### Google OAuth setup (developers)

The app needs a Google Cloud **Desktop OAuth client**:

1. Enable the **Google Sheets API** in a Google Cloud project.
2. Configure the OAuth consent screen for **External** users with the scope `https://www.googleapis.com/auth/spreadsheets.readonly`.
3. Create an OAuth client of type **Desktop app**, download its JSON, and save it as `config/google-oauth.json`. See `config/google-oauth.example.json` for the shape.

`config/google-oauth.json` is git-ignored. Never commit a service-account private key.

### Project layout

| Path | Contents |
|---|---|
| `desktop/` | Electron main process and preload |
| `server.js` | Local HTTP server and API |
| `lib/` | Google Sheets client, vote counting, storage |
| `public/` | Studio UI and overlay pages |
| `test/` | Unit and server tests |
| `qa/` | QA harness, test fixtures and the [QA report](qa/QA-REPORT.md) |
| `scripts/` | Packaging scripts |

## Known limitations

- **Seven-day sign-in:** while the Google app is in Testing mode, sign-in expires after seven days.
- **Internet required:** live results need internet access and an account that can view the response Sheet.
- **Refresh rate:** results refresh every 4–8 seconds, not instantly.
- **Whole-tab downloads:** each refresh downloads the whole response tab. Very large Sheets (50,000+ rows) use several MB per refresh.
- **Portraits:** you can't remove a portrait on its own yet; replace it, or remove the choice.
- **CSV imports** are static snapshots, limited to about 45,000 rows.

See the [QA report](qa/QA-REPORT.md) for measured performance and test results.
