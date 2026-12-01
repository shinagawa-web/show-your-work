import { readFileSync, writeFileSync } from 'node:fs';

const lines = (...l) => l.map((x) => x + '\n').join('');

const patches = {
  'fix-existing-findings': [
    {
      from: lines('  /orders/{id}/cancel:'),
      to: lines('  /orders/{id}/cancel:', '    parameters:', "      - $ref: '#/components/parameters/OrderId'"),
    },
    {
      from: lines('      summary: Get an item of an order', '      operationId: getOrder'),
      to: lines('      summary: Get an item of an order', '      operationId: getOrderItem'),
    },
    {
      from: lines("                amount: '1200'"),
      to: lines('                amount: 1200'),
    },
    {
      from: lines("                  $ref: '#/components/schemas/Invoice'"),
      to: lines(
        "                  $ref: '#/components/schemas/Invoice'",
        "        '401':",
        "          $ref: '#/components/responses/Unauthorized'",
      ),
    },
    {
      from: lines('            - 10%'),
      to: lines('            - 10'),
    },
  ],
  'snake-case-property-in-order': [
    {
      from: lines('          format: date-time'),
      to: lines('          format: date-time', '        updated_at:', '          type: string', '          format: date-time'),
    },
  ],
  'string-quantity-example': [
    {
      from: lines(
        '          description: The item.',
        '          content:',
        '            application/json:',
        '              schema:',
        "                $ref: '#/components/schemas/OrderItem'",
      ),
      to: lines(
        '          description: The item.',
        '          content:',
        '            application/json:',
        '              schema:',
        "                $ref: '#/components/schemas/OrderItem'",
        '              example:',
        '                id: 9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
        '                productId: 2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
        "                quantity: '2'",
      ),
    },
  ],
};

const [file, name] = process.argv.slice(2);
const edits = patches[name];
if (!edits) {
  console.error(`unknown patch: ${name}`);
  process.exit(2);
}
let text = readFileSync(file, 'utf8');
for (const { from, to } of edits) {
  const parts = text.split(from);
  if (parts.length !== 2) {
    console.error(`${name}: expected ${JSON.stringify(from)} once in ${file}, found ${parts.length - 1}`);
    process.exit(1);
  }
  text = parts[0] + to + parts[1];
}
writeFileSync(file, text);
