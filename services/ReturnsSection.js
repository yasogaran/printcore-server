// The optional `returns` part of a receipt: a black RETURNS bar, one block per return, the net
// summary and a status badge. Shared by the plain and boxed layouts (docs/receipt-printing.md).
// The caller sends every amount; nothing is calculated here.
const { createCanvas } = require('canvas');
const LabelBuilder = require('./LabelBuilder');

const MARGIN = 20;
const FONT = { bar: 24, heading: 22, text: 18, total: 26, badge: 22 };

const SUMMARY_LINES = [
    { key: 'invoiceTotal', label: 'Invoice Total:' },
    { key: 'totalReturned', label: 'Total Returned:', minus: true },
    { key: 'netTotal', label: 'NET TOTAL:', large: true },
    { key: 'paid', label: 'Paid:' },
    { key: 'refunded', label: 'Refunded to customer:', minus: true },
    { key: 'netPaid', label: 'Net Paid:' },
    { key: 'balanceDue', label: 'Balance Due:' },
];

const has = value => value !== undefined && value !== null && value !== '';
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const money = value => Number(value).toFixed(2);
const minus = value => (Number(value) > 0 ? `-${money(value)}` : money(value));

// Returns why the request's `returns` cannot be printed, or null. A receipt must not silently
// come out without its returns, or with "NaN" for an amount.
function validateReturns(returns) {
    if (!has(returns)) return null;
    if (!isObject(returns) || !Array.isArray(returns.entries)) return 'returns.entries must be an array';

    const amounts = [['returns.totalReturned', returns.totalReturned]];
    for (const [i, entry] of returns.entries.entries()) {
        const name = `returns.entries[${i}]`;
        if (!isObject(entry) || !Array.isArray(entry.items) || !entry.items.length) {
            return `${name}.items must be a non-empty array`;
        }
        for (const [j, item] of entry.items.entries()) {
            if (!isObject(item) || !has(item.title) || !has(item.qty)) {
                return `${name}.items[${j}] needs a title and a qty`;
            }
            amounts.push([`${name}.items[${j}].amount`, item.amount]);
        }
        amounts.push([`${name}.total`, entry.total], [`${name}.refund.amount`, entry.refund?.amount]);
    }
    for (const { key } of SUMMARY_LINES) amounts.push([`returns.summary.${key}`, returns.summary?.[key]]);

    const bad = amounts.find(([, value]) => has(value) && !Number.isFinite(Number(value)));
    return bad ? `${bad[0]} must be a number` : null;
}

// Returns null when there is nothing to print. Otherwise { height, draw(ctx, y), replacesStatus }:
// the section is laid out as rows of known height, so the caller can size its canvas exactly.
function buildReturnsSection(returns, { width, fontFamily }) {
    if (!returns?.entries?.length) return null;

    const measure = createCanvas(1, 1).getContext('2d');
    const contentWidth = width - MARGIN * 2;
    const rows = [];

    const font = size => `${size}px ${fontFamily}`;
    const wrap = (text, size, maxWidth = contentWidth) => {
        measure.font = font(size);
        return LabelBuilder.prototype.wrapText(measure, String(text).replace(/\s+/g, ' '), maxWidth, Infinity);
    };
    const add = (height, draw) => rows.push({ height, draw });
    const gap = height => add(height, () => {});

    // RobotoMono has no bold weight: `heavy` outlines the letters to make them visibly bold
    const write = (ctx, text, x, y, size, align, heavy) => {
        ctx.font = font(size);
        ctx.textAlign = align;
        ctx.fillText(text, x, y);
        if (heavy) {
            ctx.lineWidth = 1.5;
            ctx.strokeText(text, x, y);
        }
    };

    const line = (dash, height) => add(height, (ctx, y) => {
        ctx.setLineDash(dash);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(MARGIN, y + 5);
        ctx.lineTo(width - MARGIN, y + 5);
        ctx.stroke();
    });
    const dashedLine = () => line([5, 5], 25);
    const solidLine = () => line([], 14);

    const paragraph = (text, size = FONT.text, heavy = false) => wrap(text, size).forEach(part =>
        add(size + 8, (ctx, y) => write(ctx, part, MARGIN, y, size, 'left', heavy)));

    const centered = (text, size) => add(size + 8, (ctx, y) =>
        write(ctx, text, width / 2, y, size, 'center', true));

    // Label on the left, value on the right; a label too long to share the line goes above
    const pair = (left, right, { size = FONT.text, heavy = false } = {}) => {
        measure.font = font(size);
        const room = contentWidth - (right ? measure.measureText(right).width + 15 : 0);
        const parts = left ? wrap(left, size) : [''];
        const shared = parts.length === 1 && measure.measureText(parts[0]).width <= room;
        if (!shared) paragraph(left, size, heavy);
        add(size + 8, (ctx, y) => {
            if (shared && left) write(ctx, parts[0], MARGIN, y, size, 'left', heavy);
            if (right) write(ctx, right, width - MARGIN, y, size, 'right', heavy);
        });
    };

    // --- RETURNS BAR ---
    add(56, (ctx, y) => {
        ctx.fillRect(MARGIN, y, contentWidth, 44);
        ctx.fillStyle = ctx.strokeStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        write(ctx, 'R E T U R N S', width / 2, y + 22, FONT.bar, 'center', true);
    });

    // --- ONE BLOCK PER RETURN ---
    returns.entries.forEach((entry, index) => {
        if (index > 0) dashedLine();
        if (has(entry.id) || has(entry.date)) {
            pair(has(entry.id) ? String(entry.id) : '', has(entry.date) ? String(entry.date) : '', { heavy: true });
        }
        if (has(entry.reason)) paragraph(`Reason: ${entry.reason}`);
        gap(6);

        entry.items.forEach(item => {
            paragraph(item.title, FONT.text, true);
            const sold = has(item.soldQty) ? ` of ${item.soldQty}` : '';
            pair(`${item.qty}${sold} returned`, has(item.amount) ? minus(item.amount) : '');
            gap(6);
        });

        const { total, refund } = entry;
        if (has(total) || has(refund?.method) || has(refund?.amount)) {
            solidLine();
            if (has(total)) pair('Return Total:', minus(total), { heavy: true });
            if (has(refund?.method) || has(refund?.amount)) {
                pair(has(refund.method) ? `Refunded by ${refund.method}` : 'Refunded',
                    has(refund.amount) ? money(refund.amount) : '');
            }
        }
    });

    dashedLine();
    if (has(returns.totalReturned)) {
        pair('TOTAL RETURNED:', minus(returns.totalReturned), { size: FONT.heading, heavy: true });
        dashedLine();
    }

    // --- NET SUMMARY ---
    const summaryLines = SUMMARY_LINES.filter(({ key }) => has(returns.summary?.[key]));
    if (summaryLines.length) {
        centered('NET SUMMARY', FONT.heading);
        gap(10);
        summaryLines.forEach(({ key, label, minus: negative, large }) => {
            const value = (negative ? minus : money)(returns.summary[key]);
            if (large) solidLine();
            pair(label, value, large ? { size: FONT.total, heavy: true } : {});
            if (large) solidLine();
        });
        dashedLine();
    }

    // --- STATUS BADGE ---
    const replacesStatus = has(returns.status);
    if (replacesStatus) {
        const status = wrap(String(returns.status).toUpperCase(), FONT.badge, contentWidth - 20);
        const note = has(returns.note) ? wrap(returns.note, FONT.text, contentWidth - 20) : [];
        const height = 24 + status.length * (FONT.badge + 8) + note.length * (FONT.text + 8);

        add(height + 12, (ctx, y) => {
            ctx.fillRect(MARGIN, y, contentWidth, height);
            ctx.fillStyle = ctx.strokeStyle = '#ffffff';
            let textY = y + 12;
            status.forEach(part => {
                write(ctx, part, width / 2, textY, FONT.badge, 'center', true);
                textY += FONT.badge + 8;
            });
            note.forEach(part => {
                write(ctx, part, width / 2, textY, FONT.text, 'center', false);
                textY += FONT.text + 8;
            });
        });
    }

    return {
        height: rows.reduce((sum, row) => sum + row.height, 0),
        replacesStatus,
        // Draws from y down and returns the y below the section
        draw(ctx, y) {
            for (const row of rows) {
                ctx.save();
                ctx.fillStyle = ctx.strokeStyle = '#000000';
                ctx.textBaseline = 'top';
                row.draw(ctx, y);
                ctx.restore();
                y += row.height;
            }
            return y;
        },
    };
}

module.exports = { buildReturnsSection, validateReturns };
