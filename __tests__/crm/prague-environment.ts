import NodeEnvironment from "jest-environment-node";

/** Runs a suite in the Czech time zone, wherever it runs (CI is in UTC). A test itself only sees a copy of process.env. */
export default class PragueEnvironment extends NodeEnvironment {
  private before = process.env.TZ;

  async setup() {
    process.env.TZ = "Europe/Prague";
    await super.setup();
  }

  async teardown() {
    if (this.before === undefined) delete process.env.TZ;
    else process.env.TZ = this.before;
    await super.teardown();
  }
}
