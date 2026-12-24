// Starts the dev services together on Windows, macOS and Linux.
//   node scripts/dev.mjs                 API, AI worker and frontend
//   node scripts/dev.mjs api worker      only the named services
import { spawn, spawnSync } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { join, resolve } from "node:path";

const windows = process.platform === "win32";
const root = resolve(import.meta.dirname, "..");
const api = join(root, "apps", "api");
const frontend = join(root, "synapsefrontendlovable");
const python = join(api, ".venv", ...(windows ? ["Scripts", "python.exe"] : ["bin", "python"]));

const services = {
  // Not uvicorn --reload: on Windows it can hang on the first change and keep serving the old code.
  api: { cwd: api, command: python, args: ["-m", "uvicorn", "app.main:app", "--host", "localhost", "--port", "8000"], reload: true },
  // Uploaded notes stay in PROCESSING until this runs.
  worker: { cwd: api, command: python, args: ["-m", "app.workers.ai_worker"], reload: true },
  frontend: { cwd: frontend, command: process.execPath, args: [join(frontend, "node_modules", "vite", "bin", "vite.js"), "dev"] },
};

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(services);
const unknown = names.filter((name) => !services[name]);
if (unknown.length) fail(`Unknown service: ${unknown.join(", ")}. Choose from ${Object.keys(services).join(", ")}.`);
if (names.some((name) => name !== "frontend") && !existsSync(python)) {
  fail("The API's virtual environment is missing. See \"Set up\" in README.md.");
}
if (names.includes("frontend") && !existsSync(services.frontend.args[0])) {
  fail("The frontend's packages are missing. Run: npm --prefix synapsefrontendlovable ci");
}

let stopping = false;
const running = new Map();
names.forEach((name) => start(name));

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(null, 0));

// Restart the Python services when their code changes. Vite reloads the frontend itself.
const reloadable = names.filter((name) => services[name].reload);
if (reloadable.length) {
  let timer;
  watch(join(api, "app"), { recursive: true }, (_event, file) => {
    if (!file?.endsWith(".py")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (stopping) return;
      console.log(`\n${file} changed. Restarting ${reloadable.join(" and ")}.`);
      reloadable.forEach(restart);
    }, 300);
  });
}

function start(name, restarted = false) {
  const { command, args, cwd } = services[name];
  const child = spawn(command, args, { cwd, stdio: "inherit" });
  running.set(name, child);
  child.on("error", (error) => stop(`${name} could not start: ${error.message}`));
  child.on("exit", (code) => {
    if (running.get(name) !== child) return; // replaced by a restart
    // A mistake in an edit shouldn't end the session: the next save tries again.
    if (restarted && !stopping) console.error(`\n${name} exited with code ${code}. Waiting for a change.`);
    else stop(`${name} exited with code ${code}`, code || 1);
  });
}

function restart(name) {
  const child = running.get(name);
  running.delete(name);
  const again = () => !stopping && start(name, true);
  // A child that is missing here is already being restarted.
  if (!child) return;
  if (child.exitCode !== null || child.signalCode !== null) return again();
  child.once("exit", again);
  kill(child);
}

/** One service ending stops the rest, so nothing is left running in the background. */
function stop(reason, code = 1) {
  if (stopping) return;
  stopping = true;
  if (reason) console.error(`\n${reason}. Stopping the other services.`);
  for (const child of running.values()) {
    if (child.exitCode === null && child.signalCode === null && child.pid) kill(child);
  }
  process.exit(code);
}

function kill(child) {
  // On Windows a venv's python.exe runs the real Python as a child, so end the whole tree.
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
