const CONFIG = Object.freeze({
  timezone: 'Asia/Shanghai',
  urls: {
    mstrKpis: 'https://api.strategy.com/btc/mstrKpiData',
    bitcoinKpis: 'https://api.strategy.com/btc/bitcoinKpis',
    bitTreasuriesStrategy: 'https://bitcointreasuries.net/public-companies/strategy',
    sharesPage: 'https://www.strategy.com/shares',
    mstrPage: 'https://www.strategy.com/',
    btcPage: 'https://www.strategy.com/btc',
    sharesUi: 'https://www.strategy.com/shares',
    debtUi: 'https://www.strategy.com/debt',
    purchasesUi: 'https://www.strategy.com/purchases',
  },
  sheetNames: {
    config: 'Config',
    status: 'Status',
    alertLog: 'Alert_Log',
  },
  stateKeys: {
    alertEmail: 'ALERT_EMAIL',
    webhookUrl: 'WEBHOOK_URL',
    lastSnapshot: 'LAST_SNAPSHOT',
    monitorSheetId: 'MONITOR_SHEET_ID',
  },
  bootstrap: {
    monitorSheetId: '1hFqEAdfXunA-B1Px1gJaQ3VfOP7f1DN_Gyv1ZbV5IQM',
  },
  defaults: {
    intradayHours: 2,
    dailySummaryHour: 6,
    thresholds: {
      official: {
        buy1: 1.2,
        buy2: 1.35,
        neutral: 1.6,
        trim1: 1.9,
        trim2: 2.1,
        extreme: 2.3,
      },
      residual: {
        buy1: 1.28,
        buy2: 1.49,
        neutral: 1.84,
        trim1: 2.25,
        trim2: 2.53,
      },
    },
    significantMove: {
      official: 0.05,
      residual: 0.05,
      dilutionGap: 0.03,
      liabilityGap: 0.03,
    },
    gapCaution: {
      dilution: 0.1,
      liability: 0.25,
    },
    webhook: {
      enabled: false,
      title: 'MSTR mNAV Watch',
      msgMaxLen: 180,
    },
  },
});

function monitorMstrMnav() {
  return monitorMstrMnav_({ forceNotify: false, dailySummary: false });
}

function sendDailySummary() {
  return monitorMstrMnav_({ forceNotify: true, dailySummary: true });
}

function runNow() {
  return monitorMstrMnav_({ forceNotify: true, dailySummary: false });
}

function bootstrapProject() {
  const spreadsheet = getMonitorSpreadsheet_();
  if (!spreadsheet) {
    throw new Error('No monitor sheet is configured.');
  }

  ensureMonitorSheetStructure_(spreadsheet);

  return {
    spreadsheetId: spreadsheet.getId(),
    url: spreadsheet.getUrl(),
    alertEmail: getRuntimeConfig_().alertEmail,
    triggers: listTriggerHandlers_(),
  };
}

function createMonitorSheet() {
  const spreadsheet = SpreadsheetApp.create('MSTR mNAV Watch Console');
  PropertiesService.getScriptProperties().setProperty(
    CONFIG.stateKeys.monitorSheetId,
    spreadsheet.getId()
  );

  ensureMonitorSheetStructure_(spreadsheet);

  return {
    spreadsheetId: spreadsheet.getId(),
    url: spreadsheet.getUrl(),
  };
}

function bindMonitorSheet(spreadsheetId) {
  if (!spreadsheetId) {
    throw new Error('Please pass a Spreadsheet ID to bindMonitorSheet(spreadsheetId).');
  }

  const spreadsheet = SpreadsheetApp.openById(String(spreadsheetId).trim());
  PropertiesService.getScriptProperties().setProperty(
    CONFIG.stateKeys.monitorSheetId,
    spreadsheet.getId()
  );

  ensureMonitorSheetStructure_(spreadsheet);

  return {
    spreadsheetId: spreadsheet.getId(),
    url: spreadsheet.getUrl(),
  };
}

function openMonitorSheet() {
  const spreadsheet = getMonitorSpreadsheet_();
  if (!spreadsheet) {
    return null;
  }

  return spreadsheet.getUrl();
}

function installTriggers() {
  const runtime = getRuntimeConfig_();
  clearTriggers();

  ScriptApp.newTrigger('monitorMstrMnav')
    .timeBased()
    .everyHours(runtime.intradayHours)
    .create();

  ScriptApp.newTrigger('sendDailySummary')
    .timeBased()
    .everyDays(1)
    .atHour(runtime.dailySummaryHour)
    .create();

  return listTriggerHandlers_();
}

function clearTriggers() {
  const handlers = ['monitorMstrMnav', 'sendDailySummary'];
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (handlers.indexOf(trigger.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  return listTriggerHandlers_();
}

function setAlertEmail(email) {
  if (!email || String(email).indexOf('@') === -1) {
    throw new Error('Please pass a valid email address to setAlertEmail(email).');
  }

  const normalizedEmail = String(email).trim();
  PropertiesService.getScriptProperties().setProperty(
    CONFIG.stateKeys.alertEmail,
    normalizedEmail
  );

  const spreadsheet = getMonitorSpreadsheet_();
  if (spreadsheet) {
    ensureMonitorSheetStructure_(spreadsheet);
    upsertConfigValue_(spreadsheet, 'ALERT_EMAIL', normalizedEmail);
  }

  return normalizedEmail;
}

function setWebhookUrl(url) {
  if (!url || !/^https?:\/\//i.test(String(url).trim())) {
    throw new Error('Please pass a valid webhook URL to setWebhookUrl(url).');
  }

  const normalizedUrl = String(url).trim();
  PropertiesService.getScriptProperties().setProperty(CONFIG.stateKeys.webhookUrl, normalizedUrl);

  const spreadsheet = getMonitorSpreadsheet_();
  if (spreadsheet) {
    ensureMonitorSheetStructure_(spreadsheet);
    upsertConfigValue_(spreadsheet, 'WEBHOOK_URL', normalizedUrl);
    upsertConfigValue_(spreadsheet, 'WEBHOOK_ENABLED', 'true');
  }

  return normalizedUrl;
}

function showStatus() {
  const runtime = getRuntimeConfig_();
  const snapshot = collectSnapshot_();
  const evaluation = evaluateSnapshot_(snapshot, runtime);
  const stored = getStoredState_();

  return {
    monitorSheetUrl: openMonitorSheet(),
    alertEmail: runtime.alertEmail,
    webhookEnabled: runtime.webhook.enabled,
    webhookUrl: runtime.webhook.url,
    intradayHours: runtime.intradayHours,
    dailySummaryHour: runtime.dailySummaryHour,
    latest: snapshot,
    evaluation: evaluation,
    previousTimestamp: stored ? stored.snapshot.checkedAt : null,
    triggers: listTriggerHandlers_(),
  };
}

function sendTestAlert() {
  const runtime = getRuntimeConfig_();
  const snapshot = collectSnapshot_();
  const evaluation = evaluateSnapshot_(snapshot, runtime);

  const channels = sendNotifications_(runtime, snapshot, evaluation, null, {
    reason: 'Manual test alert',
    dailySummary: false,
    specialAlert: false,
    advice: '',
  });

  appendAlertLog_(runtime, snapshot, evaluation, 'Manual test alert');

  return {
    sent: true,
    channels: channels,
    alertEmail: runtime.alertEmail,
    action: evaluation.action.code,
  };
}

function monitorMstrMnav_(options) {
  const runtime = getRuntimeConfig_();
  const snapshot = collectSnapshot_();
  const evaluation = evaluateSnapshot_(snapshot, runtime);
  const previous = getStoredState_();
  const decision = decideNotification_(snapshot, evaluation, previous, options, runtime);

  storeState_(snapshot, evaluation);
  syncStatusSheet_(runtime, snapshot, evaluation, decision, previous);

  if (decision.shouldNotify) {
    sendNotifications_(runtime, snapshot, evaluation, previous, {
      reason: decision.reason,
      dailySummary: Boolean(options.dailySummary),
      specialAlert: Boolean(decision.specialAlert),
      advice: decision.advice || '',
    });
    appendAlertLog_(runtime, snapshot, evaluation, decision.reason);
  }

  return {
    checkedAt: snapshot.checkedAt,
    officialMnav: snapshot.officialMnav,
    residualMnav: snapshot.residualMnav,
    action: evaluation.action.code,
    notified: decision.shouldNotify,
    reason: decision.reason,
    advice: decision.advice || '',
    specialAlert: Boolean(decision.specialAlert),
    monitorSheetUrl: runtime.monitorSheetUrl,
  };
}

function collectSnapshot_() {
  const mstrKpis = fetchJson_(CONFIG.urls.mstrKpis);
  const btcKpis = fetchJson_(CONFIG.urls.bitcoinKpis);
  const btMnav = fetchOptionalBitcoinTreasuriesMnav_();

  const mstr = Array.isArray(mstrKpis) ? mstrKpis[0] : mstrKpis;
  const btc = btcKpis && btcKpis.results ? btcKpis.results : btcKpis;

  const mstrPrice = parseNumber_(mstr.price);
  const marketCapM = parseNumber_(mstr.marketCap);
  const enterpriseValueM = parseNumber_(mstr.entVal);
  const debtM = parseNumber_(mstr.debt);
  const prefM = parseNumber_(mstr.pref);
  const btcNavM = parseNumber_(btc.btcNav);
  const usdReserveM = calculateUsdReserveMillions_(btc);
  const residualEquityValueM = btcNavM + usdReserveM - debtM - prefM;
  const impliedSharesK = calculateImpliedSharesK_(marketCapM, mstrPrice);
  const btMnavBasic = btMnav ? btMnav.mnavBasic : 0;
  const btMnavDiluted = btMnav ? btMnav.mnavDiluted : 0;
  const btMnavEv = btMnav ? btMnav.mnavEv : 0;
  const dilutionGap = Math.max(0, btMnavDiluted - btMnavBasic);
  const liabilityGap = Math.max(0, btMnavEv - btMnavDiluted);

  return {
    checkedAt: isoNow_(),
    mstrTimestamp: mstr.timeStampUtc || mstr.timeStamp || null,
    btcTimestamp: btc.msTimestamp ? new Date(Number(btc.msTimestamp)).toISOString() : null,
    sharesTimestamp: mstr.timeStampUtc || mstr.timeStamp || null,
    mstrPrice: mstrPrice,
    btcPrice: parseNumber_(btc.latestPrice),
    marketCapM: marketCapM,
    enterpriseValueM: enterpriseValueM,
    debtM: debtM,
    prefM: prefM,
    btcNavM: btcNavM,
    usdReserveM: usdReserveM,
    residualEquityValueM: residualEquityValueM,
    officialMnav: safeDivide_(enterpriseValueM, btcNavM),
    residualMnav: safeDivide_(marketCapM, residualEquityValueM),
    btMnavBasic: btMnavBasic,
    btMnavDiluted: btMnavDiluted,
    btMnavEv: btMnavEv,
    dilutionGap: dilutionGap,
    liabilityGap: liabilityGap,
    btcHoldings: parseNumber_(btc.btcHoldings),
    dilutedSharesK: impliedSharesK,
    basicSharesK: impliedSharesK,
    sharesSource: 'Implied from market cap / share price',
    annualDividendsUsd: parseNumber_(btc.totalAnnualDividends),
    usdMonthsOfDividends: parseNumber_(btc.usdMonthsOfDividends),
    btcYearsOfDividends: parseNumber_(btc.btcYearsOfDividends),
    mstrPage: CONFIG.urls.mstrPage,
    btcPage: CONFIG.urls.btcPage,
    sharesPage: CONFIG.urls.sharesUi,
    debtPage: CONFIG.urls.debtUi,
    purchasesPage: CONFIG.urls.purchasesUi,
    btMnavPage: CONFIG.urls.bitTreasuriesStrategy,
  };
}

function evaluateSnapshot_(snapshot, runtime) {
  const officialZone = classifyOfficialZone_(snapshot.officialMnav, runtime.thresholds.official);
  const residualZone = classifyResidualZone_(snapshot.residualMnav, runtime.thresholds.residual);
  const baseAction = chooseAction_(snapshot, runtime, officialZone, residualZone);
  const action = applyGapRiskOverlay_(baseAction, snapshot, runtime);

  return {
    official: {
      zone: officialZone,
      thresholdLabel: zoneLabel_(officialZone),
    },
    residual: {
      zone: residualZone,
      thresholdLabel: zoneLabel_(residualZone),
    },
    action: action,
  };
}

function applyGapRiskOverlay_(action, snapshot, runtime) {
  if (action.positionChangePct <= 0) {
    return action;
  }

  const caution = runtime.gapCaution;
  const stressed = snapshot.dilutionGap >= caution.dilution || snapshot.liabilityGap >= caution.liability;
  if (!stressed) {
    return action;
  }

  const halved = Math.round(action.positionChangePct * 50) / 100;
  return buildAction_(
    action.code + '_GAP_CAUTION',
    action.message + ' Gap stress is elevated, so execute half size (' + formatDecimal_(halved, 2) + '% max).',
    halved
  );
}

function decideNotification_(snapshot, evaluation, previous, options, runtime) {
  if (options.forceNotify) {
    return {
      shouldNotify: true,
      reason: options.dailySummary ? 'Scheduled daily summary' : 'Manual run',
      specialAlert: false,
      advice: '',
    };
  }

  if (!previous) {
    return { shouldNotify: true, reason: 'Initial baseline snapshot', specialAlert: false, advice: '' };
  }

  const prevSnapshot = previous.snapshot;
  const prevEval = previous.evaluation;

  if (evaluation.action.code !== prevEval.action.code) {
    return { shouldNotify: true, reason: 'Recommended action changed', specialAlert: false, advice: '' };
  }

  if (
    evaluation.official.zone !== prevEval.official.zone ||
    evaluation.residual.zone !== prevEval.residual.zone
  ) {
    return { shouldNotify: true, reason: 'A valuation zone changed', specialAlert: false, advice: '' };
  }

  const structureChanged = [
    ['BTC holdings', snapshot.btcHoldings, prevSnapshot.btcHoldings],
    ['Implied shares', snapshot.dilutedSharesK, prevSnapshot.dilutedSharesK],
    ['Debt', snapshot.debtM, prevSnapshot.debtM],
    ['Preferred', snapshot.prefM, prevSnapshot.prefM],
  ].find(function (item) {
    return !numbersEqual_(item[1], item[2]);
  });

  if (structureChanged) {
    return { shouldNotify: true, reason: structureChanged[0] + ' changed', specialAlert: false, advice: '' };
  }

  const wideningDilutionGap =
    snapshot.dilutionGap - prevSnapshot.dilutionGap >= runtime.significantMove.dilutionGap;
  const wideningLiabilityGap =
    snapshot.liabilityGap - prevSnapshot.liabilityGap >= runtime.significantMove.liabilityGap;

  if (wideningDilutionGap || wideningLiabilityGap) {
    return {
      shouldNotify: true,
      reason: 'SPECIAL: Gap widened sharply',
      specialAlert: true,
      advice: buildGapWidenAdvice_(evaluation),
    };
  }

  const officialMoved =
    Math.abs(snapshot.officialMnav - prevSnapshot.officialMnav) >= runtime.significantMove.official;
  const residualMoved =
    Math.abs(snapshot.residualMnav - prevSnapshot.residualMnav) >= runtime.significantMove.residual;

  if (officialMoved || residualMoved) {
    return { shouldNotify: true, reason: 'Valuation moved materially', specialAlert: false, advice: '' };
  }

  const dilutionGapMoved =
    Math.abs(snapshot.dilutionGap - prevSnapshot.dilutionGap) >= runtime.significantMove.dilutionGap;
  const liabilityGapMoved =
    Math.abs(snapshot.liabilityGap - prevSnapshot.liabilityGap) >= runtime.significantMove.liabilityGap;

  if (dilutionGapMoved || liabilityGapMoved) {
    return { shouldNotify: true, reason: 'Gap stress moved materially', specialAlert: false, advice: '' };
  }

  if (
    crossedAbove_(prevSnapshot.dilutionGap, snapshot.dilutionGap, runtime.gapCaution.dilution) ||
    crossedAbove_(prevSnapshot.liabilityGap, snapshot.liabilityGap, runtime.gapCaution.liability)
  ) {
    return { shouldNotify: true, reason: 'Gap stress crossed a caution threshold', specialAlert: false, advice: '' };
  }

  return { shouldNotify: false, reason: 'No meaningful change', specialAlert: false, advice: '' };
}

function buildGapWidenAdvice_(evaluation) {
  if (evaluation.action.positionChangePct > 0) {
    return 'Pause new adds for one cycle. If you still add, cap size at 50% of the current action.';
  }
  if (evaluation.action.positionChangePct < 0) {
    return 'Keep trim discipline but avoid one-shot exits. Spread trims across multiple checks.';
  }
  return 'Keep hold/stop-add posture until both gaps stabilize for at least one full cycle.';
}

function chooseAction_(snapshot, runtime, officialZone, residualZone) {
  const officialBuy = officialZone === 'buy1' || officialZone === 'buy2';
  const residualBuy = residualZone === 'buy1' || residualZone === 'buy2';
  const official = runtime.thresholds.official;
  const residual = runtime.thresholds.residual;

  if (snapshot.officialMnav <= official.buy1 && snapshot.residualMnav <= residual.buy1) {
    return buildAction_('BUY_25', 'Buy 25% of the max MSTR position.', 25);
  }

  if (snapshot.officialMnav <= official.buy2 && snapshot.residualMnav <= residual.buy2) {
    return buildAction_('BUY_15', 'Buy 15% of the max MSTR position.', 15);
  }

  if (officialBuy !== residualBuy) {
    return buildAction_(
      'BUY_HALF',
      'Only one valuation is in a buy zone. Keep it to a 7.5% starter add at most.',
      7.5
    );
  }

  if (snapshot.officialMnav <= official.neutral && snapshot.residualMnav <= residual.neutral) {
    return buildAction_(
      'HOLD_DCA_5',
      'Hold. If you still want to add, cap it at 5% of the max MSTR position.',
      5
    );
  }

  if (snapshot.officialMnav > official.extreme) {
    return buildAction_(
      'CORE_ONLY_3_4',
      'Keep only a 3% to 4% core MSTR position and avoid new adds.',
      -100
    );
  }

  if (snapshot.officialMnav > official.trim2 && snapshot.residualMnav > residual.trim2) {
    return buildAction_('TRIM_20_MORE', 'Trim another 20% of the max MSTR position.', -20);
  }

  if (snapshot.officialMnav > official.trim1 && snapshot.residualMnav > residual.trim1) {
    return buildAction_('TRIM_20', 'Trim 20% of the max MSTR position.', -20);
  }

  if (snapshot.officialMnav > official.neutral || snapshot.residualMnav > residual.neutral) {
    return buildAction_('STOP_ADD', 'Stop adding. Hold and wait for a better valuation.', 0);
  }

  return buildAction_('HOLD', 'No change.', 0);
}

function buildAction_(code, message, positionChangePct) {
  return {
    code: code,
    message: message,
    positionChangePct: positionChangePct,
  };
}

function classifyOfficialZone_(value, thresholds) {
  if (value <= thresholds.buy1) {
    return 'buy1';
  }
  if (value <= thresholds.buy2) {
    return 'buy2';
  }
  if (value <= thresholds.neutral) {
    return 'neutral';
  }
  if (value <= thresholds.trim1) {
    return 'stop_add';
  }
  if (value <= thresholds.trim2) {
    return 'trim1';
  }
  if (value <= thresholds.extreme) {
    return 'trim2';
  }
  return 'extreme';
}

function classifyResidualZone_(value, thresholds) {
  if (value <= thresholds.buy1) {
    return 'buy1';
  }
  if (value <= thresholds.buy2) {
    return 'buy2';
  }
  if (value <= thresholds.neutral) {
    return 'neutral';
  }
  if (value <= thresholds.trim1) {
    return 'stop_add';
  }
  if (value <= thresholds.trim2) {
    return 'trim1';
  }
  return 'trim2';
}

function zoneLabel_(zone) {
  const labels = {
    buy1: 'Buy Zone 1',
    buy2: 'Buy Zone 2',
    neutral: 'Neutral',
    stop_add: 'Stop Add',
    trim1: 'Trim Zone 1',
    trim2: 'Trim Zone 2',
    extreme: 'Extreme',
  };

  return labels[zone] || zone;
}

function sendNotifications_(runtime, snapshot, evaluation, previous, options) {
  const sentChannels = [];

  if (runtime.alertEmail) {
    sendEmailAlert_(runtime, snapshot, evaluation, previous, options);
    sentChannels.push('email');
  }

  if (runtime.webhook.enabled && runtime.webhook.url) {
    sendWebhookAlert_(runtime, snapshot, evaluation, previous, options);
    sentChannels.push('webhook');
  }

  if (!sentChannels.length) {
    throw new Error(
      'No notification channel is configured. Set ALERT_EMAIL and/or WEBHOOK_URL + WEBHOOK_ENABLED in Config.'
    );
  }

  return sentChannels;
}

function sendEmailAlert_(runtime, snapshot, evaluation, previous, options) {
  const email = runtime.alertEmail;
  if (!email) {
    throw new Error('No alert email is configured. Use setAlertEmail(email) or fill ALERT_EMAIL in the Config sheet.');
  }

  const subjectPrefix = options.dailySummary ? '[MSTR mNAV Daily]' : '[MSTR mNAV]';
  const specialPrefix = options.specialAlert ? '[GAP SPECIAL] ' : '';
  const subject =
    specialPrefix +
    subjectPrefix +
    ' ' +
    evaluation.action.code +
    ' | official ' +
    formatDecimal_(snapshot.officialMnav, 2) +
    ' | residual ' +
    formatDecimal_(snapshot.residualMnav, 2);

  MailApp.sendEmail({
    to: email,
    subject: subject,
    body: buildPlainTextEmail_(runtime, snapshot, evaluation, previous, options),
    htmlBody: buildHtmlEmail_(runtime, snapshot, evaluation, previous, options),
    name: 'MSTR mNAV Watch',
  });
}

function sendWebhookAlert_(runtime, snapshot, evaluation, previous, options) {
  const webhookUrl = runtime.webhook.url;
  if (!webhookUrl) {
    return;
  }

  const baseUrl = String(webhookUrl).trim().replace(/\/$/, '');
  const query = 'msgType=text';
  const fullUrl = baseUrl + (query ? '?' + query : '');
  const payload = {
    title: runtime.webhook.title || CONFIG.defaults.webhook.title,
    msg: buildCompactWebhookMessage_(runtime, snapshot, evaluation, previous, options),
  };

  const resp = UrlFetchApp.fetch(fullUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  const code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Webhook notification failed with status ' + code + '.');
  }
}

function buildCompactWebhookMessage_(runtime, snapshot, evaluation, previous, options) {
  const flag = options.specialAlert ? 'GAP!' : 'ALERT';
  const core =
    '[' +
    flag +
    '] ' +
    evaluation.action.code +
    ' O' +
    formatDecimal_(snapshot.officialMnav, 2) +
    ' R' +
    formatDecimal_(snapshot.residualMnav, 2) +
    ' DG' +
    formatDecimal_(snapshot.dilutionGap, 2) +
    ' LG' +
    formatDecimal_(snapshot.liabilityGap, 2);

  const reason = options.reason ? ' | ' + options.reason : '';
  const advice = options.specialAlert && options.advice ? ' | ' + options.advice : '';
  const text = core + reason + advice;
  return compactText_(text, runtime.webhook.msgMaxLen);
}

function compactText_(text, maxLen) {
  const limit = Math.max(60, Math.min(500, Number(maxLen || CONFIG.defaults.webhook.msgMaxLen)));
  const normalized = String(text).replace(/\s+/g, ' ').trim();
  if (normalized.length <= limit) {
    return normalized;
  }
  return normalized.slice(0, limit - 1) + '…';
}

function buildPlainTextEmail_(runtime, snapshot, evaluation, previous, options) {
  const lines = [];
  lines.push('Reason: ' + options.reason);
  if (options.specialAlert && options.advice) {
    lines.push('Special Advice: ' + options.advice);
  }
  lines.push('Checked at: ' + formatChinaTime_(snapshot.checkedAt));
  lines.push('');
  lines.push(
    'Official mNAV: ' +
      formatDecimal_(snapshot.officialMnav, 2) +
      ' (' +
      evaluation.official.thresholdLabel +
      ')'
  );
  lines.push(
    'Residual mNAV: ' +
      formatDecimal_(snapshot.residualMnav, 2) +
      ' (' +
      evaluation.residual.thresholdLabel +
      ')'
  );
  lines.push('BT mNAV Basic/Diluted/EV: ' + formatDecimal_(snapshot.btMnavBasic, 2) + ' / ' + formatDecimal_(snapshot.btMnavDiluted, 2) + ' / ' + formatDecimal_(snapshot.btMnavEv, 2));
  lines.push('Dilution Gap: ' + formatDecimal_(snapshot.dilutionGap, 2));
  lines.push('Liability Gap: ' + formatDecimal_(snapshot.liabilityGap, 2));
  lines.push('Action: ' + evaluation.action.code + ' - ' + evaluation.action.message);
  lines.push('');
  lines.push('MSTR price: $' + formatDecimal_(snapshot.mstrPrice, 2));
  lines.push('BTC price: $' + formatNumber_(snapshot.btcPrice, 0));
  lines.push('BTC holdings: ' + formatNumber_(snapshot.btcHoldings, 0) + ' BTC');
  lines.push('Implied shares: ' + formatNumber_(snapshot.dilutedSharesK, 0) + 'k');
  lines.push('BTC NAV: $' + formatNumber_(snapshot.btcNavM, 0) + 'M');
  lines.push('USD reserve: $' + formatNumber_(snapshot.usdReserveM, 0) + 'M');
  lines.push('Debt: $' + formatNumber_(snapshot.debtM, 0) + 'M');
  lines.push('Preferred: $' + formatNumber_(snapshot.prefM, 0) + 'M');
  lines.push('');

  if (previous) {
    lines.push('Previous official mNAV: ' + formatDecimal_(previous.snapshot.officialMnav, 2));
    lines.push('Previous residual mNAV: ' + formatDecimal_(previous.snapshot.residualMnav, 2));
    lines.push('');
  }

  if (runtime.monitorSheetUrl) {
    lines.push('Monitor sheet: ' + runtime.monitorSheetUrl);
    lines.push('');
  }

  lines.push('Sources:');
  lines.push(snapshot.mstrPage);
  lines.push(snapshot.btcPage);
  lines.push(snapshot.sharesPage);
  lines.push(snapshot.debtPage);
  lines.push(snapshot.purchasesPage);
  lines.push(snapshot.btMnavPage);

  return lines.join('\n');
}

function buildHtmlEmail_(runtime, snapshot, evaluation, previous, options) {
  const rows = [
    ['Reason', escapeHtml_(options.reason)],
    ['Special Alert', options.specialAlert ? 'YES' : 'NO'],
    ['Special Advice', escapeHtml_(options.advice || '')],
    ['Checked At', escapeHtml_(formatChinaTime_(snapshot.checkedAt))],
    [
      'Official mNAV',
      escapeHtml_(formatDecimal_(snapshot.officialMnav, 2) + ' (' + evaluation.official.thresholdLabel + ')'),
    ],
    [
      'Residual mNAV',
      escapeHtml_(formatDecimal_(snapshot.residualMnav, 2) + ' (' + evaluation.residual.thresholdLabel + ')'),
    ],
    ['BT mNAV Basic/Diluted/EV', escapeHtml_(formatDecimal_(snapshot.btMnavBasic, 2) + ' / ' + formatDecimal_(snapshot.btMnavDiluted, 2) + ' / ' + formatDecimal_(snapshot.btMnavEv, 2))],
    ['Dilution Gap', escapeHtml_(formatDecimal_(snapshot.dilutionGap, 2))],
    ['Liability Gap', escapeHtml_(formatDecimal_(snapshot.liabilityGap, 2))],
    ['Action', escapeHtml_(evaluation.action.code + ' - ' + evaluation.action.message)],
    ['MSTR Price', '$' + escapeHtml_(formatDecimal_(snapshot.mstrPrice, 2))],
    ['BTC Price', '$' + escapeHtml_(formatNumber_(snapshot.btcPrice, 0))],
    ['BTC Holdings', escapeHtml_(formatNumber_(snapshot.btcHoldings, 0) + ' BTC')],
    ['Implied Shares', escapeHtml_(formatNumber_(snapshot.dilutedSharesK, 0) + 'k')],
    ['BTC NAV', '$' + escapeHtml_(formatNumber_(snapshot.btcNavM, 0)) + 'M'],
    ['USD Reserve', '$' + escapeHtml_(formatNumber_(snapshot.usdReserveM, 0)) + 'M'],
    ['Debt', '$' + escapeHtml_(formatNumber_(snapshot.debtM, 0)) + 'M'],
    ['Preferred', '$' + escapeHtml_(formatNumber_(snapshot.prefM, 0)) + 'M'],
  ];

  if (previous) {
    rows.push(['Previous Official mNAV', escapeHtml_(formatDecimal_(previous.snapshot.officialMnav, 2))]);
    rows.push(['Previous Residual mNAV', escapeHtml_(formatDecimal_(previous.snapshot.residualMnav, 2))]);
  }

  if (runtime.monitorSheetUrl) {
    rows.push(['Monitor Sheet', '<a href="' + runtime.monitorSheetUrl + '">Open Sheet</a>']);
  }

  const tableRows = rows
    .map(function (row) {
      return (
        '<tr><td style="padding:6px 10px;border:1px solid #ddd;"><strong>' +
        row[0] +
        '</strong></td><td style="padding:6px 10px;border:1px solid #ddd;">' +
        row[1] +
        '</td></tr>'
      );
    })
    .join('');

  const links = [
    ['MSTR Metrics', snapshot.mstrPage],
    ['BTC Metrics', snapshot.btcPage],
    ['Shares', snapshot.sharesPage],
    ['Debt', snapshot.debtPage],
    ['Purchases', snapshot.purchasesPage],
    ['BitcoinTreasuries', snapshot.btMnavPage],
  ]
    .map(function (item) {
      return '<li><a href="' + item[1] + '">' + item[0] + '</a></li>';
    })
    .join('');

  return (
    '<div style="font-family:Arial,sans-serif;color:#111;">' +
    '<h2 style="margin-bottom:8px;">MSTR mNAV Watch</h2>' +
    '<table style="border-collapse:collapse;">' +
    tableRows +
    '</table>' +
    '<p style="margin-top:16px;">Official sources:</p>' +
    '<ul>' +
    links +
    '</ul>' +
    '</div>'
  );
}

function ensureMonitorSheetStructure_(spreadsheet) {
  const configSheet = getOrCreateSheet_(spreadsheet, CONFIG.sheetNames.config);
  const statusSheet = getOrCreateSheet_(spreadsheet, CONFIG.sheetNames.status);
  const alertLogSheet = getOrCreateSheet_(spreadsheet, CONFIG.sheetNames.alertLog);

  initializeConfigSheet_(configSheet);
  initializeStatusSheet_(statusSheet);
  initializeAlertLogSheet_(alertLogSheet);
}

function initializeConfigSheet_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 3).setValues([['key', 'value', 'description']]);
  }

  const existing = getConfigRows_(sheet);
  const rows = defaultConfigRows_();

  rows.forEach(function (row) {
    if (!existing[row[0]]) {
      sheet.appendRow(row);
    }
  });

  sheet.setFrozenRows(1);
  sheet.autoResizeColumns(1, 3);
}

function initializeStatusSheet_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 2).setValues([['metric', 'value']]);
    sheet.setFrozenRows(1);
  }
}

function initializeAlertLogSheet_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet
      .getRange(1, 1, 1, 9)
      .setValues([['timestamp', 'reason', 'action', 'official_mnav', 'residual_mnav', 'dilution_gap', 'liability_gap', 'btc_holdings', 'diluted_shares_k']]);
    sheet.setFrozenRows(1);
  }
}

function syncStatusSheet_(runtime, snapshot, evaluation, decision, previous) {
  const spreadsheet = getMonitorSpreadsheet_();
  if (!spreadsheet) {
    return;
  }

  ensureMonitorSheetStructure_(spreadsheet);

  const sheet = spreadsheet.getSheetByName(CONFIG.sheetNames.status);
  const rows = [
    ['metric', 'value'],
    ['checked_at', formatChinaTime_(snapshot.checkedAt)],
    ['reason', decision.reason],
    ['special_alert', decision.specialAlert ? 'YES' : 'NO'],
    ['advice', decision.advice || ''],
    ['action', evaluation.action.code],
    ['official_zone', evaluation.official.thresholdLabel],
    ['residual_zone', evaluation.residual.thresholdLabel],
    ['official_mnav', formatDecimal_(snapshot.officialMnav, 4)],
    ['residual_mnav', formatDecimal_(snapshot.residualMnav, 4)],
    ['bt_mnav_basic', formatDecimal_(snapshot.btMnavBasic, 4)],
    ['bt_mnav_diluted', formatDecimal_(snapshot.btMnavDiluted, 4)],
    ['bt_mnav_ev', formatDecimal_(snapshot.btMnavEv, 4)],
    ['dilution_gap', formatDecimal_(snapshot.dilutionGap, 4)],
    ['liability_gap', formatDecimal_(snapshot.liabilityGap, 4)],
    ['mstr_price', formatDecimal_(snapshot.mstrPrice, 2)],
    ['btc_price', formatNumber_(snapshot.btcPrice, 0)],
    ['btc_holdings', formatNumber_(snapshot.btcHoldings, 0)],
    ['implied_shares_k', formatNumber_(snapshot.dilutedSharesK, 0)],
    ['shares_source', snapshot.sharesSource || ''],
    ['btc_nav_m', formatNumber_(snapshot.btcNavM, 0)],
    ['usd_reserve_m', formatNumber_(snapshot.usdReserveM, 0)],
    ['debt_m', formatNumber_(snapshot.debtM, 0)],
    ['pref_m', formatNumber_(snapshot.prefM, 0)],
    ['previous_official_mnav', previous ? formatDecimal_(previous.snapshot.officialMnav, 4) : ''],
    ['previous_residual_mnav', previous ? formatDecimal_(previous.snapshot.residualMnav, 4) : ''],
    ['monitor_sheet_url', spreadsheet.getUrl()],
  ];

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  sheet.autoResizeColumns(1, 2);
}

function appendAlertLog_(runtime, snapshot, evaluation, reason) {
  const spreadsheet = getMonitorSpreadsheet_();
  if (!spreadsheet) {
    return;
  }

  ensureMonitorSheetStructure_(spreadsheet);

  spreadsheet.getSheetByName(CONFIG.sheetNames.alertLog).appendRow([
    formatChinaTime_(snapshot.checkedAt),
    reason,
    evaluation.action.code,
    formatDecimal_(snapshot.officialMnav, 4),
    formatDecimal_(snapshot.residualMnav, 4),
    formatDecimal_(snapshot.dilutionGap, 4),
    formatDecimal_(snapshot.liabilityGap, 4),
    formatNumber_(snapshot.btcHoldings, 0),
    formatNumber_(snapshot.dilutedSharesK, 0),
  ]);
}

function defaultConfigRows_() {
  return [
    ['ALERT_EMAIL', '', 'Optional. If blank, fall back to the effective Apps Script user email.'],
    ['WEBHOOK_ENABLED', String(CONFIG.defaults.webhook.enabled), 'Set true/1 to enable webhook notifications.'],
    ['WEBHOOK_URL', '', 'Webhook endpoint for mobile push. Uses msgType=text with JSON payload {title,msg}.'],
    ['WEBHOOK_TITLE', String(CONFIG.defaults.webhook.title), 'Webhook message title.'],
    ['WEBHOOK_MSG_MAXLEN', String(CONFIG.defaults.webhook.msgMaxLen), 'Max webhook message length for phone notifications.'],
    ['INTRADAY_HOURS', String(CONFIG.defaults.intradayHours), 'Allowed Apps Script values: 1, 2, 4, 6, 8, 12.'],
    ['DAILY_SUMMARY_HOUR', String(CONFIG.defaults.dailySummaryHour), 'Asia/Shanghai hour for the daily summary trigger.'],
    ['OFFICIAL_BUY1', String(CONFIG.defaults.thresholds.official.buy1), 'Official mNAV buy zone 1 upper bound.'],
    ['OFFICIAL_BUY2', String(CONFIG.defaults.thresholds.official.buy2), 'Official mNAV buy zone 2 upper bound.'],
    ['OFFICIAL_NEUTRAL', String(CONFIG.defaults.thresholds.official.neutral), 'Official mNAV neutral upper bound.'],
    ['OFFICIAL_TRIM1', String(CONFIG.defaults.thresholds.official.trim1), 'Official mNAV trim zone 1 threshold.'],
    ['OFFICIAL_TRIM2', String(CONFIG.defaults.thresholds.official.trim2), 'Official mNAV trim zone 2 threshold.'],
    ['OFFICIAL_EXTREME', String(CONFIG.defaults.thresholds.official.extreme), 'Official mNAV extreme threshold.'],
    ['RESIDUAL_BUY1', String(CONFIG.defaults.thresholds.residual.buy1), 'Residual mNAV buy zone 1 upper bound.'],
    ['RESIDUAL_BUY2', String(CONFIG.defaults.thresholds.residual.buy2), 'Residual mNAV buy zone 2 upper bound.'],
    ['RESIDUAL_NEUTRAL', String(CONFIG.defaults.thresholds.residual.neutral), 'Residual mNAV neutral upper bound.'],
    ['RESIDUAL_TRIM1', String(CONFIG.defaults.thresholds.residual.trim1), 'Residual mNAV trim zone 1 threshold.'],
    ['RESIDUAL_TRIM2', String(CONFIG.defaults.thresholds.residual.trim2), 'Residual mNAV trim zone 2 threshold.'],
    ['OFFICIAL_MOVE_ALERT', String(CONFIG.defaults.significantMove.official), 'Notify if official mNAV moves by at least this amount.'],
    ['RESIDUAL_MOVE_ALERT', String(CONFIG.defaults.significantMove.residual), 'Notify if residual mNAV moves by at least this amount.'],
    ['DILUTION_GAP_MOVE_ALERT', String(CONFIG.defaults.significantMove.dilutionGap), 'Notify if dilution gap moves by at least this amount.'],
    ['LIABILITY_GAP_MOVE_ALERT', String(CONFIG.defaults.significantMove.liabilityGap), 'Notify if liability gap moves by at least this amount.'],
    ['DILUTION_GAP_CAUTION', String(CONFIG.defaults.gapCaution.dilution), 'When dilution gap exceeds this threshold, buy actions are halved.'],
    ['LIABILITY_GAP_CAUTION', String(CONFIG.defaults.gapCaution.liability), 'When liability gap exceeds this threshold, buy actions are halved.'],
  ];
}

function getFallbackAlertEmail_() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (error) {
    return '';
  }
}

function getRuntimeConfig_() {
  const spreadsheet = getMonitorSpreadsheet_();
  if (spreadsheet) {
    ensureMonitorSheetStructure_(spreadsheet);
  }

  const settings = spreadsheet ? getConfigRows_(spreadsheet.getSheetByName(CONFIG.sheetNames.config)) : {};
  const propertyEmail = PropertiesService.getScriptProperties().getProperty(CONFIG.stateKeys.alertEmail);
  const propertyWebhookUrl = PropertiesService.getScriptProperties().getProperty(CONFIG.stateKeys.webhookUrl);
  const fallbackEmail = propertyEmail || getFallbackAlertEmail_();
  const fallbackWebhookUrl = propertyWebhookUrl || '';

  return {
    alertEmail: readStringSetting_(settings, 'ALERT_EMAIL', fallbackEmail),
    intradayHours: normalizeIntradayHours_(readNumberSetting_(settings, 'INTRADAY_HOURS', CONFIG.defaults.intradayHours)),
    dailySummaryHour: normalizeDailyHour_(readNumberSetting_(settings, 'DAILY_SUMMARY_HOUR', CONFIG.defaults.dailySummaryHour)),
    monitorSheetUrl: spreadsheet ? spreadsheet.getUrl() : null,
    thresholds: {
      official: {
        buy1: readNumberSetting_(settings, 'OFFICIAL_BUY1', CONFIG.defaults.thresholds.official.buy1),
        buy2: readNumberSetting_(settings, 'OFFICIAL_BUY2', CONFIG.defaults.thresholds.official.buy2),
        neutral: readNumberSetting_(settings, 'OFFICIAL_NEUTRAL', CONFIG.defaults.thresholds.official.neutral),
        trim1: readNumberSetting_(settings, 'OFFICIAL_TRIM1', CONFIG.defaults.thresholds.official.trim1),
        trim2: readNumberSetting_(settings, 'OFFICIAL_TRIM2', CONFIG.defaults.thresholds.official.trim2),
        extreme: readNumberSetting_(settings, 'OFFICIAL_EXTREME', CONFIG.defaults.thresholds.official.extreme),
      },
      residual: {
        buy1: readNumberSetting_(settings, 'RESIDUAL_BUY1', CONFIG.defaults.thresholds.residual.buy1),
        buy2: readNumberSetting_(settings, 'RESIDUAL_BUY2', CONFIG.defaults.thresholds.residual.buy2),
        neutral: readNumberSetting_(settings, 'RESIDUAL_NEUTRAL', CONFIG.defaults.thresholds.residual.neutral),
        trim1: readNumberSetting_(settings, 'RESIDUAL_TRIM1', CONFIG.defaults.thresholds.residual.trim1),
        trim2: readNumberSetting_(settings, 'RESIDUAL_TRIM2', CONFIG.defaults.thresholds.residual.trim2),
      },
    },
    significantMove: {
      official: readNumberSetting_(settings, 'OFFICIAL_MOVE_ALERT', CONFIG.defaults.significantMove.official),
      residual: readNumberSetting_(settings, 'RESIDUAL_MOVE_ALERT', CONFIG.defaults.significantMove.residual),
      dilutionGap: readNumberSetting_(settings, 'DILUTION_GAP_MOVE_ALERT', CONFIG.defaults.significantMove.dilutionGap),
      liabilityGap: readNumberSetting_(settings, 'LIABILITY_GAP_MOVE_ALERT', CONFIG.defaults.significantMove.liabilityGap),
    },
    gapCaution: {
      dilution: readNumberSetting_(settings, 'DILUTION_GAP_CAUTION', CONFIG.defaults.gapCaution.dilution),
      liability: readNumberSetting_(settings, 'LIABILITY_GAP_CAUTION', CONFIG.defaults.gapCaution.liability),
    },
    webhook: {
      enabled: readBooleanSetting_(settings, 'WEBHOOK_ENABLED', CONFIG.defaults.webhook.enabled),
      url: readStringSetting_(settings, 'WEBHOOK_URL', fallbackWebhookUrl),
      title: readStringSetting_(settings, 'WEBHOOK_TITLE', CONFIG.defaults.webhook.title),
      msgMaxLen: readNumberSetting_(settings, 'WEBHOOK_MSG_MAXLEN', CONFIG.defaults.webhook.msgMaxLen),
    },
  };
}

function getMonitorSpreadsheet_() {
  const properties = PropertiesService.getScriptProperties();
  const propertySheetId = properties.getProperty(CONFIG.stateKeys.monitorSheetId);
  const spreadsheetId = propertySheetId || CONFIG.bootstrap.monitorSheetId;
  if (!spreadsheetId) {
    return null;
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);

    if (!propertySheetId && CONFIG.bootstrap.monitorSheetId === spreadsheetId) {
      properties.setProperty(CONFIG.stateKeys.monitorSheetId, spreadsheetId);
    }

    return spreadsheet;
  } catch (error) {
    return null;
  }
}

function getConfigRows_(sheet) {
  const values = sheet.getDataRange().getValues();
  const rows = {};

  for (var i = 1; i < values.length; i += 1) {
    const key = String(values[i][0] || '').trim();
    if (!key) {
      continue;
    }

    rows[key] = {
      row: i + 1,
      value: values[i][1],
      description: values[i][2],
    };
  }

  return rows;
}

function upsertConfigValue_(spreadsheet, key, value) {
  const sheet = spreadsheet.getSheetByName(CONFIG.sheetNames.config);
  const rows = getConfigRows_(sheet);

  if (rows[key]) {
    sheet.getRange(rows[key].row, 2).setValue(value);
    return;
  }

  const defaults = defaultConfigRows_();
  const template = defaults.find(function (row) {
    return row[0] === key;
  });

  sheet.appendRow([key, value, template ? template[2] : '']);
}

function getOrCreateSheet_(spreadsheet, sheetName) {
  return spreadsheet.getSheetByName(sheetName) || spreadsheet.insertSheet(sheetName);
}

function parseSharesPage_(html) {
  return {
    latestDate: extractLatestHeaderDate_(html),
    totalBtc: extractLatestRowValue_(html, 'Total BTC'),
    basicSharesOutstanding: extractLatestRowValue_(html, 'Basic Shares Outstanding'),
    assumedDilutedSharesOutstanding: extractLatestRowValue_(html, 'Assumed Diluted Shares Outstanding'),
  };
}

function extractLatestHeaderDate_(html) {
  const matches = [];
  const regex = /<th[^>]*>(\d{2}\/\d{2}\/\d{4})<\/th>/g;
  let match;

  while ((match = regex.exec(html)) !== null) {
    matches.push(match[1]);
  }

  return matches.length ? matches[matches.length - 1] : null;
}

function extractLatestRowValue_(html, label) {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/g) || [];

  for (var i = 0; i < rows.length; i += 1) {
    if (rows[i].indexOf(label) === -1) {
      continue;
    }

    const cells = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g;
    let match;

    while ((match = cellRegex.exec(rows[i])) !== null) {
      cells.push(cleanHtml_(match[1]));
    }

    if (cells.length) {
      return cells[cells.length - 1];
    }
  }

  throw new Error('Could not find row "' + label + '" on the Strategy shares page.');
}

function cleanHtml_(value) {
  return decodeEntities_(String(value))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities_(value) {
  return value
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");
}

function calculateUsdReserveMillions_(btc) {
  const annualDividends = parseNumber_(btc.totalAnnualDividends);
  const coverageMonths = parseNumber_(btc.usdMonthsOfDividends);
  return safeDivide_(annualDividends * coverageMonths, 12 * 1000000);
}

function calculateImpliedSharesK_(marketCapM, sharePrice) {
  return safeDivide_(marketCapM, sharePrice) * 1000;
}

function fetchOptionalBitcoinTreasuriesMnav_() {
  try {
    const response = UrlFetchApp.fetch(CONFIG.urls.bitTreasuriesStrategy, {
      muteHttpExceptions: true,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const code = response.getResponseCode();
    if (code < 200 || code >= 300) {
      return null;
    }

    const plain = htmlToPlainText_(response.getContentText());
    const mnavBasic = extractLabeledNumber_(plain, 'mNAV Basic');
    const mnavDiluted = extractLabeledNumber_(plain, 'mNAV Diluted');
    const mnavEv = extractLabeledNumber_(plain, 'mNAV EV');

    if (!Number.isFinite(mnavBasic) || !Number.isFinite(mnavDiluted) || !Number.isFinite(mnavEv)) {
      return null;
    }

    return {
      mnavBasic: mnavBasic,
      mnavDiluted: mnavDiluted,
      mnavEv: mnavEv,
    };
  } catch (error) {
    return null;
  }
}

function htmlToPlainText_(html) {
  return decodeEntities_(String(html))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLabeledNumber_(text, label) {
  const escaped = String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped + '\\s+(-?[0-9][0-9,]*(?:\\.[0-9]+)?%?)', 'i');
  const match = String(text).match(regex);
  return match ? parseNumber_(match[1]) : NaN;
}

function fetchJson_(url) {
  const response = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    headers: {
      Accept: 'application/json,text/plain,*/*',
    },
  });

  ensureSuccessfulResponse_(url, response);
  return JSON.parse(response.getContentText());
}

function fetchText_(url) {
  const response = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });

  ensureSuccessfulResponse_(url, response);
  return response.getContentText();
}

function ensureSuccessfulResponse_(url, response) {
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Request failed for ' + url + ' with status ' + code + '.');
  }
}

function getStoredState_() {
  const raw = PropertiesService.getScriptProperties().getProperty(CONFIG.stateKeys.lastSnapshot);
  return raw ? JSON.parse(raw) : null;
}

function storeState_(snapshot, evaluation) {
  PropertiesService.getScriptProperties().setProperty(
    CONFIG.stateKeys.lastSnapshot,
    JSON.stringify({
      snapshot: snapshot,
      evaluation: evaluation,
    })
  );
}

function readNumberSetting_(settings, key, fallback) {
  if (!settings[key]) {
    return fallback;
  }

  const parsed = Number(settings[key].value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readStringSetting_(settings, key, fallback) {
  if (!settings[key]) {
    return fallback;
  }

  const text = String(settings[key].value || '').trim();
  return text || fallback;
}

function readBooleanSetting_(settings, key, fallback) {
  if (!settings[key]) {
    return Boolean(fallback);
  }

  const raw = String(settings[key].value || '').trim().toLowerCase();
  if (!raw) {
    return Boolean(fallback);
  }

  if (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'y' || raw === 'on') {
    return true;
  }
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'n' || raw === 'off') {
    return false;
  }
  return Boolean(fallback);
}

function normalizeIntradayHours_(value) {
  const allowed = [1, 2, 4, 6, 8, 12];
  const parsed = Math.round(Number(value) || 0);
  return allowed.indexOf(parsed) !== -1 ? parsed : CONFIG.defaults.intradayHours;
}

function normalizeDailyHour_(value) {
  const parsed = Math.round(Number(value) || 0);
  if (parsed < 0) {
    return 0;
  }
  if (parsed > 23) {
    return 23;
  }
  return parsed;
}

function listTriggerHandlers_() {
  return ScriptApp.getProjectTriggers().map(function (trigger) {
    return {
      handler: trigger.getHandlerFunction(),
      type: String(trigger.getEventType()),
      id: trigger.getUniqueId(),
    };
  });
}

function parseNumber_(value) {
  if (typeof value === 'number') {
    return value;
  }

  if (value === null || value === undefined || value === '') {
    return 0;
  }

  let text = String(value).trim();
  let sign = 1;

  if (text[0] === '(' && text[text.length - 1] === ')') {
    sign = -1;
    text = text.slice(1, -1);
  }

  text = text.replace(/[$,%₿kK\s]/g, '');
  text = text.replace(/,/g, '');

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed * sign : 0;
}

function safeDivide_(a, b) {
  if (!b) {
    return 0;
  }
  return a / b;
}

function crossedAbove_(prev, current, threshold) {
  return Number(prev || 0) < threshold && Number(current || 0) >= threshold;
}

function numbersEqual_(a, b) {
  return Math.abs(Number(a || 0) - Number(b || 0)) < 0.000001;
}

function formatChinaTime_(isoString) {
  return Utilities.formatDate(new Date(isoString), CONFIG.timezone, 'yyyy-MM-dd HH:mm:ss');
}

function isoNow_() {
  return new Date().toISOString();
}

function formatDecimal_(value, decimals) {
  return Number(value || 0).toFixed(decimals);
}

function formatNumber_(value, decimals) {
  return Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function escapeHtml_(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
