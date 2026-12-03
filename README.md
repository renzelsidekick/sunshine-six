# Sunshine Six · Studio Pilates Maroochydore

6 Weeks. 12 Classes. One Stronger You.

- **Participant app:** `/` (sign up, dashboard, missions, leaderboard, Week Won, profile)
- **Admin:** `/admin`. Log in with **maroochydore@studiopilates.com** and the team password (`ADMIN_PASSWORD` in Netlify). Extra admin emails can be added in Settings.
- **Participants** check every counted class on the **My Attendance** page.

## 1. Put it live on Netlify (one time)

The Netlify project `sunshine-six-maroochydore` already exists and the `ADMIN_PASSWORD` variable is set.

From this folder, run:

```
npm install
npx netlify deploy --prod --site 6dda0b33-de03-4024-980f-744d85bb7f5a
```

Then in Netlify, go to **Project configuration > Access & security > Visitor access** and turn off **team login protection**, so clients can open the sign-up page.

## 2. Connect the Google Sheet (one time, about 2 minutes)

In the admin, open **Settings > Google Sheet** and follow the steps:

1. Open the "sunshine six" Google Sheet, then **Extensions > Apps Script**.
2. Click **Copy the sync script** in the admin, paste it into Apps Script, then click **Save**.
3. Click **Deploy > New deployment > Web app**. Set Execute as **Me** and Who has access **Anyone**, then click **Deploy**.
   Then pick **authorizeEmail** in the function menu, click **Run**, and allow the email permission (needed for the welcome email).
4. Paste the Web app URL (ends in `/exec`) into the admin and click **Connect**.

The sheet then fills these tabs automatically: Summary, Participants (with last login, last app visit and login count), Weekly Progress, Attendance, Missions Submitted, Friend Leads, Leaderboard and Activity Log.

## Welcome email

Every new sign-up gets a welcome email straight away, from "Studio Pilates Maroochydore" with replies going to maroochydore@studiopilates.com. It sends through the same Google Apps Script, so it comes from the Google account that deployed the script. Edit the subject and message, preview it, send a test or switch it off in **Settings > Welcome email**. Emails that can't be sent yet are queued and retried every 10 minutes.

## 3. Before launch

- In **Settings**: check the booking link and the Instagram and Facebook links, and clear the preview date.
- Remove the demo data (Settings > Remove all demo data).
- Print the registration QR code from Settings for reception.

## Weekly routine

- **Monday:** upload last week's Mindbody attendance report (Mindbody Import), approve submissions, then generate scorecards and the Monday SMS.
- **Midweek:** send the "1 class so far" and "no classes yet" reminders from Scorecards.
