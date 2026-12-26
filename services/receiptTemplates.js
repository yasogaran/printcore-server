const ReceiptBuilder = require('./ReceiptBuilder');
const BoxedReceiptBuilder = require('./BoxedReceiptBuilder');
const ImageReceiptBuilder = require('./ImageReceiptBuilder');

// Values accepted in settings.template
const templates = new Map([
    ['boxed-template', BoxedReceiptBuilder],
    ['image-template', ImageReceiptBuilder],
]);

// A missing or unknown name prints the plain receipt.
const getReceiptBuilder = name => templates.get(name) || ReceiptBuilder;

module.exports = getReceiptBuilder;
