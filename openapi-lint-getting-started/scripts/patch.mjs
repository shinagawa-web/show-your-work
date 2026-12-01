import { readFileSync, writeFileSync } from 'node:fs';

const patches = {
  'operation-without-summary': {
    before: '  /refunds:\n',
    insert: [
      '  /orders/{id}/receipt:',
      '    parameters:',
      "      - $ref: '#/components/parameters/OrderId'",
      '    get:',
      '      tags:',
      '        - orders',
      '      operationId: getOrderReceipt',
      '      responses:',
      "        '200':",
      '          description: The receipt of the order.',
      '          content:',
      '            application/json:',
      '              schema:',
      "                $ref: '#/components/schemas/Order'",
      "        '401':",
      "          $ref: '#/components/responses/Unauthorized'",
      "        '403':",
      "          $ref: '#/components/responses/Forbidden'",
      "        '404':",
      "          $ref: '#/components/responses/NotFound'",
      '',
    ].join('\n'),
  },
  'snake-case-property-in-order': {
    after: '          format: date-time\n',
    insert: '        updated_at:\n          type: string\n          format: date-time\n',
  },
  'string-quantity-example': {
    after: [
      '          description: The item.',
      '          content:',
      '            application/json:',
      '              schema:',
      "                $ref: '#/components/schemas/OrderItem'",
      '',
    ].join('\n'),
    insert: [
      '              example:',
      '                id: 9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
      '                productId: 2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
      "                quantity: '2'",
      '',
    ].join('\n'),
  },
};

const [file, name] = process.argv.slice(2);
const patch = patches[name];
if (!patch) {
  console.error(`unknown patch: ${name}`);
  process.exit(2);
}
const text = readFileSync(file, 'utf8');
const anchor = patch.before ?? patch.after;
const parts = text.split(anchor);
if (parts.length !== 2) {
  console.error(`${name}: expected the anchor once in ${file}, found ${parts.length - 1}`);
  process.exit(1);
}
const added = patch.before ? patch.insert + anchor : anchor + patch.insert;
writeFileSync(file, parts[0] + added + parts[1]);
