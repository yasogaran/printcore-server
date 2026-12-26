// server.js
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const config = require('./config');
const getReceiptBuilder = require('./services/receiptTemplates');
const { validateReturns } = require('./services/ReturnsSection');
const LabelBuilder = require('./services/LabelBuilder');
const LabelImagePrinter = require('./services/LabelImagePrinter');
const ThermalImagePrinter = require('./services/ThermalImagePrinter');
const PrinterService = require('./services/PrinterService');
const PrinterCommands = require('./services/PrinterCommands');
const VirtualPrinter = require('./services/VirtualPrinter'); 

const app = express();
app.use(cors());
// Label images carry a whole sticker (or row) as base64; the 100 kb default would reject big ones.
app.use(bodyParser.json({ limit: '2mb' }));

// Labels go to the barcode printer, receipts and images to the invoice printer. Unless
// USE_SEPARATE_PRINTERS=true these are the same printer, so they share one service.
const { invoice, barcode } = config.printers;
const sameDevice = !config.separatePrinters
    || Boolean(invoice.vid && invoice.vid === barcode.vid && invoice.pid === barcode.pid);
const invoicePrinter = new PrinterService(invoice, { name: sameDevice ? 'Printer' : 'Invoice printer' });
const barcodePrinter = sameDevice
    ? invoicePrinter
    : new PrinterService(barcode, { name: 'Barcode printer', exclude: invoice });
const virtual = new VirtualPrinter();

const printerStatus = (printerConfig, service) => ({
    model: printerConfig.model,
    language: printerConfig.language,
    connected: service.isConnected,
    maxWidthMm: printerConfig.maxWidthMm || null // widest row it prints; null = not limited
});

// In development a request still answers "success" when the printer is offline, so say
// plainly in the console that nothing was printed, and why.
const reportNotPrinted = service =>
    console.warn(`⚠️ NOTHING PRINTED: ${service.name} is not connected (${service.offlineReason()})`);

// --- API DOCUMENTATION AT ROOT ---
app.get('/', (req, res) => {
    res.json({
        service: "PrintCore Thermal Print Server",
        developed_by:"yasogaran at Hexcore Pvt Ltd",
        version: "2.0.0",
        separatePrinters: config.separatePrinters,
        // What callers may rely on. Clients check these before sending `copies` / `columns`: an
        // older server ignores them silently and would print one sticker for a request of fifty.
        features: {
            labelLayout: true,      // columns, columnGap, copies on POST /api/v2/print/label
            labelImageLayout: true, // columns, columnGap, copies on POST /api/v2/print/label/image
            receiptImageTemplate: true, // settings.template 'image-template' on POST /api/v2/print/receipt
            receiptReturns: true // optional `returns` on POST /api/v2/print/receipt, all templates
        },
        printers: {
            invoice: printerStatus(invoice, invoicePrinter),
            barcode: printerStatus(barcode, barcodePrinter)
        },
        endpoints: {
            "POST /api/v2/print/receipt": "Send structured receipt object. Set settings.template to 'boxed-template' for the boxed invoice layout (MRP/Selling/Qty boxes, item discounts, loyalty points), or to 'image-template' to print store.headerImage and store.footerImage around the plain layout (docs/image-template-printing.md). Set print_barcode: true to append an invoice code barcode (boxed template only), and kick_drawer: true to pulse the cash drawer on the printer's RJ11 port (ESC/POS printers only). Optional returns prints returned items and a net summary after the payment details (all templates). See docs/receipt-printing.md",
            "POST /api/v2/print/label": "Send structured label object. Optional: columns (stickers across one row), columnGap (mm), copies (total stickers). See docs/label-printing.md",
            "POST /api/v2/print/label/image": "Print base64-encoded image on label. Optional: columns, columnGap (mm), copies. See docs/label-image-printing.md",
            "POST /api/v2/print/image": "Print base64-encoded image on thermal paper",
            "POST /api/v2/dataset/upload": "Upload a .csv/.txt dataset file (multipart/form-data: updatedOn, targetPath, fileType, file) and save it to a local target path. See docs/dataset-upload.md"
        }
    });
});

// --- RECEIPT ENDPOINT ---
app.post('/api/v2/print/receipt', async (req, res) => {
    try {
        const data = req.body;
        if (!data.store || !data.items || !data.financials) {
            return res.status(400).json({ error: "Missing required invoice fields" });
        }
        const returnsError = validateReturns(data.returns);
        if (returnsError) return res.status(400).json({ error: returnsError });

        const Builder = getReceiptBuilder(data.settings?.template);
        const builder = new Builder(data);
        let buffer = await builder.build();

        let drawerNote;
        if (data.kick_drawer) {
            if (invoice.language === 'escpos') {
                const kick = PrinterCommands.escposDrawerKick(data.drawerPin, data.drawerOnMs, data.drawerOffMs);
                buffer = Buffer.concat([buffer, kick]); // one write, drawer opens right after the cut
            } else {
                drawerNote = 'unsupported for tspl printer';
            }
        }

        if (!invoicePrinter.isConnected) reportNotPrinted(invoicePrinter);

        if (invoicePrinter.isConnected) {
            await invoicePrinter.print(buffer);
            return res.json({ status: "success", mode: "hardware", ...(drawerNote && { drawer: drawerNote }) });
        } else if (config.env === 'development') {
            // Generate Virtual Receipt
            if (data.kick_drawer && invoice.language === 'escpos') {
                drawerNote = 'skipped (no hardware connected)';
            }
            const result = await virtual.saveImage(data, 'receipt_v2');
            return res.json({ status: "success", mode: "virtual", file: result.filename, ...(drawerNote && { drawer: drawerNote }) });
        } else {
            return res.status(503).json({ error: "Printer Offline", printer: "invoice" });
        }

    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
});

// --- LABEL ENDPOINT (FIXED) ---
app.post('/api/v2/print/label', async (req, res) => {
    try {
        const data = req.body;
        if (!data.size || !data.product) {
            return res.status(400).json({ error: "Missing size or product data" });
        }

        const builder = new LabelBuilder(data);
        const buffer = await builder.build();

        if (!barcodePrinter.isConnected) reportNotPrinted(barcodePrinter);

        if (barcodePrinter.isConnected) {
            await barcodePrinter.print(buffer);
            return res.json({ status: "success", mode: "hardware" });
        } else if (config.env === 'development') {
            // === FIX IS HERE: Call saveImage instead of just returning JSON ===
            // The virtual printer only mocks a single sticker; for several, show the real render.
            const { columns, copies } = builder.layout;
            const file = columns > 1 || copies > 1
                ? builder.debugFilename
                : (await virtual.saveImage(data, 'label')).filename;
            return res.json({ status: "success", mode: "virtual", file });
        } else {
            return res.status(503).json({ error: "Printer Offline", printer: "barcode" });
        }
    } catch (e) {
        res.status(e.status || 500).json({ error: e.message });
    }
});

// --- LABEL IMAGE ENDPOINT ---
app.post('/api/v2/print/label/image', async (req, res) => {
    try {
        const data = req.body;
        if (!data.image || !data.width || !data.height) {
            return res.status(400).json({
                error: "Missing required fields: image (base64), width (mm), height (mm)"
            });
        }

        const builder = new LabelImagePrinter(data);
        const buffer = await builder.build();

        if (!barcodePrinter.isConnected) reportNotPrinted(barcodePrinter);

        if (barcodePrinter.isConnected) {
            await barcodePrinter.print(buffer);
            return res.json({ status: "success", mode: "hardware" });
        } else if (config.env === 'development') {
            // The builder's debug image is the preview (the whole row when there are columns)
            return res.json({ status: "success", mode: "virtual", file: builder.debugFilename });
        } else {
            return res.status(503).json({ error: "Printer Offline", printer: "barcode" });
        }
    } catch (e) {
        console.error(e);
        res.status(e.status || 500).json({ error: e.message });
    }
});

// --- THERMAL IMAGE ENDPOINT ---
app.post('/api/v2/print/image', async (req, res) => {
    try {
        const data = req.body;
        if (!data.image || !data.width) {
            return res.status(400).json({ 
                error: "Missing required fields: image (base64), width (mm)" 
            });
        }

        const builder = new ThermalImagePrinter(data);
        const buffer = await builder.build();

        if (!invoicePrinter.isConnected) reportNotPrinted(invoicePrinter);

        if (invoicePrinter.isConnected) {
            await invoicePrinter.print(buffer);
            return res.json({ status: "success", mode: "hardware" });
        } else if (config.env === 'development') {
            // In development, save debug image
            const result = await virtual.saveImage(data, 'thermal_image');
            return res.json({ status: "success", mode: "virtual", file: result.filename });
        } else {
            return res.status(503).json({ error: "Printer Offline", printer: "invoice" });
        }
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: e.message });
    }
});

// --- DATASET UPLOAD (isolated feature, see routes/dataset.js) ---
app.use('/api/v2/dataset', require('./routes/dataset'));

// Start
app.listen(config.port, () => {
    console.log(`🚀 Professional Print Server running on port ${config.port}`);
    new Set([invoicePrinter, barcodePrinter]).forEach(service => service.startMonitoring());
});