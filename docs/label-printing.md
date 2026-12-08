# Label Printing API

Prints a product label (barcode label or title sticker) from structured data.

**URL:** `/api/v2/print/label`
**Method:** `POST`
**Content-Type:** `application/json`

## Request Body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `size` | String | Yes | Size of **one** sticker in mm, `"<width>x<height>"`, e.g. `"50x25"`. |
| `shop` | String | No | Shop name, printed at the top. |
| `product.title` | String | Yes | Product name. |
| `product.price` | String | Yes | Price exactly as it should print, e.g. `"Rs. 250.00"`. |
| `product.barcode` | String | No | Printed as a Code 128 barcode. Without it the label is a title sticker. |
| `variant` | String | No | `"title_sticker"` prints a title sticker even when a barcode is given. |
| `columns` | Number | No | Stickers across one row of the roll, 1 to 10. Default `1`. |
| `columnGap` | Number | No | Gap in mm between the stickers in a row. Default `2`. |
| `copies` | Number | No | **Total** number of stickers to print, 1 to 500. Default `1`. |

## One sticker per row

```json
{
  "size": "50x25",
  "shop": "My Shop",
  "product": { "title": "Basmati Rice 1kg", "price": "Rs. 850.00", "barcode": "4791234567890" }
}
```

## Two stickers per row

For a roll with two 50x25 mm stickers side by side, 2 mm apart:

```json
{
  "size": "50x25",
  "shop": "My Shop",
  "product": { "title": "Basmati Rice 1kg", "price": "Rs. 850.00", "barcode": "4791234567890" },
  "columns": 2,
  "copies": 5
}
```

This prints three rows: two full rows, then a row with only the left sticker.

```
[ 1 ][ 2 ]
[ 3 ][ 4 ]
[ 5 ]
```

- Send **one request** with `copies`, not one request per sticker. Otherwise each request leaves the right-hand sticker blank.
- `copies` counts stickers, not rows. For one full row of two, send `"copies": 2`.
- A row's width is `columns × width + (columns − 1) × columnGap` (here 102 mm). A row wider than the printer is rejected; the XP-TT426B prints up to 104 mm.
- The gap between **rows** is a printer setting (`BARCODE_GAP_MM` in `.env`, default 2), not part of the request.

## Responses

| Status | Body | Meaning |
| --- | --- | --- |
| 200 | `{ "status": "success", "mode": "hardware" }` | Sent to the printer. |
| 200 | `{ "status": "success", "mode": "virtual", "file": "..." }` | **Nothing was printed.** The server runs in development mode and could not reach the printer; a preview image was saved in `debug_output`. |
| 400 | `{ "error": "..." }` | Missing `size` or `product`, or an invalid `columns`, `columnGap` or `copies`. |
| 500 | `{ "error": "..." }` | Sending to the printer failed. If it stopped accepting data (out of labels, cover open, error light), this arrives after about a minute; switch the printer off and on before printing again. |
| 503 | `{ "error": "Printer Offline", "printer": "barcode" }` | The server could not reach the printer. |

## If prints do not line up with the stickers

Stop the server, then run these from the project folder:

```bash
node tools/test-print.js calibrate   # the printer measures the label length and gap
node tools/test-print.js align       # three rows with a frame around every sticker
```

Each frame should sit just inside its sticker, with `TOP` at the top. If the frames are all shifted the same way, adjust `BARCODE_OFFSET_X_MM` or `BARCODE_OFFSET_Y_MM` in `.env` (they move the print right or down). If the shift grows from row to row, repeat the calibration and check `BARCODE_GAP_MM`.

## If nothing prints

1. Open `http://localhost:9000/` and check that `printers.barcode.connected` is `true`.
2. If it is not, read the server's console. It says why the printer cannot be opened. On Windows the usual fix is to install the **WinUSB** driver for the printer with [Zadig](https://zadig.akeo.ie/).
3. If the response says `"mode": "hardware"` but no label comes out, switch the printer off and on and print once more. Then check:
   - **The roll moves but the label is blank:** without an ink ribbon the labels must be heat-sensitive (thermal) and the coated side must face the print head. Scratching thermal paper hard with a fingernail leaves a dark mark. With a ribbon, set `BARCODE_PRINTER_RIBBON=true` in `.env`.
   - **The black ribbon comes out with the labels:** it is not attached to the empty take-up core. Load it again so that it runs from the full roll, under the print head, back onto the empty core.
   - **The roll does not move:** check the status light, then stop the server and run the tests below, in order.

   | Command (from the project folder) | If nothing happens |
   | --- | --- |
   | `node tools/test-print.js feed` | The printer is not acting on TSPL commands: it may be paused, showing an error, or set to another command language. |
   | `node tools/test-print.js selftest` | Same as above. |
   | `node tools/test-print.js text` | The label settings are the problem: run the printer's gap calibration. |
   | `node tools/test-print.js image` | The printer does not accept the image format the server sends. |
