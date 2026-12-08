// services/PrinterService.js
const usb = require('usb');
const CustomUSB = require('../usb-adapter'); // Note the '..' to go back up one folder
const config = require('../config');

const USB_PRINTER_CLASS = 7;

const formatId = ({ vid, pid }) => [vid, pid].map(n => n.toString(16).padStart(4, '0')).join(':');

// Every connected USB device that declares itself a printer. Reading descriptors does not
// open the device, so this is safe to call from the connection monitor.
function listUsbPrinters() {
    return usb.getDeviceList()
        .filter(device => {
            try {
                return device.configDescriptor.interfaces.some(alts => alts[0].bInterfaceClass === USB_PRINTER_CLASS);
            } catch (e) {
                return false;
            }
        })
        .map(device => ({ vid: device.deviceDescriptor.idVendor, pid: device.deviceDescriptor.idProduct }));
}

class PrinterService {
    /**
     * @param printer  one entry of config.printers
     * @param name     used in log messages
     * @param exclude  another printer's config, whose device auto-detection must never pick
     */
    constructor(printer, { name = 'Printer', exclude } = {}) {
        this.printer = printer;
        this.name = name;
        this.exclude = exclude;
        this.isConnected = false;
        this.reconnectTimer = null;
        this.lastDetectionMessage = null;
        this.lastOpenError = null;
        this.queue = Promise.resolve();
        this.pendingOperations = 0;
    }

    startMonitoring() {
        this.checkConnection();
        this.reconnectTimer = setInterval(() => this.checkConnection(), config.reconnectInterval);
    }

    // The configured VID/PID. For models without a fixed ID, the one USB printer matching the
    // model's vendor IDs (and any half of the ID set in .env), or null if there isn't exactly one.
    resolveIds() {
        const { vid, pid, detectVendorIds } = this.printer;
        if (!detectVendorIds || (vid && pid)) return { vid, pid };

        const found = listUsbPrinters();
        const matches = new Map(found
            .filter(d => (vid ? d.vid === vid : detectVendorIds.includes(d.vid)))
            .filter(d => !pid || d.pid === pid)
            .filter(d => !(this.exclude && d.vid === this.exclude.vid && d.pid === this.exclude.pid))
            .map(d => [formatId(d), d]));
        const match = matches.size === 1 ? [...matches.values()][0] : null;

        const { envPrefix } = this.printer;
        const message = match
            ? `🔎 ${this.name} auto-detected at USB ${formatId(match)}`
            : `⚠️ ${this.name} not auto-detected. USB printers found: ${found.map(formatId).join(', ') || 'none'}. ` +
              `To choose one yourself, set ${envPrefix}_VID and ${envPrefix}_PID in .env to the USB ID Zadig shows`;
        if (message !== this.lastDetectionMessage) { // the monitor calls this every few seconds
            console.log(message);
            this.lastDetectionMessage = message;
        }
        return match;
    }

    // Says why the printer can't be used, once per reason (the monitor retries every few seconds).
    logOpenError(ids, err) {
        const reason = err ? err.message : null;
        if (reason && reason !== this.lastOpenError) {
            console.warn(`⚠️ ${this.name} cannot be opened at USB ${formatId(ids)}: ${reason}. ` +
                'If it is plugged in and switched on, install the WinUSB driver for it with Zadig.');
        }
        this.lastOpenError = reason;
    }

    // Why the printer is offline, for the log line of a request that could not print
    offlineReason() {
        const ids = this.resolveIds();
        if (!ids) return 'no matching USB printer found';
        return `USB ${formatId(ids)}: ${this.lastOpenError || 'not checked yet'}`;
    }

    // Runs one USB operation at a time on this printer. The device object is shared, so closing
    // it while another operation is still sending fails ("Can't close device with a pending
    // request"), and releasing it can cut that send off.
    exclusive(operation) {
        this.pendingOperations++;
        const result = this.queue.then(operation).finally(() => this.pendingOperations--);
        this.queue = result.catch(() => {}); // a failed job must not block the next one
        return result;
    }

    async checkConnection() {
        // While a job is running there is nothing to learn by checking, so skip this round.
        if (this.pendingOperations > 0) return this.isConnected;
        return this.exclusive(() => this.probe());
    }

    probe() {
        return new Promise(resolve => {
            const setConnected = connected => {
                if (connected && !this.isConnected) console.log(`✅ ${this.name} Connected (Hardware)`);
                if (!connected && this.isConnected) console.warn(`⚠️ ${this.name} Disconnected`);
                this.isConnected = connected;
                resolve(connected);
            };

            try {
                const ids = this.resolveIds();
                if (!ids) return setConnected(false);

                const dev = new CustomUSB(ids.vid, ids.pid);
                dev.open(err => {
                    this.logOpenError(ids, err);
                    if (err) return setConnected(false);
                    dev.close(() => setConnected(true));
                });
            } catch (e) {
                setConnected(false);
            }
        });
    }

    print(buffer) {
        return this.exclusive(() => this.send(buffer)).catch(error => {
            console.warn(`⚠️ ${this.name} print failed: ${error.message}`);
            throw error;
        });
    }

    send(buffer) {
        return new Promise((resolve, reject) => {
            if (!this.isConnected) return reject(new Error("Printer not connected"));

            try {
                const ids = this.resolveIds();
                if (!ids) return reject(new Error("Printer not connected"));

                const dev = new CustomUSB(ids.vid, ids.pid);
                dev.open(err => {
                    if (err) return reject(err);
                    dev.write(buffer, writeErr => {
                        // Done only once the device is closed, so the next job starts clean
                        dev.close(() => {
                            if (writeErr) return reject(writeErr);
                            console.log(`📤 ${this.name}: ${buffer.length} bytes sent to USB ${formatId(ids)}`);
                            resolve();
                        });
                    });
                });
            } catch (e) {
                reject(e);
            }
        });
    }
}

module.exports = PrinterService;
