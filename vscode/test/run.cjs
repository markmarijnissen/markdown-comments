// Integration test in a real VS Code (downloaded by @vscode/test-electron), headless: `npm run test:vscode`.
const path = require("node:path");
const { runTests } = require("@vscode/test-electron");
runTests({
    extensionDevelopmentPath: path.resolve(__dirname, ".."),
    extensionTestsPath: path.resolve(__dirname, "suite.cjs"),
    launchArgs: ["--disable-extensions", "--disable-gpu", "--no-sandbox", "--ozone-platform=headless", "--user-data-dir=" + path.resolve(__dirname, "../.vscode-test/user")],
}).catch(e => { console.error(e); process.exit(1); });
