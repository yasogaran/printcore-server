# Image Template Receipt Printing API

## Overview

The image template prints your own artwork at the top and bottom of the receipt. Everything in between is the same as the [default receipt layout](receipt-printing.md).

## Endpoint

**URL:** `/api/v2/print/receipt`  
**Method:** `POST`  
**Content-Type:** `application/json`

Selected via `settings.template: "image-template"`.

To check that a server supports it, call `GET /` and look for `features.receiptImageTemplate: true`. A server without it prints the default layout instead, with no error.

## Full Payload Example

```json
{
  "settings": { "paperWidth": 80, "template": "image-template" },
  "store": {
    "name": "hexcore Supermart",
    "address": "123 Main Street, City",
    "headerImage": "data:image/png;base64,...",
    "footerImage": "data:image/png;base64,..."
  },
  "meta": { "id": "INV-2026-001", "date": "2026-08-16 14:30", "cashier": "John Doe" },
  "items": [
    { "title": "Wireless Mouse M330", "qty": 2, "unitPrice": 1500.0, "total": 3000.0 }
  ],
  "financials": {
    "summary": { "subtotal": 3000.0, "discount": 0, "total": 3000.0, "paidAmount": 3000.0, "balance": 0 },
    "status": "PAID"
  }
}
```

## Image Fields

| Field               | Type              | Description                                                                          |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------ |
| `store.headerImage` | String (data URL) | Optional. Printed in place of the logo, store name, address, phone numbers and email. |
| `store.footerImage` | String (data URL) | Optional. Printed in place of "THANK YOU! / Please Visit Again".                      |

All other fields are the same as in the [default layout](receipt-printing.md#parameter-details).

If an image is omitted or cannot be read, the text it would have replaced is printed instead. Always send `store.name` and `store.address` so that this works.

## Preparing Images

| Paper width | Best image width |
| ----------- | ---------------- |
| 80 mm       | 600 px           |
| 58 mm       | 424 px           |

- White or transparent space above and below the artwork is trimmed off, so it does not print as blank paper. Space at the sides is kept.
- Images are scaled to that width, keeping their proportions. Smaller images are enlarged and may look blurry.
- The maximum printed height is 400 px (50 mm). A taller image is shrunk to fit and centered.
- Printing is black and white, so high-contrast artwork works best.
- The whole request, both images included, must be under **2 MB**.

## Other Options

- `kick_drawer` works the same way as in the default layout. See [Cash Drawer Kick](receipt-printing.md#cash-drawer-kick-kick_drawer).
- Customer name, phone and address are printed the same way as in the default layout. See [`customer`](receipt-printing.md#6-customer-optional).
- Returned items print above the footer image. See [`returns`](receipt-printing.md#returns-returns-optional).
- `print_barcode` and loyalty points are only printed by the [boxed template](boxed-template-printing.md).
