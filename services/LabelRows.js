// Multi-sticker printing shared by both label endpoints: rolls with several stickers across
// a row (columns), and several stickers from one request (copies).
const { createCanvas } = require('canvas');
const config = require('../config');
const PrinterCommands = require('./PrinterCommands');

const DOTS_PER_MM = 8;
const MAX_COPIES = 500;
const MAX_COLUMNS = 10;

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

// Reads an optional number from the request, accepting numeric strings such as "2".
function optionalNumber(data, name, fallback, isValid, rule) {
    const value = data[name];
    if (value === undefined || value === null || value === '') return fallback;
    if (!isValid(Number(value))) throw badRequest(`${name} must be ${rule} (got ${JSON.stringify(value)})`);
    return Number(value);
}

// Optional request settings: columns (stickers across one row), columnGap (mm between
// them) and copies (total stickers). Without them a request prints one sticker.
function parseLayout(data, stickerWidthMm) {
    const columns = optionalNumber(data, 'columns', 1,
        n => Number.isInteger(n) && n >= 1 && n <= MAX_COLUMNS, `a whole number from 1 to ${MAX_COLUMNS}`);
    const columnGap = optionalNumber(data, 'columnGap', 2,
        n => Number.isFinite(n) && n >= 0, 'a number of mm, 0 or more');
    const copies = optionalNumber(data, 'copies', 1,
        n => Number.isInteger(n) && n >= 1 && n <= MAX_COPIES, `a whole number from 1 to ${MAX_COPIES}`);

    const rowWidthMm = columns > 1
        ? Math.round((columns * stickerWidthMm + (columns - 1) * columnGap) * 100) / 100
        : stickerWidthMm;
    const { maxWidthMm, model } = config.printers.barcode;
    if (columns > 1 && maxWidthMm && rowWidthMm > maxWidthMm) {
        throw badRequest(`A row of ${columns} stickers is ${rowWidthMm} mm wide; ${model} prints up to ${maxWidthMm} mm`);
    }

    return { columns, columnGap, copies, rowWidthMm };
}

// Places `count` copies of the sticker side by side on a canvas as wide as the whole row.
function composeRow(sticker, count, columns, gapDots) {
    // Rounded up to whole bytes: unused bits in a line's last byte would print as a black stripe.
    const width = Math.ceil((columns * sticker.width + (columns - 1) * gapDots) / 8) * 8;
    const canvas = createCanvas(width, sticker.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, sticker.height);
    for (let i = 0; i < count; i++) {
        ctx.drawImage(sticker, i * (sticker.width + gapDots), 0);
    }
    return { canvas, width, height: sticker.height };
}

/**
 * Printer commands for layout.copies stickers: the full rows, then a partly filled last one.
 * @param sticker      {canvas, width, height} of one rendered sticker
 * @param heightMm     sticker height
 * @param layout       from parseLayout
 * @param toBitmap     the caller's monochrome conversion
 * @param savePreview  called once, with the canvas of the first row
 */
async function buildRows({ sticker, heightMm, layout, toBitmap, savePreview }) {
    const { columns, columnGap, copies, rowWidthMm } = layout;
    const rows = [
        { stickers: columns, count: Math.floor(copies / columns) },
        { stickers: copies % columns, count: 1 },
    ].filter(row => row.stickers > 0 && row.count > 0);

    const jobs = [];
    for (const [index, row] of rows.entries()) {
        const image = columns > 1
            ? composeRow(sticker.canvas, row.stickers, columns, Math.round(columnGap * DOTS_PER_MM))
            : sticker;

        if (index === 0) await savePreview(image.canvas);

        console.log('🔄 Converting to monochrome bitmap...');
        const bitmap = toBitmap(image);

        // Protocol depends on printer model
        if (config.printers.barcode.language === 'escpos') {
            jobs.push(...Array(row.count).fill(PrinterCommands.escposBitmap(bitmap)));
        } else {
            jobs.push(PrinterCommands.tsplLabel(bitmap, rowWidthMm, heightMm, config.printers.barcode, row.count));
        }
    }
    return Buffer.concat(jobs);
}

module.exports = { parseLayout, buildRows };
