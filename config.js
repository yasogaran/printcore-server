// config.js
require('dotenv').config();
const path = require('path');

// Known Zadig/WinUSB VID:PID pairs and command language per printer model.
// Select via PRINTER_MODEL in .env. "tspl" = label-printer commands (XP-380, XP-TT426B),
// "escpos" = receipt-printer commands (XP-80T / PrinterPOS-80).
const PRINTER_PROFILES = {
    'xp-380': { vid: 0x1fc9, pid: 0x2016, language: 'tspl' },
    'xp-80t': { vid: 0x0483, pid: 0x5743, language: 'escpos' },
    // No published VID/PID for the TT426B: when none is set in .env, PrinterService looks for a
    // USB printer from the vendor IDs other Xprinter label printers use.
    // ribbon: false = direct thermal, no ribbon loaded.
    'xp-tt426b': {
        vid: null, pid: null, language: 'tspl', ribbon: false, maxWidthMm: 104,
        detectVendorIds: [0x2d37, 0x2d84, 0x1fc9],
    },
};

const env = process.env;

// Reads <prefix>_VID, <prefix>_PID (hex, no 0x prefix, e.g. "1FC9"), <prefix>_LANGUAGE
// ("tspl" or "escpos") and <prefix>_RIBBON ("true" when an ink ribbon is loaded, TSPL labels
// only), each of which overrides the model's profile.
function resolvePrinter(prefix, model) {
    const profile = PRINTER_PROFILES[model];
    const ribbon = (env[`${prefix}_RIBBON`] || '').trim().toLowerCase();
    if (ribbon && ribbon !== 'true' && ribbon !== 'false') {
        throw new Error(`${prefix}_RIBBON must be true or false (got "${env[`${prefix}_RIBBON`]}")`);
    }
    return {
        ...profile,
        ...(ribbon && { ribbon: ribbon === 'true' }),
        model,
        envPrefix: prefix,
        vid: env[`${prefix}_VID`] ? parseInt(env[`${prefix}_VID`], 16) : profile.vid,
        pid: env[`${prefix}_PID`] ? parseInt(env[`${prefix}_PID`], 16) : profile.pid,
        language: (env[`${prefix}_LANGUAGE`] || profile.language).toLowerCase(),
    };
}

// For the separate-printer properties a typo must stop the server: falling back to another
// model could send the wrong command language, which prints garbage.
function resolveNamedPrinter(prefix) {
    const name = `${prefix}_MODEL`;
    const model = (env[name] || '').trim().toLowerCase();
    if (!PRINTER_PROFILES[model]) {
        throw new Error(`${name} must be one of: ${Object.keys(PRINTER_PROFILES).join(', ')} (got "${env[name] || ''}")`);
    }
    return resolvePrinter(prefix, model);
}

function optionalNumber(name) {
    const raw = (env[name] || '').trim();
    if (!raw) return undefined;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) {
        throw new Error(`${name} must be a number, 0 or higher (got "${raw}")`);
    }
    return value;
}

// The single-printer setup: PRINTER_MODEL and its overrides.
const requestedModel = (env.PRINTER_MODEL || 'xp-380').toLowerCase();
const defaultPrinter = resolvePrinter('PRINTER', PRINTER_PROFILES[requestedModel] ? requestedModel : 'xp-380');

// USE_SEPARATE_PRINTERS=true sends labels to BARCODE_PRINTER_* and receipts to
// INVOICE_PRINTER_* (or to PRINTER_* when INVOICE_PRINTER_MODEL is not set).
const separatePrinters = (env.USE_SEPARATE_PRINTERS || '').trim().toLowerCase() === 'true';

let printers = { invoice: defaultPrinter, barcode: defaultPrinter };
if (separatePrinters) {
    printers = {
        invoice: env.INVOICE_PRINTER_MODEL ? resolveNamedPrinter('INVOICE_PRINTER') : defaultPrinter,
        barcode: {
            ...resolveNamedPrinter('BARCODE_PRINTER'),
            // Optional label tuning, see PrinterCommands.tsplLabel
            gapMm: optionalNumber('BARCODE_GAP_MM'),
            density: optionalNumber('BARCODE_DENSITY'),
            offsetXMm: optionalNumber('BARCODE_OFFSET_X_MM'),
            offsetYMm: optionalNumber('BARCODE_OFFSET_Y_MM'),
        },
    };
}

module.exports = {
    env: process.env.NODE_ENV || 'development',
    port: process.env.PORT || 9000,
    separatePrinters,
    printers,
    reconnectInterval: 5000,
    paths: {
        debug: path.join(__dirname, 'debug_output'),
        assets: path.join(__dirname, 'assets')
    }
};
