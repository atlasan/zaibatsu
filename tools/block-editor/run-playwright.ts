// Runs the Playwright CLI on Node when it is installed, else on Bun.
// Bun 1.4 on Windows cannot keep Playwright's worker processes alive ("worker process exited unexpectedly"),
// while the same suite passes under Node; the browser and tests are identical either way.
const cli = require.resolve("@playwright/test/cli");
const node = Bun.which("node");
const command = node ? [node, cli, ...Bun.argv.slice(2)] : [process.execPath, "--bun", cli, ...Bun.argv.slice(2)];
const child = Bun.spawn(command, { cwd: import.meta.dir, stdio: ["inherit", "inherit", "inherit"] });
process.exit(await child.exited);
