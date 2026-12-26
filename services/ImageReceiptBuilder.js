const ReceiptBuilder = require('./ReceiptBuilder');
const { createCanvas, loadImage } = require('canvas');

const MARGIN = 20;
const TOP_MARGIN = 8; // dots (1 mm) above the header image
const MAX_IMAGE_HEIGHT = 400; // dots (50 mm); taller images are scaled down to this
const BLANK_LEVEL = 245; // gray level (0-255) from which a pixel counts as blank paper

// The plain receipt, with store.headerImage in place of the logo and store details, and
// store.footerImage in place of the thank-you lines. Without a usable image, the plain
// text prints instead.
class ImageReceiptBuilder extends ReceiptBuilder {
    estimateHeight() {
        return super.estimateHeight() + MAX_IMAGE_HEIGHT * 2;
    }

    async drawHeader(ctx, y) {
        const image = await this.loadReceiptImage('headerImage');
        if (!image) return super.drawHeader(ctx, y);

        // The printer already leaves blank paper above the print head, so start near the top.
        return this.drawFittedImage(ctx, image, TOP_MARGIN) + 10;
    }

    async drawFooter(ctx, y) {
        const image = await this.loadReceiptImage('footerImage');
        if (!image) return super.drawFooter(ctx, y);

        return this.drawFittedImage(ctx, image, y + 10);
    }

    // Returns the store[field] image without the blank space above and below it, or null
    // when it is missing, unreadable or entirely blank.
    async loadReceiptImage(field) {
        const source = this.data.store?.[field];
        if (!source) return null;

        try {
            const image = trimBlankRows(await loadImage(source));
            if (!image) console.warn(`⚠️ store.${field} is blank, printing text instead`);
            return image;
        } catch (e) {
            console.warn(`⚠️ store.${field} could not be read, printing text instead: ${e.message}`);
            return null;
        }
    }

    // Draws the image centered, as wide as the paper allows. Returns the y below it.
    drawFittedImage(ctx, image, y) {
        const scale = Math.min(
            (this.widthDots - MARGIN * 2) / image.width,
            MAX_IMAGE_HEIGHT / image.height
        );
        const width = Math.round(image.width * scale);
        const height = Math.round(image.height * scale);
        ctx.drawImage(image, Math.round((this.widthDots - width) / 2), y, width, height);
        return y + height;
    }
}

// Cuts the white or transparent rows off the top and bottom of an image, which would
// otherwise print as empty paper. Returns a canvas, or null if every row is blank.
function trimBlankRows(image) {
    const { width, height } = image;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; // transparent areas print as white
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;

    const isBlankRow = y => {
        for (let i = y * width * 4; i < (y + 1) * width * 4; i += 4) {
            const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
            if (gray < BLANK_LEVEL) return false;
        }
        return true;
    };

    let top = 0;
    while (top < height && isBlankRow(top)) top++;
    if (top === height) return null;

    let bottom = height;
    while (isBlankRow(bottom - 1)) bottom--;

    const trimmed = createCanvas(width, bottom - top);
    trimmed.getContext('2d').drawImage(canvas, 0, -top);
    return trimmed;
}

module.exports = ImageReceiptBuilder;
