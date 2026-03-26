# MSTR mNAV Watch

This Apps Script project watches Strategy's official data for `MSTR` and sends alerts (email + optional webhook) using two valuation lenses:

- `official mNAV = Enterprise Value / Bitcoin NAV`
- `residual mNAV = Equity Market Cap / (Bitcoin NAV + USD reserve - debt - preferred)`

Google Sheets is used as the lightweight control panel:

- `Config` sheet : edit thresholds, alert channels, and trigger cadence
- `Status` sheet : latest official/residual values and current action
- `Alert_Log` sheet : append-only reminder history

## Local sync

This workspace is already bound to Apps Script through `clasp`.

```bash
cd /Users/xujinsong/VSCode/SynologyDrive/GAS/mstr-mnav-watch
clasp push
clasp open-script
```

## Main functions

- `bootstrapProject()` : binds the pre-created Google Sheet on first run and creates the control tabs
- `createMonitorSheet()` : creates the Google Sheets control panel and binds it to the script
- `bindMonitorSheet(spreadsheetId)` : binds an existing sheet as the control panel
- `openMonitorSheet()` : returns the bound sheet URL
- `monitorMstrMnav()` : intraday watcher, intended for the periodic trigger
- `sendDailySummary()` : forced daily email summary
- `runNow()` : manual check and immediate email
- `installTriggers()` : installs the watcher and daily summary triggers using sheet config values
- `clearTriggers()` : removes project triggers
- `setAlertEmail(email)` : overrides the destination email and writes it into `Config`
- `setWebhookUrl(url)` : stores webhook URL and enables webhook notifications in `Config`
- `sendTestAlert()` : sends a test message right away
- `showStatus()` : returns the latest snapshot, config, and trigger list

## Suggested first-run flow

This project already has a pre-created control sheet bound by default:

- [MSTR mNAV Watch Console](https://docs.google.com/spreadsheets/d/1hFqEAdfXunA-B1Px1gJaQ3VfOP7f1DN_Gyv1ZbV5IQM/edit?usp=drivesdk)

Run this once inside the Apps Script editor to initialize the tabs and persist the binding:

```javascript
bootstrapProject()
```

Then finish setup with:

```javascript
installTriggers()
runNow()
```

If you want a different destination email, either edit `ALERT_EMAIL` in the `Config` sheet or run:

```javascript
setAlertEmail('your-email@example.com')
```

For mobile push, set `WEBHOOK_URL` + `WEBHOOK_ENABLED=true` in `Config`, or run:

```javascript
setWebhookUrl('https://your-webhook-endpoint')
```

If `setAlertEmail()` is not called, the script falls back to the effective Apps Script user email when available.

After bootstrap, most tuning can be done directly in the sheet instead of editing code.
