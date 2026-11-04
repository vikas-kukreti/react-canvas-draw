const { spawn } = require("child_process");
const path = require("path");

const cra = spawn("npm", ["start"], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  shell: true,
  env: { ...process.env, BROWSER: "none" },
});
const srv = spawn("node", ["server/index.js"], {
  cwd: path.join(__dirname, ".."),
  stdio: "inherit",
  shell: true,
});

const kill = () => { cra.kill(); srv.kill(); process.exit(); };
process.on("SIGINT", kill);
process.on("SIGTERM", kill);
cra.on("exit", (c) => { if (c !== 0) console.log("react-scripts exited", c); });
srv.on("exit", (c) => { if (c !== 0) console.log("server exited", c); });
