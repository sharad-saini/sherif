const MAX_EXPRESSION_LENGTH = 100;
const MAX_RESULT_MAGNITUDE = 1e12;

export function safeCalculate(source) {
  if (typeof source !== "string" || source.length === 0 || source.length > MAX_EXPRESSION_LENGTH) {
    throw new Error("Enter a calculation up to 100 characters.");
  }

  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[()+\-*/%^]/g) ?? [];
  const compact = source.replace(/\s+/g, "");
  if (tokens.join("") !== compact || tokens.length === 0) {
    throw new Error("Use numbers, parentheses, and ASCII operators + - * / % or ^ only.");
  }

  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];
  const bounded = (value) => {
    if (!Number.isFinite(value) || Math.abs(value) > MAX_RESULT_MAGNITUDE) {
      throw new Error("That calculation is outside the supported range.");
    }
    return value;
  };

  function primary() {
    const token = take();
    if (token === "+" || token === "-") {
      const value = primary();
      return token === "-" ? -value : value;
    }
    if (token === "(") {
      const value = expression(0);
      if (take() !== ")") throw new Error("Check the parentheses in that calculation.");
      return value;
    }
    if (token === undefined || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) {
      throw new Error("Check the numbers and operators in that calculation.");
    }
    return bounded(Number(token));
  }

  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2, "^": 3 };
  function expression(minimumPrecedence) {
    let left = primary();
    while (peek() && precedence[peek()] !== undefined && precedence[peek()] >= minimumPrecedence) {
      const operator = take();
      const operatorPrecedence = precedence[operator];
      const right = expression(operatorPrecedence + (operator === "^" ? 0 : 1));
      if ((operator === "/" || operator === "%") && right === 0) {
        throw new Error("Division by zero is not allowed.");
      }
      if (operator === "^" && Math.abs(right) > 12) {
        throw new Error("Use an exponent between −12 and 12.");
      }
      if (operator === "+") left = bounded(left + right);
      if (operator === "-") left = bounded(left - right);
      if (operator === "*") left = bounded(left * right);
      if (operator === "/") left = bounded(left / right);
      if (operator === "%") left = bounded(left % right);
      if (operator === "^") left = bounded(left ** right);
    }
    return left;
  }

  const result = expression(0);
  if (position !== tokens.length) throw new Error("Check the operators in that calculation.");
  return Object.is(result, -0) ? 0 : result;
}

export function parseOfflineCommand(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  if (["help", "/help", "?"].includes(lower)) return { type: "help" };

  const calculation = text.match(/^(?:\/?calc(?:ulate)?)(?:\s+([\s\S]*))?$/i);
  if (calculation) {
    if (!calculation[1]?.trim()) {
      return { type: "error", message: "Add an arithmetic expression after “calc”." };
    }
    try {
      return { type: "calculation", result: safeCalculate(calculation[1]) };
    } catch (error) {
      return { type: "error", message: error.message };
    }
  }

  const create = text.match(/^(?:add|create)\s+(note|task)(?:\s+([\s\S]*))?$/i);
  if (create) {
    const content = create[2]?.trim() ?? "";
    if (!content || content.length > 300) {
      return { type: "error", message: "Keep notes and tasks between 1 and 300 characters." };
    }
    return { type: "create", kind: create[1].toLowerCase(), text: content };
  }

  const list = text.match(/^(?:list|show)\s+(notes|tasks)$/i);
  if (list) return { type: "list", kind: list[1].slice(0, -1).toLowerCase() };

  const complete = text.match(/^(?:complete|finish|done)\s+(note|task)\s+#?(\d+)$/i);
  if (complete) {
    return { type: "complete", kind: complete[1].toLowerCase(), id: Number(complete[2]) };
  }

  const remove = text.match(/^(?:delete|remove)\s+(note|task)\s+#?(\d+)$/i);
  if (remove) {
    return { type: "delete", kind: remove[1].toLowerCase(), id: Number(remove[2]) };
  }

  return null;
}
