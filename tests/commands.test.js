import test from "node:test";
import assert from "node:assert/strict";
import { parseOfflineCommand, safeCalculate } from "../public/commands.js";

test("safe calculator handles precedence and parentheses without evaluating code", () => {
  assert.equal(safeCalculate("(18 + 7) * 3"), 75);
  assert.equal(safeCalculate("2 ^ 3 ^ 2"), 512);
  assert.equal(safeCalculate("-4 + 10 / 2"), 1);
  assert.throws(() => safeCalculate("1 / 0"), /Division by zero/);
  assert.throws(() => safeCalculate("2 ^ 13"), /exponent/);
  assert.throws(() => safeCalculate("9999999999999"), /supported range/);
  assert.throws(() => safeCalculate("process.exit()"), /only/);
  assert.throws(() => safeCalculate("2 × 3"), /ASCII operators \+ - \* \//);
  assert.throws(() => safeCalculate("9999999999999 * 9999999999999"), /supported range/);
});

test("offline parser recognizes note and task lifecycle commands", () => {
  assert.deepEqual(parseOfflineCommand("add note Call the dentist"), {
    type: "create",
    kind: "note",
    text: "Call the dentist"
  });
  assert.deepEqual(parseOfflineCommand("CREATE TASK Prepare the weekly plan"), {
    type: "create",
    kind: "task",
    text: "Prepare the weekly plan"
  });
  assert.deepEqual(parseOfflineCommand("list notes"), { type: "list", kind: "note" });
  assert.deepEqual(parseOfflineCommand("complete task #12"), { type: "complete", kind: "task", id: 12 });
  assert.deepEqual(parseOfflineCommand("delete note 4"), { type: "delete", kind: "note", id: 4 });
  assert.deepEqual(parseOfflineCommand("add task"), { type: "error", message: "Keep notes and tasks between 1 and 300 characters." });
  assert.deepEqual(parseOfflineCommand("calc"), { type: "error", message: "Add an arithmetic expression after “calc”." });
});

test("calculator errors remain offline and unknown prompts are not misclassified", () => {
  assert.deepEqual(parseOfflineCommand("calc 1 / 0"), {
    type: "error",
    message: "Division by zero is not allowed."
  });
  assert.deepEqual(parseOfflineCommand("help"), { type: "help" });
  assert.equal(parseOfflineCommand("Can you summarize this paragraph?"), null);
});
