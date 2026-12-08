# PrintCore 🖨️

Welcome to **PrintCore**! This is a simple, lightweight Node.js server that acts as a bridge between your web applications and physical thermal printers (like Xprinter).

Instead of dealing with complex printer drivers in the browser, you can simply send a JSON request or an image to this server, and it will handle the heavy lifting of converting it to printer commands (TSPL) and printing it instantly!

Created by **Yasogaran** at [Hexcore Pvt Limited](https://hexcore.lk).

---

## 🌟 Features

- **Easy API Integration:** Print directly from any frontend (React, Vue, plain HTML) using standard HTTP `POST` requests.
- **JSON to Receipt:** Send structured JSON (store name, items, totals) and the server will beautifully format it into a receipt.
- **Image Printing:** Upload base64 images (like logos or QR codes) directly to the printer.
- **Smart Image Processing:** Automatically scales images to fit paper widths (58mm or 80mm). Supports both high-quality **Grayscale** (Dithering) for photos and crisp **Black & White** (Thresholding) for barcodes.
- **Development Mode (Virtual Printer):** Don't want to waste paper while coding? The server saves preview images of your receipts directly to your computer!

## 🚀 Getting Started (For Beginners)

### 1. Prerequisites

- **Node.js:** Make sure you have [Node.js](https://nodejs.org/) installed on your computer.
- **Zadig USB Driver (Windows Only):** To allow Node.js to communicate directly with your physical USB thermal printer, you must replace the default Windows printer driver with the **WinUSB** driver.
  1. Download [Zadig](https://zadig.akeo.ie/).
  2. Open Zadig, go to `Options` > `List All Devices`.
  3. Select your thermal printer (e.g., Xprinter 380 or Xprinter 80T) from the dropdown.
  4. Select **WinUSB** as the target driver and click **Replace Driver**.
  5. Note the USB ID shown under the device name, formatted as `VVVV:PPPP` (e.g. `1FC9:2016`) — you'll need it below.

- **Selecting your printer model:** The server ships with a known VID/PID profile for the **Xprinter 380** (`xp-380`, the default). For other models like the **Xprinter 80T**, or if your unit uses different IDs, set these in your `.env` file:

  ```bash
  # Pick a known profile ("xp-380" or "xp-80t")
  PRINTER_MODEL=xp-80t

  # Or override the VID/PID directly (hex, no 0x prefix) using the ID Zadig showed you
  PRINTER_VID=1FC9
  PRINTER_PID=2016
  ```

  `PRINTER_VID`/`PRINTER_PID` always win over `PRINTER_MODEL` when both are set, so they're the fastest way to point the server at a newly-installed printer.

  Each profile also has a command **language**: `xp-380` and `xp-tt426b` use TSPL (label-printer commands), `xp-80t` uses ESC/POS (receipt-printer commands) — sending the wrong language produces garbage output with no length limit. Add `PRINTER_LANGUAGE=escpos` (or `tspl`) in `.env` to override the profile's language directly, e.g. for an unlisted model.

### Separate barcode and invoice printers (optional)

One PC can drive a label printer and a receipt printer at the same time, for example an **Xprinter XP-TT426B** for barcodes and an **XP-80T** for invoices. Install WinUSB with Zadig on **both** printers, then add these lines to `.env`. Leave your existing lines as they are.

```bash
USE_SEPARATE_PRINTERS=true
BARCODE_PRINTER_MODEL=xp-tt426b
INVOICE_PRINTER_MODEL=xp-80t
```

| Goes to the barcode printer | Goes to the invoice printer |
| --- | --- |
| `/api/v2/print/label` | `/api/v2/print/receipt` (and the cash drawer) |
| `/api/v2/print/label/image` | `/api/v2/print/image` |

- Without `USE_SEPARATE_PRINTERS=true`, everything prints on `PRINTER_MODEL` and the properties in this section are ignored.
- If `INVOICE_PRINTER_MODEL` is left out, invoices use your existing `PRINTER_MODEL`/`VID`/`PID`/`LANGUAGE`. If it is set, only the `INVOICE_PRINTER_VID`/`PID`/`LANGUAGE` overrides apply to it.
- API requests are the same in both setups. `GET /` shows which printers are connected.

**XP-TT426B USB ID.** No ID needs to be configured: the server looks for a USB printer from the vendor IDs Xprinter label printers use (`2D37`, `2D84`, `1FC9`) and logs the one it finds. If it can't pick exactly one, the log lists the USB printers it sees; set `BARCODE_PRINTER_VID` and `BARCODE_PRINTER_PID` to the ID Zadig shows for your printer.

**Label setup.** By default the XP-TT426B is run in direct thermal mode (no ribbon, heat-sensitive labels). If an ink ribbon is loaded, add `BARCODE_PRINTER_RIBBON=true` (`PRINTER_RIBBON=true` in a single-printer setup). The ribbon must wind onto the empty take-up core inside the printer; if it comes out with the labels, load it again. Run the printer's gap calibration (see its manual) after loading a new label roll. If the print is off-centre or too light, adjust:

| Property | Meaning | Default |
| --- | --- | --- |
| `BARCODE_GAP_MM` | Gap between labels | `2` |
| `BARCODE_DENSITY` | Darkness, 0–15 | printer's own setting |
| `BARCODE_OFFSET_X_MM` | Move the print right | `0` |
| `BARCODE_OFFSET_Y_MM` | Move the print down | `0` |

### 2. Installation

Open your terminal (Command Prompt or Terminal) and run:

```bash
# Clone the repository
git clone https://github.com/yasogaran/printcore.git

# Go into the project folder
cd printcore

# Install the required packages
npm install
```

### 3. Start the Server

```bash
npm start
```

_You should see a message saying the server is running on port 3000 (or whichever port is in your config)._

## 📖 API Documentation

Detailed documentation for each endpoint is available in the `docs/` folder:

- **[Image Printing Guide](./docs/image-printing.md)** - How to print base64 images and use the `color` conversion modes.
- **[JSON Receipt Printing Guide](./docs/receipt-printing.md)** - How to send structured JSON arrays to generate automated retail receipts.
- **[Label Printing Guide](./docs/label-printing.md)** - How to print product barcode labels and title stickers, including rolls with two stickers per row.
- **[Label Image Printing Guide](./docs/label-image-printing.md)** - How to print base64 images on fixed-size labels, including rolls with two stickers per row.

### 🩺 Health Check (`/api`)

You can check if the server is running and whether the physical printer is successfully connected by making a simple GET request to the `/api` endpoint.

```javascript
const response = await fetch("http://localhost:3000/api");
const data = await response.json();

/* Returns:
{
  "service": "PrintCore Thermal Print Server",
  "status": "active",
  "printerConnected": true,
  "mode": "production"
}
*/
```

### Quick Example: Printing an Image

```javascript
// Example using fetch in JavaScript
const response = await fetch("http://localhost:3000/api/v2/print/image", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    image: "data:image/png;base64,...", // Your base64 image
    width: 80, // 80mm paper width
    color: "black_white", // Great for crisp text & QR codes!
  }),
});
```

## 🛠️ Built With

- **Node.js** & **Express** - For the API server.
- **Canvas** - For rendering text and layouts before converting to printer bits.

## 👨‍💻 Author

**Yasogaran**

- GitHub: [@yasogaran](https://github.com/yasogaran)
- Company: [Hexcore Pvt Limited](https://hexcore.lk)

---

_If you find this project helpful, feel free to give it a ⭐️ on GitHub!_
