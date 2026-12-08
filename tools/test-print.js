// Tests the label printer without the print server: finds out why nothing prints, and checks
// that prints line up with the stickers. Stop the server first, then run from the project folder:
//
//   node tools/test-print.js feed       move the roll forward, without printing
//   node tools/test-print.js selftest   the printer prints its own settings
//   node tools/test-print.js text       a line of text in the printer's built-in font
//   node tools/test-print.js image      a small black box, sent exactly the way real labels are
//   node tools/test-print.js calibrate  the printer measures the label length and gap
//   node tools/test-print.js align      three rows with a frame just inside every sticker
//
// "text", "image" and "calibrate" take the size of one print row (default 102x25).
// "align" takes the size of one sticker and the stickers per row (default 50x25 2).
const { createCanvas } = require('canvas');
const config = require('../config');
const PrinterCommands = require('../services/PrinterCommands');
const PrinterService = require('../services/PrinterService');
const LabelImagePrinter = require('../services/LabelImagePrinter');

const [test, size, columns = '2'] = process.argv.slice(2);
const [widthMm, heightMm] = (size || (test === 'align' ? '50x25' : '102x25')).split('x').map(Number);
const printer = config.printers.barcode;
const gapMm = printer.gapMm ?? 2;

function blackBox() {
    const widthBytes = Math.ceil(widthMm); // 8 dots per mm, 8 dots per byte
    const heightDots = Math.round(heightMm * 8);
    const data = Buffer.alloc(widthBytes * heightDots, 0xff); // 1 bits are white
    for (let y = Math.round(heightDots / 4); y < Math.round(heightDots * 3 / 4); y++) {
        data.fill(0x00, y * widthBytes + 4, y * widthBytes + Math.min(40, widthBytes - 4));
    }
    return { data, widthBytes, heightDots };
}

// A frame 0.5 mm inside the edge of one sticker, so a shift or a wrong size shows on paper
function stickerFrame() {
    const canvas = createCanvas(widthMm * 8, heightMm * 8);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 28px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TOP', canvas.width / 2, 34);
    ctx.fillText(`${widthMm} x ${heightMm} mm`, canvas.width / 2, canvas.height / 2);
    return canvas.toDataURL('image/png');
}

const jobs = {
    feed: () => Buffer.from('FEED 200\r\n'),
    selftest: () => Buffer.from('SELFTEST\r\n'),
    text: () => Buffer.from([
        `SIZE ${widthMm} mm,${heightMm} mm`,
        `GAP ${gapMm} mm,0 mm`,
        'CLS',
        'TEXT 40,60,"3",0,1,1,"TSPL TEXT TEST"',
        'PRINT 1,1',
        '',
    ].join('\r\n')),
    image: () => PrinterCommands.tsplLabel(blackBox(), widthMm, heightMm, printer),
    calibrate: () => Buffer.from([
        `SIZE ${widthMm} mm,${heightMm} mm`,
        `GAP ${gapMm} mm,0 mm`,
        'GAPDETECT',
        '',
    ].join('\r\n')),
    // Built by the same code as a real image label, including the offsets set in .env
    align: () => new LabelImagePrinter({
        image: stickerFrame(),
        width: widthMm,
        height: heightMm,
        columns,
        copies: 3 * Number(columns),
        color: 'black_white',
    }).build(),
};

async function main() {
    if (!jobs[test] || !widthMm || !heightMm) {
        console.log(`Usage: node tools/test-print.js ${Object.keys(jobs).join('|')} [widthxheight] [stickers per row]`);
        return 1;
    }
    if (printer.language !== 'tspl') {
        console.log(`These tests are for TSPL label printers; the barcode printer is ${printer.model} (${printer.language}).`);
        return 1;
    }

    const service = new PrinterService(printer, {
        name: 'Barcode printer',
        exclude: config.separatePrinters ? config.printers.invoice : undefined,
    });
    await service.checkConnection();
    if (!service.isConnected) {
        console.log(`Cannot reach the printer (${service.offlineReason()}).`);
        return 1;
    }
    await service.print(await jobs[test]());
    return 0;
}

main()
    .then(code => process.exit(code))
    .catch(error => {
        console.error(error.message);
        process.exit(1);
    });
