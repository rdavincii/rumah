# Log meals from Photos (iPhone Shortcut)

iOS does not support the Web Share Target API for home screen apps, so Rumah cannot appear in the
share sheet by itself. Instead, a free Apple Shortcut called **Log to Rumah** sits in the share sheet
and sends the photo straight to the Apps Script web app. The meal then shows up in Food.

Apple only makes iCloud links (`icloud.com/shortcuts/...`) for Shortcuts built and shared from an
iPhone, Mac or iPad, so this repo can't ship a ready-made import link. Build it once with the
steps below (about three minutes). After that you can share it with the household from your own
iPhone (Share > Copy iCloud Link). Each person still pastes **their own** token.

## How it works

```
Photos > Share > Log to Rumah
  -> Get Images from Input -> Convert to JPEG -> Resize to 1024 px -> Base64 Encode
  -> Get Contents of URL: POST JSON { action: "shareMeal", token, image, time }
  -> Apps Script doPost (apps-script/Code.gs, shareMeal_)
       1. checks the token (only its SHA-256 hash is kept, in Script Properties SHARE_TOKENS)
       2. saves the photo in the "Rumah Photos" Drive folder
       3. guesses the meal with the usual photo AI route (Gemini Flash-Lite first, free backups after)
       4. appends a Meals row: meal type from the time, name, items, kcal and macros, photoUrl,
          source "shortcut", needsReview TRUE
       5. replies with one line, e.g. "Logged Nasi lemak, 640 kcal"
  -> Show Notification with that line
```

If the AI is busy or the photo isn't food, the photo is still saved as a meal to check
("Photo saved. ... open Rumah to add what you ate."). In Food these meals show a small
**From Shortcut, check it** label; open one and tap Save to clear it.

The token can only log meals for one person. It never reveals the household passcode, and AI keys
stay in Script Properties. Make a new token (or turn the Shortcut off) any time in
Settings > Log meals from Photos; the old token stops working at once.

## One-time setup

1. **Redeploy Code.gs.** Paste the new `apps-script/Code.gs` into the Apps Script editor, then
   Deploy > Manage deployments > edit > Version: **New version** > Deploy. The URL stays the same.
2. In Rumah: Settings > Personal > **Log meals from Photos** > **Make token**. Copy the token and
   the web app URL from that page.

## Build the Shortcut

1. Open **Shortcuts**, tap **+**, name it **Log to Rumah**.
2. Tap the info button (**Details**) and turn on **Show in Share Sheet**. Tap the blue input types
   at the top ("Receive ... from Share Sheet") and leave only **Images** on.
3. Add **Get Images from Input** (input: Shortcut Input).
4. Add **Convert Image** to **JPEG**.
5. Add **Resize Image**: width **1024**, height Auto Height.
6. Add **Base64 Encode** (the Encode action). Tap the arrow and set Line Breaks to **None**.
7. Add **Get Contents of URL**. Paste the web app URL (ends in `/exec`). Tap the arrow:
   - Method: **POST**
   - Request Body: **JSON**
   - Add four **Text** fields:

     | Key | Value |
     |---|---|
     | `action` | `shareMeal` |
     | `token` | your token |
     | `image` | the **Base64 Encoded** variable |
     | `time` | the **Current Date** variable; tap it, Date Format **ISO 8601**, turn on **Include ISO 8601 Time** |

8. Add **Show Notification** and put the **Contents of URL** variable in the body.
9. Try it: Photos > open a meal photo > Share > **Log to Rumah**. The first time, tap
   **Always Allow** when it asks to connect to `script.google.com`.

Tips

- Share one photo at a time. A run takes about 10 to 30 seconds.
- To use when the photo was taken instead of now, add **Get Details of Images** (Date Taken)
  after step 3 and use that variable for `time`.
- "Too large" error: Settings > Shortcuts > Advanced > **Allow Sharing Large Amounts of Data**.
- "Rumah did not accept this Shortcut": the token was changed. Copy the new one into step 7.

## Request and reply

```json
{ "action": "shareMeal", "token": "<32 chars>", "image": "<base64 JPEG>", "time": "2026-12-20T13:05:00+08:00" }
```

Optional: `mimeType` (default `image/jpeg`). The reply is `text/plain`, one line, always (errors
are friendly sentences too), so the Shortcut can show it as is.

Meal type uses the clock time in `time` (the phone's local time): before 11:00 Breakfast, before
16:00 Lunch, before 20:00 Snack, else Dinner. Without a usable time the Sheet's time zone is used.
