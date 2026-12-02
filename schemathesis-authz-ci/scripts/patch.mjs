import { readFileSync, writeFileSync } from 'node:fs';

const lines = (...l) => l.map((x) => x + '\n').join('');

const patches = {
  'can-cancel': {
    file: 'openapi.yaml',
    edits: [
      {
        from: lines('          format: date-time', '    OrderItem:'),
        to: lines('          format: date-time', '        canCancel:', '          type: boolean', '    OrderItem:'),
      },
    ],
  },
  'no-product-dictionary': {
    file: 'schemathesis.toml',
    edits: [
      {
        from: lines('[parameters]', '"body.productId" = { dictionary = "products" }', ''),
        to: '',
      },
    ],
  },
};

const [dir, name] = process.argv.slice(2);
const patch = patches[name];
if (!patch) {
  console.error(`unknown patch: ${name}`);
  process.exit(2);
}
const file = `${dir}/${patch.file}`;
let text = readFileSync(file, 'utf8');
for (const { from, to } of patch.edits) {
  const parts = text.split(from);
  if (parts.length !== 2) {
    console.error(`${name}: expected ${JSON.stringify(from)} once in ${file}, found ${parts.length - 1}`);
    process.exit(1);
  }
  text = parts[0] + to + parts[1];
}
writeFileSync(file, text);
