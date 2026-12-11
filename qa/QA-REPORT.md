# Vote Stream Studio — QA review and stress test

**Build tested:** packaged Windows app `dist/desktop/Vote Stream Studio-win32-x64/Vote Stream Studio.exe` (Electron 44.9.1). It was tested as 0.2.3, then fixed and rebuilt as **0.2.4** and tested again. One more fix (F10, retry back-off) followed as **0.2.5**, the current release; its changes were retested on the 0.2.5 `.exe`.
**Dates:** 11–12 Dec 2026
**Your data:** never touched. Every run used isolated folders under `qa/profiles/` (env vars `VOTE_OVERLAY_USER_DATA_DIR`, `VOTE_OVERLAY_DATA_DIR`, port 3297 instead of 3217). Your profile in `%APPDATA%\Vote Stream Studio` (1 Sheet, 4 overlays, your portraits and Google login) was not opened or changed.
**Google:** no request went to the real Google. A local imitation of the Google Sheets and sign-in APIs (`qa/harness/fake-google.cjs`) served generated Sheets of up to 200,000 rows. The packaged app reached it through a proxy that applies only to the QA app's own processes, so no system settings or certificates changed. Afterwards, 0 requests to `googleapis.com` appeared in the app logs.

### How each result was obtained

| Label | Meaning |
|---|---|
| **Unit** | Automated test of the code directly (vote math, CSV parser) |
| **Server** | Automated HTTP test of the app's local server, running the real `server.js` against the fake Google |
| **App** | The real packaged `.exe`, driven through Chromium's DevTools protocol: real clicks and keystrokes inside the page, with native window state read back from Windows |
| **Mouse** | The real `.exe` driven by the actual mouse on the desktop |

---

## 1. How data flows (what was inspected)

1. **Connect:** You paste a Sheet link. The app reads the Sheet's title and its tabs. The 10,000-row Sheet took 128 ms to scan.
2. **Scan:** It reads the whole tab (`'Tab'!A:ZZ`) once and lists up to 100 sample answers per column, so it can suggest choices.
3. **Results:** Each overlay asks the local server for its results every **4 s** (every 8 s after an error). The server downloads the **whole tab** again and keeps a copy for 4.5 s. It counts votes in memory and returns a small summary of about 4 KB.
4. **Counting:** Answers are matched ignoring case, extra spaces and Unicode look-alike forms. Aliases add to their choice. Blank answers are skipped and are **not** in the denominator. An answer that matches no choice is still counted and shown as an extra entry. Ties keep your configured order, and every tied leader gets the crown.
5. **Display:** The floating window, the Studio preview and the OBS Browser Source all load the same `/overlay?id=…` page.

What this means at scale: every refresh downloads the **whole response tab**, not just new rows. A 10,000-row tab is about 0.67 MB per download, and a 50,000-row tab about 3.4 MB.

---

## 2. Bugs found and fixed (F1–F9 retested on 0.2.4, F10 on 0.2.5)

| # | Severity | Bug | Fix | Retest |
|---|---|---|---|---|
| F1 | **High** | **Portrait cards overlapped each other** when there were more cards than fit on screen, in both the preview and the floating window. Rows were squeezed to 62 px while cards were 258 px tall, so names, percentages and vote counts were hidden under the next row (`qa/results/shots/ui-design-cards.png`, `float-a.png`). | `public/overlay.css`: card rows size to their content; very long names stop at 3 lines (a 140-character name had made one card 460 px tall). | **PASS** (App): 19 cards, 0 overlaps, 0 text covered by a portrait (`float-after-fix.png`) |
| F2 | **High** | **A stuck Google request never timed out.** The overlay froze for as long as Google didn't answer (over 20 s in the test, with the request still open). | `lib/google.js`: 15 s timeout, then a clear message and automatic retry. | **PASS** (Server): answer after 15 s, 0 requests left hanging |
| F3 | **Medium** | **Several overlays on one Sheet fired duplicate downloads** whenever Google was slow (3 overlapping downloads of the same tab at 6 s and 12 s latency). | `server.js`: overlays on the same Sheet tab share one download that is already in progress. | **PASS** (Server): 1 at a time; 3 downloads per minute instead of 3 overlapping ones per poll |
| F4 | **Medium** | **Error messages were raw Google text**, and every failure returned the same code. A lost connection showed "fetch failed"; a revoked login looked like a generic error; a renamed tab showed "Unable to parse range: 'Form Responses 1'!A:ZZ". | `lib/google.js`: plain-language messages for each case (see §5). Studio switches to "not signed in" once Google rejects the saved login. | **PASS** (Server + App) |
| F5 | **Medium** | **Edits could be lost when two overlays saved at the same moment.** The server read the save file before the request finished arriving, so one save could overwrite the other (in the test, overlay B's new title was lost). | `server.js`: read the save file only after the whole request has arrived. | **PASS** (Server): both titles kept; 30 rapid saves keep the last one |
| F6 | Low | **Keyboard focus was lost after "Cancel"** in the delete dialog opened from a tile's ⋯ menu: focus went to the page body. | `public/feedback.js`: focus returns to the ⋯ button. | **PASS** (App) |
| F7 | Low | **The results payload grew with the number of distinct answers:** 414 KB every 4 s with 10,000 different answers. | `server.js`: send the top 50 unexpected answers plus a count. `public/app.js` shows the count. | **PASS** (Server): 36.9 KB; Studio's "new choices" hint still shows the full count |
| F8 | Low | **A portrait file that can't load showed a broken-image icon** on the broadcast. | `public/overlay.js`: falls back to the choice's initial letter. | **PASS** (App): file removed, so the card shows "Z" (`float-missing-image.png`) |
| F9 | Medium | **Google read quota:** each extra Sheet added about 8 reads a minute. Six Sheets would be about 48 a minute (estimated from the per-Sheet rate, not measured before the fix), close to Google's per-user limit of 60 a minute. | `server.js`: when several Sheets are live, the refresh interval stretches so the total stays near 40 a minute. | **PASS** (Server): 1, 3 and 6 Sheets gave 8, 24 and 30 reads a minute |
| F10 | Medium | **Failed Google reads weren't backed off.** During a 60 s outage in the soak, read attempts rose from about 19 to **48 a minute**, because every overlay retried on its own. That's harmless offline, but during a real Google rate limit it would push the quota harder instead of easing off. | `server.js`: overlays on the same tab share one remembered failure until the next attempt is due. Network errors and timeouts retry on the normal 4.5 s refresh window. Errors returned by Google back off 5 s → 10 s → 20 s → 30 s. A rate limit (429) waits 30 s. A click in Studio (scan, choose tab) may retry early, except during a rate limit. A fresh Google login clears all remembered failures. | **PASS** (Server, 6 overlays on one Sheet, 60 s per case): attempts per minute were 8 with no internet, 4 for Google 500 errors and 2 for a rate limit, against 13 when healthy. **PASS** (App, 0.2.5, five windows plus OBS client): 20 attempts in the outage minute (was 48), with 19 normal |

- **Kept the same:** vote counting, matching rules, file format, the OBS URL and every existing feature. The project's own test suite (`node --test`) passes **36/36**. The QA vote-correctness suite passes **16/16**.
- **Version:** bumped to 0.2.4, then to 0.2.5 after F10.
- **Backups:** the old release zip is kept at `qa/backup-original/Vote Stream Studio Desktop Windows 0.2.3 (before QA fixes).zip`, and the original source files are next to it.

---

## 3. Bugs and gaps NOT fixed (need a product decision)

| Severity | Issue | Details |
|---|---|---|
| Medium | **There's no way to remove a portrait** without deleting the whole choice. | You can upload or replace a portrait, but not clear it. (App) |
| Medium | **If Sheet columns are moved, the overlay silently counts the wrong column.** | Overlays remember the column *position*, not its header. If you insert a column in the Sheet, the overlay starts counting a different question without any warning. (Server) |
| Low | **Renaming a choice orphans its earlier votes.** | Renaming "Rook" to "Rook the Wanderer" turned the 465 existing "Rook" votes into a separate new entry, unless you add "Rook" as an alias. This is by design, but it's easy to trip over mid-stream. (App) |
| Low | **A damaged image is accepted.** | A PNG with a valid header but truncated data uploads as "Portrait added" and shows only its top strip. Text stays readable. (App) |
| Low | **The vote badge crowds the percentage** at Medium window size with 4-digit counts. | For example, "39.4%" touches "3863 votes" (`float-after-fix.png`). (App) |
| Low | **The ⋯ menu stays open** behind the delete dialog after pressing Esc. | Cosmetic. (App) |
| Low | **The tutorial's practice window cuts off** the 4th choice at 560×360 and shows a scrollbar. | (App) |
| Info | **Floating-window settings aren't remembered.** | Reopening an overlay gives Medium, unpinned, at the default position. (App) |
| Info | **Duplicating an overlay isn't offered** anywhere in the UI. | (App) |
| Info | **The "port in use" dialog title is just "Error"**, though its text is clear. | (App) |
| Info | **During an outage the error text appears in the overlay footer**, which viewers can see on stream. | Example: "Can't reach Google. Check this computer's internet connection…" |

---

## 4. Test results by area

### Vote counting correctness — 16/16 PASS (Unit), rechecked live (App)
Each case was compared with a separate counter written for this QA, which re-reads the raw rows:

- Totals were correct for 0, 1, 100, 1,000, 10,000, 50,000 and 200,000 rows, with **no truncation** beyond 10,000.
- Blanks are excluded from the denominator.
- Aliases count once, with no double counting.
- Case, spacing and Unicode variants merge into one choice.
- Ties keep the configured order, and every tied leader gets the crown.
- Zero-vote choices stay visible.
- Choice ids stay stable across refreshes.
- Several question columns work.
- **CSV edge cases** were handled correctly: quoted commas, escaped quotes, newlines inside cells, emoji, Chinese/Japanese/Korean text, `=HYPERLINK(...)` and `<img onerror>` are all shown as plain text.
- **Live check:** at the end of the soak, the on-screen total matched the independent count of the fake Sheet exactly (§7).

**Counting time:**

| Rows | Time |
|---|---|
| 10,000 | 3.5 ms |
| 50,000 | 13 ms |
| 200,000 | 48 ms |
| 10,000 rows with 10,000 *different* answers | 18 ms |

### Large Sheets — Server, fake Google, after fixes

| Rows | Tab download | Scan | First results | Results sent to each overlay |
|---|---|---|---|---|
| 0 | — | 6 ms | 5 ms | 1.2 KB |
| 1,000 | — | 6 ms | 3 ms | 3.9 KB |
| **10,000** | **674 KB** | **27 ms** | **6 ms** | **4.1 KB** |
| 50,000 | 3.4 MB | 101 ms | 25 ms | 4.1 KB |
| 10,000 rows, 10,000 distinct answers | 803 KB | 27 ms | 17 ms | 36.9 KB (was 414 KB) |
| 10,000 rows, 600 choices | — | 27 ms | 9 ms | 36 KB (was 55 KB) |

**CSV import:**

| CSV rows | Result |
|---|---|
| 10,000 | Imports; save file is 1 MB |
| 20,000 | Imports; save file is 3 MB, and the Studio data request takes 14 ms |
| 50,000 | Refused with "CSV is too large" (the limit is 2 million characters) |

**Server memory:** 51–126 MB.

### Request load — Server, fake Google

**Overlays on the same 10,000-row Sheet, 60 s each:**

| Overlays | Before fix: Google reads/min | After fix: Google reads/min | After fix: MB/min |
|---|---|---|---|
| 1 | 8 | 8 | 5.1 |
| 3 | 16 | 8 | 5.1 |
| 6 | 17 | 8 | 5.1 |

**Different Sheets at once (after fix):**

| Live Sheets | Reads/min |
|---|---|
| 1 | 8 |
| 3 | 24 |
| 6 | 30 |

**Google answering slowly, 3 overlays:**

| Latency | Before fix | After fix |
|---|---|---|
| 6 s | 3 overlapping downloads | 1 download |
| 12 s | 3 overlapping downloads | 1 download |

In both cases the results arrive once Google answers.

### Studio UI — packaged .exe (App)

**Tutorial — 17/17 PASS**
- Starts automatically on launch; Back is disabled on step 1.
- Back and Next work; all 14 steps are reachable.
- Click-anywhere advances, Esc skips, and the Skip button skips.
- The practice floating window opens on step 11 and closes on step 12.
- The Ube theme preview and the real workspace are restored afterwards; practice wrote nothing to disk.
- "Don't show today" stores the date without advancing the tour, and the tour stays hidden after a restart.

**Connect — PASS**
- A Forms link and an unknown Sheet are rejected with messages.
- The 10,000-row Sheet connects.
- The tricky CSV imports.
- A source that overlays use can't be removed ("Delete overlays using this source first"); an unused one can.

**Create — PASS**
- A new overlay scans in 128 ms, picks question 1 and seeds 19 choices (case/space variants merged).
- The preview shows results.
- Changing the tab or question rescans.
- Bulk paste skips duplicates.

**Edit — PASS, except "remove portrait" (no control exists)**
- Fast typing autosaves the final text.
- Aliases match the independent count.
- Colors save.
- **Portraits:**
  - Accepted: square, wide, tall, WebP and 4 MB images; replacing a portrait works.
  - Refused with a message, keeping the old portrait: images over 5 MB, BMP, SVG, and a text file renamed `.png`.

**Design — 17/17 PASS**
- Bars and cards; leader background; leader enlargement on and off.
- Container and font colors; all 5 display toggles; 3 presets; reset.
- Section links; Copy OBS URL (clipboard checked).

**Dashboard — PASS (focus after Cancel FAIL → fixed, now PASS)**
- Each tile opens its own editor, and Enter on a tile does too; opening without editing changes nothing.
- The ⋯ menu opens; Esc and an outside click close it.
- The menu's Edit opens that overlay.
- The delete dialog is modal with Cancel focused; Cancel and Esc keep the overlay; Delete removes it from the screen and from disk.
- The editor's trash button returns focus after Cancel.

**Switching overlays while saving — 3/3 PASS**
- A pending save stays with the overlay it belongs to and isn't copied into the next one.
- Rapid edits followed by leaving the editor save the final state.

**Themes — PASS**
- Dark, Ube and Café each change Studio (screenshots `qa/results/shots/theme-*.png`).
- Broadcast colors are identical under all three themes.
- The theme choice persists.

**Window size — PASS**
- Studio can't be made smaller than **940×680**.
- At that size nothing is cut off horizontally.
- At 1920 px wide there's no horizontal scrolling.

**Closing and reopening — PASS**
- An edit made 0.1 s before clicking the window's X was saved.
- Force-killing the app right after an edit left the save file intact and readable (no leftover temp files).
- After reopening, overlays, theme and titles were all there.

**Second copy and busy port — PASS**
- Opening the app again with the same profile exits within 2 s and brings the running Studio forward.
- A second app on an occupied port shows "Port 3297 is already in use. Close the older…" instead of crashing.

### Floating overlay windows — packaged .exe

**23/23 PASS (App, on both 0.2.3 and 0.2.4):**
- **Opening:** a window opens at Medium 1000×800, unpinned, with a transparent background. Opening an already-open overlay focuses it rather than duplicating it.
- **Pin:** sets Windows' real "always on top" flag. A pinned overlay stays above the focused Studio window; an unpinned one goes behind it.
- **Size:** Size cycles Medium → Wide 1280×720 → Small 720×600 → Medium, and pin survives each change. Pinning after a resize works.
- **Click-through and recovery:** click-through really lets clicks pass to the window behind (checked with Windows hit-testing) and hides the toolbar. **Ctrl+Alt+O** turns it off and shows Studio.
- **Window manager dialog:** pin, size and click-through work from Studio's window list.
- **Minimize, close, reopen:** after a Windows minimize, Show restores the window. Close closes it, and reopening gives a fresh window.

**With the real mouse (Mouse):**
- Studio button: **PASS**. The earlier failure came from synthetic input; a real click brings Studio forward.
- Dragging by the title area: **PASS**. The window moved from 460,116 to 410,160.

**Environment limitation:** while the screen-control tool was active, Pin briefly failed to take effect, both by mouse and by script. Pin worked again the moment screen control was released, on the same window, with no other change. It never failed in 9 scripted repeat scenarios: after resize, click-through, Ctrl+Alt+O, minimize/restore, and pin while minimized. I'm treating it as caused by the test tool, not the app, but it is the one window behavior I couldn't confirm with the real mouse.

**Damaged and missing images (App):**
- A truncated PNG shows a partial image; the text isn't affected.
- A missing image file falls back to the initial letter (after the fix).

---

## 5. Failure and recovery (Server; the outage also in App during the soak)

| Situation | What the user now sees (0.2.5) | When it recovers (0.2.5, measured) |
|---|---|---|
| Internet drops | Overlays keep the last numbers and show "● CONNECTION ISSUE". Studio shows "Can't reach Google. Check this computer's internet connection…" | About 4.5 s after the connection returns (Server); 6.7–9.5 s on screen (App) |
| Google doesn't answer | After 15 s: "Google Sheets took too long to answer. Retrying automatically." | 4.5 s after Google answers again |
| Google server error (500) | "Google Sheets is having a temporary problem. Retrying automatically." | 5 s after a short error; up to about 30 s after a long one (back-off) |
| Rate limit (429) | "Google is limiting how often Sheets can be read right now…" | 30 s (deliberate wait) |
| Access token rejected (401) | "Google sign-in needs to be renewed. Retrying…" The token is refreshed. | 5.5 s |
| Login revoked or expired (refresh refused) | "Google sign-in expired or was removed. Choose Reconnect Google in Studio." Studio shows signed out. | After you reconnect. Overlays are **not** recreated. |
| Lost access to the Sheet (403) | "This Google account can't open that Sheet. Check the Sheet's sharing settings…" | Once access is restored |
| Sheet deleted (404) | "This Google Sheet was not found…" Overlays keep retrying instead of treating it as "overlay deleted". | Once the Sheet is back |
| Response tab renamed | "The response tab "Form Responses 1" wasn't found… choose the tab again." | After choosing the tab in Studio |
| Columns moved | **No warning**: counts whatever is now in that column position (not fixed; §3) | — |
| Not a link / Forms link | "Invalid URL" / "Paste a Google Sheets URL" | — |
| Image fails to load | Initial-letter fallback | — |
| App closed or killed during autosave | Edit saved; file intact | — |
| Second copy / port busy | Focuses the running copy / clear dialog | — |
| Security probes | Foreign web page origin refused (400); wrong Host header refused (403); path traversal refused (400); SVG uploads refused | — |

---

## 6. The earlier crash (0x80000003 / STATUS_BREAKPOINT)

- **What happened:** the old logs (`.desktop-test/dev-crash.log`, `phase3/electron-error.log`, `phase4-verification/recheck-error.log`, `temp-error.log`) show this line:

  > `FATAL: install_dir_access.cc:52 Sandboxed processes cannot read <dir>: its ACL has an entry for an AppContainer package SID but none for ALL APPLICATION PACKAGES`

  Electron hits that check while **starting up**, before any window exists, and stops with a breakpoint exception, which is what 0x80000003 is. So it was a **startup** failure, not an interaction failure.
- **Cause:** the folder permissions that Codex's restricted sandbox had added to the app folder.
- **Now:** the app folder and `node_modules/electron/dist` no longer carry AppContainer entries. The packaged `.exe` and the development build both started normally, repeatedly in a normal desktop session, including force-kills and restarts.
- **What I did not do:** no permissions were changed, the sandbox wasn't disabled, and no exceptions were suppressed.
- **Not reproduced:** I didn't re-run the app inside a Codex-style restricted launch, so whether it still crashes *there* is untested. The log evidence says it would if that sandbox adds the same folder permissions again.

---

## 7. Soak test — 30 minutes, packaged .exe (App)

**Setup**
- Rebuilt 0.2.4 `.exe` in QA profile `app2`.
- **5 floating overlay windows** open at once:
  - one visible on top;
  - three covered by it (a second question on the same Sheet, a second 10,000-row Sheet, a CSV overlay);
  - one **minimized** (a duplicate of the visible overlay).
- Studio was on the dashboard, with its previews polling too.
- An **OBS-style client** polled the visible overlay's results every 4 s.
- **New votes:** 3 were added to the fake Sheet every 30 s (180 in total).
- **Outage:** the network was cut for 60 s at minute 18.

Raw data: `qa/results/soak.jsonl` (120 samples, one every 15 s).

| Measure | Start | 10 min | 20 min | 30 min |
|---|---|---|---|---|
| App private memory (all 9 processes) | 328 MB | 384 MB | 382 MB | 409 MB |
| Working set (all processes) | 1,050 MB | 1,077 MB | 1,052 MB | 1,082 MB |
| Main process (includes the local server) | 163 MB | 199 MB | 185 MB | 211 MB |
| Each overlay page's JavaScript memory | 1.3–1.6 MB | | | 1.3–2.4 MB |
| Handles | 3,927 | 3,980 | 4,012 | 4,013 |

- **CPU:** 0.11% on average, 0.24% at most, for all processes together.
- **Responsiveness:** Studio answered in 0–5 ms throughout, and the data request took 1–6 ms. Neither got slower over time.
- **New votes:** all 60 batches appeared in both the visible and the minimized window, with none missed. The visible window took 0.7–8.1 s (4.6 s on average); the minimized one took 0.5–8.0 s (4.0 s on average). Hidden and minimized windows keep updating.
- **Correct at the end:** the on-screen total was **9,987**, exactly matching the independent count of the Sheet. That is 9,807 starting votes plus 180 added.
- **Google:** 16–20 reads per minute for two live Sheets (5 overlays), about 12 MB a minute downloaded, never more than one request at a time, and no extra sign-in calls.
- **Outage:**
  - Every live overlay showed "● CONNECTION ISSUE" and **kept its last numbers**; the CSV overlay was unaffected.
  - Studio showed "Can't reach Google…".
  - When the network returned, the overlays went back to LIVE in **2.2 s, 3.0 s, 4.0 s and 5.5 s**, with nothing recreated.
  - The OBS client saw 14 errors during the outage and none otherwise.
- **Stability:** no crash, freeze or lost window. All 5 windows were open and the app was running at the end.

**Two caveats:**

- **Memory crept up.** Private memory rose about **80 MB in 30 minutes**, but not steadily: it fell at 15 minutes and rose again. The overlay pages themselves stayed flat, so the growth is in the main process or Chromium's own caches. 30 minutes is too short to tell whether it levels off. If it kept the same rate, a 4-hour stream would add roughly 600 MB. That is acceptable on most PCs, but it is an extrapolation, not a measurement.
- **Retries piled up during the outage.** Google read attempts rose from about 19 to **48 a minute**, because every overlay retried separately. **Fixed in 0.2.5 (F10).** A rerun of the same five-window setup on the 0.2.5 `.exe` (5 minutes, `qa/results/outage-v0.2.5.jsonl`):
  - **Attempts:** 20 in the outage minute, against 19 normally.
  - **Recovery:** overlays were LIVE again after 6.7, 7.7, 8.5 and 9.5 s, a few seconds slower than 0.2.4's 2.2–5.5 s, because retries are now spaced out.
  - **Accuracy:** the final total of 10,030 matched the independent count. All 5 windows were still open.

  The 30-minute figures above are from 0.2.4. The F10 change touches only failed reads, so healthy-running numbers are unaffected (19 reads a minute in both runs).

---

## 8. Not tested

- **Real Google Sheets.** No live request was made, to keep your Google connection and quota untouched. The Sheets and sign-in behavior was imitated from Google's documented API formats. Real-world network latency, Google's real error wording and the real quota limits are therefore unverified. A good final check: one real overlay on a small test Sheet for 10 minutes.
- **Two F10 details:** clearing remembered failures after a fresh Google login, and a Studio click retrying early, were checked by reading the code only. The full Google sign-in flow wasn't run end to end.
- **Real OBS.** OBS was emulated by a client polling the same results endpoint every 4 s. The page's rendering inside OBS's own browser wasn't checked.
- **Pin with the real mouse** (environment limitation, §4).
- **Multi-monitor and display scaling other than 100%.**
- **More than 30 minutes** of continuous running, a sleep/hibernate cycle, and a Windows account without admin rights.
- **A Codex-style restricted launch** (§6).
- **Live Google Sheets over 50,000 rows** (counting was tested to 200,000 rows offline).

---

## 9. Plain-language Q&A

**What happens with 10,000 response rows?**
It works and stays fast. Counting 10,000 rows takes about 3–6 ms, and the overlay gets a 4 KB summary. The catch is that every refresh downloads the *whole* response tab from Google, about 0.67 MB for 10,000 rows (3.4 MB for 50,000). The app does this at most once every few seconds per Sheet tab, so it means about 5 MB a minute per live Sheet. Counting was also checked with 50,000 and 200,000 rows offline, with no truncation. "10,000 rows" and "10,000 different answers" aren't the same thing: 10,000 *different* answers still count correctly in 18 ms, and the overlay shows your choices plus the top extra answers.

**How many overlays were tested simultaneously?**
In the packaged app: **5 floating overlay windows** at once (visible, covered and minimized), plus Studio's previews and an OBS-style client, for 30 minutes. On the server alone: 6 overlays polling one Sheet, and 6 overlays on 6 different Sheets.

**Does opening more overlays increase Google API requests?**
- **Overlays on the same Sheet tab:** no, not since the fix. 1, 3 or 6 overlays all cause about 8 Google reads a minute, because they share one download. Before the fix, 6 overlays caused 17 a minute, with duplicate downloads when Google was slow.
- **Overlays on different Sheets:** yes, but now capped. 3 Sheets cause 24 reads a minute and 6 cause 30, staying under Google's 60-per-minute-per-user limit.
- **While Google is failing:** retries are now shared and spaced out (since 0.2.5). There were 20 attempts in the outage minute (48 before the fix), 4 a minute during Google server errors and 2 a minute under a rate limit.

**What happens when the connection drops?**
The overlays keep showing the last results with "● CONNECTION ISSUE" and never go blank. Studio says "Can't reach Google. Check this computer's internet connection…". Within about 7–10 seconds of the connection returning (measured on 0.2.5), everything is live again by itself, with no need to reopen or recreate overlays. A Google request that hangs now gives up after 15 s and retries, instead of freezing the overlay. An expired login gets a clear "Reconnect Google" message.

**Can the app run for a full livestream without slowing down?**
For the **30 minutes measured**: yes. CPU was about 0.1%, Studio stayed instant (under 6 ms), updates kept arriving within 1–8 seconds, and the final count was exactly right. Memory crept up by about 80 MB in that time, unevenly. I can't promise a multi-hour stream from a 30-minute test. If the growth continued at the same rate, a 4-hour stream would add about 600 MB, which most PCs can absorb. A 3–4 hour soak would settle it.

**What limits remain, and what was not verified?**
- **Limits:**
  - The whole tab is re-downloaded on every refresh, so very large tabs (50,000+ rows) cost several MB each time.
  - CSV imports stop at about 45,000 rows (2 million characters).
  - Results update every 4–8 seconds, not instantly.
  - Moving Sheet columns silently changes what an overlay counts.
  - Portraits can't be removed individually.
  - After a Google rate limit the app deliberately waits 30 s before trying again, and after long Google server errors up to about 30 s.
- **Not verified:**
  - Real Google Sheets (everything used a faithful local imitation, to protect your account and quota).
  - Real OBS.
  - Pin with the physical mouse (environment limitation).
  - Multiple monitors or display scaling.
  - Runs longer than 30 minutes.
  - The old restricted Codex launch.

---

## Files

- **Test harness:** `qa/harness/` — fake Google, proxy, launcher, DevTools driver, window inspector.
- **Tests:** `qa/tests/`.
- **Raw results:** `qa/results/` (JSON and JSONL); screenshots in `qa/results/shots/`.
- **Changed source files:** `lib/google.js`, `server.js`, `public/overlay.css`, `public/overlay.js`, `public/feedback.js`, `public/app.js`, and `package.json` (version). Originals are in `qa/backup-original/`.
- **To remove all QA data:** delete the `qa/` folder (note that it contains the backups). It isn't included in the packaged app (0 QA files inside `app.asar`).
