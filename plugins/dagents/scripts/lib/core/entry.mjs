// Node entry of the ported dagents commands: node entry.mjs <name> [args...]
// runs main(args) of ./<name>.mjs and exits with the number it resolves.
//
// Written in syntax an old node parses (no optional chaining, no nullish
// coalescing, nothing awaited at the top level), so a node below the floor
// reaches the version check instead of failing on a syntax error.
//
// DAGENTS_NODE_VERSION_FOR_TEST and DAGENTS_CORE_DIR_FOR_TEST are test seams read
// from the environment: unset, they change nothing. Whoever can set them can
// already run code through PATH, NODE_OPTIONS or DAGENTS_FLOCK.
import { resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const FLOOR = 22;
const name = process.argv[2];
const args = process.argv.slice(3);

// A wrapper that set MSYS_NO_PATHCONV for node's own arguments saved the
// caller's value here: the ports mimic what the caller's shell passes on.
const pathconvWas = process.env.DAGENTS_PATHCONV_WAS;
if (pathconvWas !== undefined) {
  delete process.env.DAGENTS_PATHCONV_WAS;
  if (pathconvWas.indexOf('set:') === 0) process.env.MSYS_NO_PATHCONV = pathconvWas.slice(4);
  else delete process.env.MSYS_NO_PATHCONV;
}

// A reader that closes early (status | head -n 1) ends the shell silently
// through SIGPIPE, status 141; node would print an unhandled EPIPE instead.
process.stdout.on('error', function (error) {
  if (error && error.code === 'EPIPE') process.exit(141);
  throw error;
});

// next-step's caller reads its stdout, so its refusals go to both streams.
function fail(line, code) {
  process.stderr.write(line + '\n');
  if (name === 'next-step') process.stdout.write(line + '\n');
  process.exitCode = code;
}

const version = process.env.DAGENTS_NODE_VERSION_FOR_TEST || process.versions.node;
if (Number(version.split('.')[0]) < FLOOR) {
  fail(name + ': node ' + FLOOR + ' or newer is required (found ' + version + ')', 2);
} else {
  const dir = process.env.DAGENTS_CORE_DIR_FOR_TEST || fileURLToPath(new URL('.', import.meta.url));
  // An absolute D:/x/y.mjs given to import() reads d: as a URL scheme.
  import(pathToFileURL(resolve(dir, name + '.mjs')).href)
    .then(function (module) { return module.main(args); })
    .then(function (code) { process.exitCode = code; })
    .catch(function (error) {
      const message = error instanceof Error ? error.message : String(error);
      fail(name + ': internal error: ' + message + ' (DAGENTS_IMPL=sh runs the shell implementation)', 1);
    });
}
