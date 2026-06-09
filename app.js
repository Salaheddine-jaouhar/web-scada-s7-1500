/* =============================================================================
 * app.js  —  S7-1500 AWP HMI client logic  (kept separate from markup)
 * -----------------------------------------------------------------------------
 * WHY THE OLD CODE FAILED TO WRITE:
 *   The previous version built the body with `new FormData()` and handed it to
 *   fetch(). The browser then sends Content-Type: multipart/form-data.
 *   The Siemens S7-1500 web server parses AWP_In_Variable writes ONLY from
 *   application/x-www-form-urlencoded bodies (or the URL query string). It does
 *   NOT extract variables from a multipart body, so it served the page back
 *   (HTTP 200) but wrote nothing. Reads were unaffected because they use the
 *   independent AWP read-substitution (:=tag:) on values.html.
 * ========================================================================== */

const POST_TARGET = 'index.html';   // page that carries the AWP_In_Variable declarations
const READ_SOURCE = 'values.html';  // AWP read fragment (served as JSON)
const POLL_MS     = 400;

/* AWP symbolic write targets — each string MUST match an
 * <!-- AWP_In_Variable Name='...' --> in index.html, character for character. */
const TAG = {
    // FB_TankController (Network 3) reads "DB_SystemData".i_Mode_Auto, NOT the
    // %I0.0 tag "i_Mode_Auto". Writing the DB member is what actually changes mode.
    mode:     '"DB_SystemData".i_Mode_Auto',

    // %MD14 REAL, consumed directly by FB_TankController.i_ManualSetpoint.
    setpoint: '"m_tank_ManualSetpoint"',

    // Clean design: needs the 1-rung edit in Network 2 (OR this bit into each SR R1).
    reset:    '"DB_SystemData".Web_AlarmReset'
    // No-PLC-edit fallback for PLCSIM testing — drives the physical reset image %I0.1:
    // reset:  '"I_Btn_AlarmReset"'
};

/* ── Core AWP write ────────────────────────────────────────────────────────
 * application/x-www-form-urlencoded is mandatory. encodeURIComponent turns the
 * quotes in the symbolic name into %22 (e.g. %22DB_SystemData%22.i_Mode_Auto),
 * exactly what a native <form method="post"> would send and what the AWP parser
 * decodes and matches. This is a CORS "simple request" -> no preflight. */
async function plcWrite(awpName, value) {
    const body = encodeURIComponent(awpName) + '=' + encodeURIComponent(value);
    try {
        const resp = await fetch(POST_TARGET, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body
        });
        console.log('[Write]', awpName, '=', value, '→ HTTP', resp.status);
        return resp.ok;
    } catch (error) {
        console.error('[Write] failed:', awpName, error);
        return false;
    }
}

/* ── Control handlers (called from the inline onclick/onmouse* attributes) ── */
function triggerModeChange(targetAutoValue) {
    // BOOL: AWP accepts "1"/"0".
    return plcWrite(TAG.mode, targetAutoValue === 1 ? '1' : '0');
}

function sendManualValue() {
    const val = parseFloat(document.getElementById('txtManualInput').value);
    if (isNaN(val) || val < 0 || val > 100) { alert('Value must be 0–100'); return; }
    // REAL: send a decimal literal; the server converts the text to REAL.
    return plcWrite(TAG.setpoint, val.toFixed(1));
}

function setResetBit(activeState) {
    return plcWrite(TAG.reset, activeState ? '1' : '0');
}

/* ── Polling / read path (unchanged behaviour) ─────────────────────────────── */
async function scadaDataPoll() {
    try {
        const response = await fetch(READ_SOURCE);
        if (!response.ok) throw new Error('Fetch failed: ' + response.status);
        const data = await response.json();
        document.getElementById('bannerMessage').style.background =
            "linear-gradient(90deg, #064e3b 0%, #022c22 100%)";
        document.getElementById('bannerMessage').style.borderColor = "#059669";
        updateDashboardUI(data);
    } catch (error) {
        console.error('Poll error:', error);
        document.getElementById('numericLevel').innerText = "COMM ERROR";
    }
}

function updateDashboardUI(data) {
    const level = parseFloat(data.currentLevel) || 0.0;
    const manualSetpoint = parseFloat(data.manualSetpoint) || 0.0;
    const autoActive = parseInt(data.autoMode) === 1;

    document.getElementById('numericLevel').innerText = level.toFixed(2) + ' L';
    document.getElementById('liquidLevel').style.height = level + '%';
    document.getElementById('regLevel').innerText = level.toFixed(2);
    document.getElementById('regManualVal').innerText = manualSetpoint.toFixed(1);
    document.getElementById('regMode').innerText = autoActive ? "AUTOMATIC" : "MANUAL INTERFACE";

    let statusText = "IDLE";
    if (parseInt(data.isFilling) === 1)   statusText = "FILLING";
    if (parseInt(data.isEmptying) === 1)  statusText = "EMPTYING";
    document.getElementById('regStatus').innerText = statusText;

    document.getElementById('badgeHigh').className =
        (parseInt(data.alarmHigh) === 1) ? 'badge active-red' : 'badge';
    document.getElementById('badgeLow').className =
        (parseInt(data.alarmLow) === 1) ? 'badge active-red' : 'badge';
    document.getElementById('lightHighAlarm').className =
        (parseInt(data.lampHigh) === 1) ? 'pilot-light active-high' : 'pilot-light';
    document.getElementById('lightLowAlarm').className =
        (parseInt(data.lampLow) === 1) ? 'pilot-light active-low' : 'pilot-light';

    if (autoActive) {
        document.getElementById('modeAuto').className = "badge active-green";
        document.getElementById('modeManual').className = "badge";
        document.getElementById('manualControlsGroup').style.opacity = "0.25";
        document.getElementById('manualControlsGroup').style.pointerEvents = "none";
    } else {
        document.getElementById('modeAuto').className = "badge";
        document.getElementById('modeManual').className = "badge active-green";
        document.getElementById('manualControlsGroup').style.opacity = "1";
        document.getElementById('manualControlsGroup').style.pointerEvents = "auto";
    }
}

/* ── Boot ──────────────────────────────────────────────────────────────────── */
setInterval(scadaDataPoll, POLL_MS);
window.onload = scadaDataPoll;
