# Automatic "Places taken" from Square

`square-sync.gs` is a Google Apps Script. Every 10 minutes it asks Square which
5-a-side places have been paid for and fills in **Places taken** on the
**5-a-side** tab of the website spreadsheet. The website then shows the right
number of places left and switches the button to **Full** by itself.

It only ever writes numbers and a short status to the sheet. Buyers' names and
emails stay in Square, because the spreadsheet can be read by anyone with the link.

## How each game is matched

On the 5-a-side tab, each game row has a **Square item name**. The script counts
paid Square orders whose item has exactly that name (capital letters and extra
spaces don't matter), bought up to the end of the game's day.

- Give every game its own name in Square, with the date in it, e.g. `5-a-side 5 Dec`.
- When you make the game's payment link in Square, the name you give it is the
  item name. Copy it into **Square item name**.
- **Other bookings**: places taken some other way (cash, free places). They're
  added on top of the Square count.
- **Square check** shows when it last ran and how many were paid through Square,
  or what went wrong.
- Refunds: a fully refunded order stops counting at the next check.

## Setup (about 10 minutes, once)

Do this signed in to Google as **rainbowspireites@gmail.com**.

### 1. Get a Square access token
1. Go to <https://developer.squareup.com/apps> and sign in with the group's Square login.
2. Click **+** (Create an application) and call it `Rainbow Spireites website`.
3. Open it, go to **Credentials**, switch to **Production** at the top, and copy the
   **Production access token**.

Treat the token like a password: it gives full access to the Square account.
Only paste it into the Script properties in step 2. Never put it in the spreadsheet
or the website, or send it by email or chat. If it ever leaks, go back to
**Credentials** and replace it.

### 2. Create the script
1. Go to <https://script.google.com> and click **New project**. Rename it
   `Rainbow Spireites Square sync`.
2. Delete what's in the editor and paste in everything from `square-sync.gs`. Click **Save**.
3. Click **Project Settings** (cog icon), scroll to **Script properties**, then
   **Add script property**: Property `SQUARE_TOKEN`, Value = the token. **Save**.

### 3. Turn it on
1. Back in the **Editor**, choose `setup` in the function menu at the top and click **Run**.
2. Google asks for permission. Click through **Review permissions**, choose
   rainbowspireites@gmail.com. Google shows "Google hasn't verified this app"
   because it's your own script: click **Advanced**, then
   **Go to Rainbow Spireites Square sync**, then **Allow**.
3. Check the **Square check** column on the 5-a-side tab. Each game with a
   Square item name should say "… paid through Square · checked …".

From then on it runs every 10 minutes by itself. To stop it, run `stopSync`.

## Keeping it secure

- Create the script as its own project at script.google.com, **not** from the
  spreadsheet's Extensions menu. Anyone can copy the public spreadsheet, and a
  script attached to it would be copied too.
- Only the people who run the group's Google account can open the script or its
  Script properties. Don't share the script project with anyone else.
- The script only sends the token to Square (`connect.squareup.com`), only reads
  orders, and only writes numbers and a status to the sheet.
- If someone leaves the committee or the token may have been seen, replace it in
  Square (**Credentials**), then update `SQUARE_TOKEN` in Script properties.
- Turn on 2-Step Verification for the Google account and the Square account.

## Test it with a real payment

Make a cheap test game row (e.g. item name `Test game`, price £1), create a £1
Square payment link with that name, pay it with your own card, wait up to 10
minutes and check **Places taken** goes up to 1. Then refund it in Square,
wait again, and check it goes back to 0. Delete the row afterwards.
