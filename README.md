# Web SCADA/HMI Interface — Siemens S7-1500 PLC

A browser-native, full-duplex SCADA interface that talks directly to a Siemens S7-1500 PLC over its built-in embedded HTTP server — no proprietary SCADA software, no OPC client, no middleware.

Open the page in any browser. See live PLC data. Send commands back. That's it.

---

## Demo

> 🌐 Live demo (runs in the browser, no PLC needed): https://salaheddine-jaouhar.github.io/web-scada-s7-1500/
>
> 🧪 Test status: the PLC-connected version (`plc-interface.html`) was tested by my instructor in TIA Portal V16 with PLCSIM Advanced V3. Manual level control and the automatic safety mode both worked. The live demo (`index.html`) is a separate browser simulation and was not tested against a PLC.


---

## What it does

- Reads 9 live PLC tags every 400 ms and updates the dashboard without page refresh
- Writes setpoints, mode commands, and alarm resets back to PLC memory
- Animated tank visualization driven by real `m_Tank_currentLevel` data
- Automatic lockout of manual controls when PLC is in autonomous mode
- Simulates physical momentary push-buttons in the browser
- Pilot lamp indicators for high/low alarms

---

## File structure

```
├── index.html     # HMI dashboard + AWP_In_Variable declarations (write targets)
├── app.js         # All client logic — polling, writes, UI updates
└── values.html    # AWP read fragment — served as JSON by the PLC web server
```

The three-file split is intentional. `values.html` is processed by the PLC's AWP engine and served as a JSON object. `app.js` is a static file — the PLC web server serves it as-is with no AWP processing needed. `index.html` carries the `AWP_In_Variable` declarations that register write targets with the PLC.

---

## How the read path works

`values.html` is not a real JSON file — it's an HTML file with AWP substitution tags. The PLC replaces each `:=tag:` with the live register value before sending it to the browser:

```html
{
  "currentLevel":  ":="m_Tank_currentLevel":",
  "manualSetpoint":":="m_tank_ManualSetpoint":",
  "isFilling":     ":="q_Status_Filling":",
  "isEmptying":    ":="q_Status_Emptying":",
  "lampHigh":      ":="q_Lamp_MaxAlarm":",
  "lampLow":       ":="q_Lamp_MinAlaram":",
  "alarmHigh":     ":="DB_SystemData".ControlSetpoints.AlarmHighTripped:",
  "alarmLow":      ":="DB_SystemData".ControlSetpoints.AlarmLowTripped:",
  "autoMode":      ":="DB_SystemData".i_Mode_Auto:"
}
```

`app.js` polls this file every 400 ms and passes the result straight to `JSON.parse()`:

```javascript
const POLL_MS   = 400;
const READ_SOURCE = 'values.html';

async function scadaDataPoll() {
    const response = await fetch(READ_SOURCE);
    const data = await response.json();
    updateDashboardUI(data);
}

setInterval(scadaDataPoll, POLL_MS);
window.onload = scadaDataPoll;
```

---

## The write path — and the bug that took longest to find

### The problem

The first version used `new FormData()` to build POST bodies. The browser sends `FormData` as `multipart/form-data`. The S7-1500 embedded HTTP parser **only** accepts `application/x-www-form-urlencoded` for AWP write operations.

The result: HTTP 200 every time, no error, no feedback — and nothing written to the PLC. Reads worked fine. Writes were silently dropped.

### The fix

Replace `FormData` with a manually encoded `URLSearchParams`-style string. The AWP tag name (which contains double-quotes) gets percent-encoded by `encodeURIComponent`, which is exactly what a native HTML form POST would produce:

```javascript
// ❌ What failed — multipart/form-data, silently rejected by S7-1500
const body = new FormData(form);

// ✅ What works — application/x-www-form-urlencoded
async function plcWrite(awpName, value) {
    const body = encodeURIComponent(awpName) + '=' + encodeURIComponent(value);
    await fetch('index.html', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body
    });
}
```

`encodeURIComponent('"DB_SystemData".i_Mode_Auto')` produces `%22DB_SystemData%22.i_Mode_Auto` — the same encoding a native `<form method="post">` generates, and exactly what the AWP parser expects.

---

## AWP tag mapping

Write targets are declared at the top of `index.html`:

```html
<!-- AWP_In_Variable Name='"DB_SystemData".i_Mode_Auto' -->
<!-- AWP_In_Variable Name='"m_tank_ManualSetpoint"' -->
<!-- AWP_In_Variable Name='"DB_SystemData".Web_AlarmReset' -->
```

In `app.js`, these are stored in a `TAG` object so they're defined once and referenced everywhere:

```javascript
const TAG = {
    mode:     '"DB_SystemData".i_Mode_Auto',
    setpoint: '"m_tank_ManualSetpoint"',
    reset:    '"DB_SystemData".Web_AlarmReset'
};
```

**Important:** The string in `TAG` must match the `Name` attribute in the AWP declaration character for character, including the embedded double-quotes.

---

## Momentary push-button simulation

A checkbox or toggle would latch the alarm-reset bit high permanently. Physical momentary buttons don't work that way — they're only active while held. Five DOM event types replicate this:

```javascript
// In index.html:
<button type="button"
    onmousedown="setResetBit(1)"
    onmouseup="setResetBit(0)"
    onmouseleave="setResetBit(0)"
    ontouchstart="setResetBit(1)"
    ontouchend="setResetBit(0)">
    Web_AlarmReset
</button>

// In app.js:
function setResetBit(activeState) {
    return plcWrite(TAG.reset, activeState ? '1' : '0');
}
```

Press → sends `1`. Release or cursor leaves → sends `0`. The bit is never left high.

---

## Automation mode lockout

When `autoMode === 1`, manual controls are disabled at the DOM level — opacity dimmed and pointer events blocked so no click can reach them:

```javascript
if (autoActive) {
    document.getElementById('manualControlsGroup').style.opacity      = '0.25';
    document.getElementById('manualControlsGroup').style.pointerEvents = 'none';
} else {
    document.getElementById('manualControlsGroup').style.opacity      = '1';
    document.getElementById('manualControlsGroup').style.pointerEvents = 'auto';
}
```

This isn't just a visual cue — `pointer-events: none` makes the controls physically unclickable regardless of what the operator does.

---

## Live tag dashboard

The register monitoring table in the bottom-right card updates on every poll cycle:

| Tag | DOM element |
|-----|-------------|
| `"m_Tank_currentLevel"` | `#regLevel` |
| `"m_tank_ManualSetpoint"` | `#regManualVal` |
| Tank status (IDLE / FILLING / EMPTYING) | `#regStatus` |
| Active operating profile | `#regMode` |

---

## TIA Portal setup

1. Enable the PLC web server in TIA Portal: **Device properties → Web server → Activate**
2. Add `index.html`, `app.js`, and `values.html` to the **User pages** section
3. Compile the WebInt blocks (`DB333` / `DB334`) — TIA Portal generates these automatically
4. Download to PLC or PLCSIM Advanced
5. Navigate to the PLC IP address in a browser

For simulation with PLCSIM Advanced V3: the web server runs on `127.0.0.1` by default. Use `localhost` in the browser.

---

## Known limitations

- No WebSocket support — polling at 400 ms is the approach, not push-based updates
- The PLC web server has no HTTPS by default — not suitable for external network exposure without additional network configuration
- `values.html` tag names are hardcoded — changing the PLC tag names requires updating both `values.html` and `app.js`

---

## What I'd do differently next time

- Abstract the tag map into a single config object shared between read and write paths
- Add a visible connection-lost indicator when the PLC stops responding (currently shows `COMM ERROR` only in the level display)
- Explore whether the S7-1500 web server supports any streaming or push mechanism to reduce polling overhead

---

## Project context

Built as part of my Mechatronics associate degree (ön lisans) at Bursa Uludağ University Vocational School, Bursa, Türkiye.

The goal was to understand how industrial HMI systems actually communicate at the protocol level — not just configure an off-the-shelf SCADA package, but build one from scratch and debug it against the S7-1500 web server's real behaviour (simulated in PLCSIM Advanced V3) constraints.

**Author:** Salaheddine Jaouhar
**Target hardware:** Siemens S7-1515-2 PN (Firmware V2.8), simulated via PLCsim Advanced V3
**TIA Portal version:** V16
**Date:** 2025–2026
