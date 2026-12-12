// A hook that resolves the stores of the directory in its first argument in
// native mode and prints the roots.
import { dforgeStoresInit } from '../../../../../../plugins/dforge/scripts/lib/core/stores.mjs';

export function main(args) {
  process.stdout.write(`${JSON.stringify(dforgeStoresInit(args[0], { native: true }))}\n`);
  return 0;
}
