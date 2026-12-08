// usb-adapter.js (Updated Safe Version)
const usb = require('usb');

// How long a send may take before it is abandoned: 60 s, plus 1 s for every 10 KB. Generous,
// because some printers only accept data as fast as they print.
const sendTimeoutMs = bytes => 60000 + Math.ceil(bytes / 10);

class CustomUSB {
    constructor(vid, pid) {
        this.vid = vid;
        this.pid = pid;
        this.device = null;
        this.interface = null;
        this.endpoint = null;
    }

    open(callback) {
        try {
            this.device = usb.findByIds(this.vid, this.pid);
            
            if (!this.device) {
                return callback(new Error('Printer not found or turned off'));
            }

            this.device.open();
            
            // Standard Thermal Printers use Interface 0
            this.interface = this.device.interfaces[0];

            // === THE FIX IS HERE ===
            // On Windows + WinUSB, checking "isKernelDriverActive" crashes the app.
            // We ONLY run this check if we are NOT on Windows.
            if (process.platform !== 'win32') {
                try {
                    if (this.interface.isKernelDriverActive()) {
                        this.interface.detachKernelDriver();
                    }
                } catch (e) {
                    // Ignore errors here, just proceed
                }
            }
            // =======================

            this.interface.claim();

            // Find OUT endpoint
            this.endpoint = this.interface.endpoints.find(e => e.direction === 'out');
            
            if (!this.endpoint) {
                return callback(new Error('Output endpoint not found on device'));
            }

            callback(null); // Success
        } catch (err) {
            callback(err);
        }
    }

    write(data, callback) {
        if (!this.endpoint) {
            return callback(new Error('Device is not open'));
        }
        
        // The default is to wait forever, which leaves the request hanging if the printer
        // stops accepting data (out of paper, cover open, error light).
        this.endpoint.timeout = sendTimeoutMs(data.length);
        this.endpoint.transfer(data, (err) => {
            if (err && err.errno === usb.usb.LIBUSB_TRANSFER_TIMED_OUT) {
                // Part of the job may be sitting in the printer, hence the power cycle
                err = new Error('Printer stopped accepting data. Check paper, cover and status light, ' +
                    'then switch the printer off and on before printing again');
            }
            callback(err);
        });
    }

    close(callback) {
        try {
            if (this.interface) {
                this.interface.release(true, (err) => {
                    // On Windows/WinUSB, closing immediately after release can race with an
                    // in-flight request still settling (more likely with the larger ESC/POS
                    // raster buffers), throwing "Can't close device with a pending request".
                    // A short delay lets it settle; if it still throws, the data was already
                    // written, so we log and move on instead of crashing the print.
                    setTimeout(() => {
                        try {
                            if (this.device) {
                                this.device.close();
                            }
                        } catch (closeErr) {
                            console.warn('⚠️ USB device close warning (ignored):', closeErr.message);
                        }
                        if (callback) callback(err);
                    }, 50);
                });
            } else {
                if (callback) callback();
            }
        } catch (e) {
            if (callback) callback(e);
        }
    }
}

module.exports = CustomUSB;