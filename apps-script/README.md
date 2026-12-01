# Automatic "Places taken" from Square

`square-sync.gs` is a Google Apps Script. Every 10 minutes it asks Square which
inclusive football places have been paid for and fills in **Places taken** on the
**Inclusive football** tab of the website spreadsheet. The website then shows the right
number of places left and switches the button to **Full** by itself.

It only ever writes numbers and a short status to the sheet. Buyers' names and
emails stay in Square, because the spreadsheet can be read by anyone with the link.

## How each game is matched

On the Inclusive football tab, each game row has a **Square item name**. The script counts
paid Square orders whose item has exactly that name (capital letters and extra
spaces don't matter), bought up to the end of the game's day.

- Give every game its own name in Square, with the date in it, e.g. `Football 5 Dec`. Make each
  game an **item** in Square and create the payment link for that item (a plain
  "custom amount" link is just called "Custom Amount" and can't be matched).
- When you make the game's payment link in Square, the name you give it is the
  item name. Copy it into **Square item name**.
- **Other bookings**: places taken some other way (cash, free places). They're
  added on top of the Square count.
- **Square check** shows when it last ran and how many were paid through Square,
  or what went wrong.
- Refunds: a fully refunded order stops counting at the next check.

## Setup (about 15 minutes, once, on a computer or phone browser)

Do this signed in to Google as **rainbowspireites@gmail.com**. The script gets
**read-only** access to Square: it can see orders and your locations, and
nothing else. It can't take payments, give refunds, or touch payouts.

### 1. Create the script
1. Go to <https://script.google.com> and click **New project**. Rename it
   `Rainbow Spireites Square sync`.
2. Delete what's in the editor, paste in everything from `square-sync.gs`, and click **Save**.

### 2. Create a Square app (this is just a key holder, nothing public)
1. Go to <https://developer.squareup.com/apps> and sign in with the group's Square login.
2. Click **+** (Create an application) and call it `Rainbow Spireites website`.
3. Open it and switch to **Production** at the top.
4. On **Credentials**, copy the **Application ID** (starts `sq0idp-`).
5. On **OAuth**, copy the **Application secret** (starts `sq0csp-`).

### 3. Give the script the app's details
In the script, click **Project Settings** (cog icon), scroll to
**Script properties** and add two properties:

| Property | Value |
|---|---|
| `SQUARE_APP_ID` | the Application ID |
| `SQUARE_APP_SECRET` | the Application secret |

Click **Save script properties**.

### 4. Connect to Square (read-only)
1. Back in the **Editor**, choose `connectSquare` in the function menu at the top and click **Run**.
   Google asks for permission the first time: click **Review permissions**,
   choose rainbowspireites@gmail.com. It shows "Google hasn't verified this app"
   because it's your own script: click **Advanced**, then
   **Go to Rainbow Spireites Square sync**, then **Allow**.
2. The **Execution log** shows two things:
   - a **Redirect URL** (`https://script.google.com/macros/d/.../usercallback`).
     Paste it into the Square app's **OAuth** page under **Production Redirect URL**
     and click **Save**.
   - a **Square link**. Open it in the same browser (within an hour), sign in to
     Square, check the list only says it can read orders and your business
     details, and click **Allow**.
3. You should see "Square is connected with read-only access."

### 5. Turn it on
Choose `setup` in the function menu and click **Run**. Then check the
**Square check** column on the Inclusive football tab: each game with a Square item name
should say "… paid through Square · checked …".

From then on it runs every 10 minutes by itself, and renews its Square key on
its own (Square keys last 30 days).

- To pause it: run `stopSync`.
- To cut it off from Square completely: run `disconnectSquare`. Deleting the
  Square app at developer.squareup.com also cuts it off.

## Keeping it secure

- The script's Square access is read-only. It checks this when it connects and
  when you run `setup`: if Square ever gave it more (for example payments or
  refunds), it refuses to run.
- Create the script as its own project at script.google.com, **not** from the
  spreadsheet's Extensions menu. Anyone can copy the public spreadsheet, and a
  script attached to it would be copied too.
- The Application secret and Square's keys live only in the script's Script
  properties, which only the group's Google account can see. Never put them in
  the spreadsheet, the website, an email or a chat, and don't share the script
  project with anyone.
- If the secret might have been seen: in the Square app's **OAuth** page click
  **Replace secret**, update `SQUARE_APP_SECRET`, then run `connectSquare` and
  `setup` again.
- The script only talks to Square (`connect.squareup.com`), and only writes
  numbers and a status to the sheet.
- Turn on 2-Step Verification for the Google account and the Square account.

## Test it with a real payment

Make a cheap test game row (e.g. item name `Test game`, price £1), create a £1
Square payment link with that name, pay it with your own card, wait up to 10
minutes and check **Places taken** goes up to 1. Then refund it in Square,
wait again, and check it goes back to 0. Delete the row afterwards.
