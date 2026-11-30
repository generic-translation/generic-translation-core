import { escapeMessage } from "./icu/parser";

/**
 * A framework-neutral description of the children of a `<T>` element.
 * `@generic-translation/react` builds it from live React children, the CLI from the AST;
 * `serializeJsx` turns both into the same ICU message.
 */
export type JsxNode =
  /** Text that has already been whitespace-cleaned (see `cleanJsxText`). */
  | { type: "text"; value: string }
  /** Any non-Generic Translation element / component / keyed fragment. */
  | { type: "element"; children: JsxNode[] }
  | { type: "var"; kind: "var" | "num" | "currency" | "datetime"; name?: string; currency?: string }
  /** Branch keys: zero one two few many other. */
  | { type: "plural"; name?: string; branches: Record<string, JsxNode[]> }
  | { type: "branch"; name?: string; branches: Record<string, JsxNode[]>; fallback: JsxNode[] };

export interface SerializedJsx {
  /** The ICU message. */
  message: string;
  /**
   * Variable names in emission order, one entry per `var` / `plural` /
   * `branch` node (so the i-th entry names the i-th such node emitted).
   */
  variables: string[];
  /** How many numbered tags the message contains (`<0>` .. `<tagCount-1>`). */
  tagCount: number;
}

const PLURAL_ORDER = ["zero", "one", "two", "few", "many", "other"] as const;

interface State {
  tags: number;
  autoNames: number;
  variables: string[];
}

function serializeNodes(nodes: JsxNode[], state: State, inPlural: boolean): string {
  let out = "";
  let text = "";
  const flush = () => {
    if (text) {
      out += escapeMessage(text, { inPlural });
      text = "";
    }
  };
  const autoName = (given: string | undefined): string => {
    const name = given === undefined || given === "" ? `v${state.autoNames++}` : given;
    state.variables.push(name);
    return name;
  };

  for (const node of nodes) {
    switch (node.type) {
      case "text":
        text += node.value;
        break;

      case "element": {
        flush();
        const n = state.tags++;
        if (!node.children || node.children.length === 0) {
          out += `<${n}/>`;
        } else {
          // "#" stays special inside a tag that sits in a plural branch.
          out += `<${n}>${serializeNodes(node.children, state, inPlural)}</${n}>`;
        }
        break;
      }

      case "var": {
        flush();
        const name = autoName(node.name);
        if (node.kind === "num") out += `{${name}, number}`;
        else if (node.kind === "currency") out += `{${name}, number, ::currency/${node.currency || "USD"}}`;
        else if (node.kind === "datetime") out += `{${name}, date, medium}`;
        else out += `{${name}}`;
        break;
      }

      case "plural": {
        flush();
        const name = node.name || "n";
        state.variables.push(name);
        if (!node.branches || !Object.prototype.hasOwnProperty.call(node.branches, "other")) {
          throw new Error('serializeJsx: a plural node requires an "other" branch');
        }
        const parts: string[] = [];
        for (const key of PLURAL_ORDER) {
          if (!Object.prototype.hasOwnProperty.call(node.branches, key)) continue;
          const body = serializeNodes(node.branches[key]!, state, true);
          parts.push(`${key === "zero" ? "=0" : key} {${body}}`);
        }
        out += `{${name}, plural, ${parts.join(" ")}}`;
        break;
      }

      case "branch": {
        flush();
        const name = node.name || "branch";
        state.variables.push(name);
        const parts: string[] = [];
        for (const key of Object.keys(node.branches ?? {})) {
          if (key === "other") continue; // the fallback is the "other" branch
          if (!key || /[\s{},'<>#]/.test(key)) {
            throw new Error(`serializeJsx: invalid branch key ${JSON.stringify(key)}`);
          }
          parts.push(`${key} {${serializeNodes(node.branches[key]!, state, false)}}`);
        }
        parts.push(`other {${serializeNodes(node.fallback ?? [], state, false)}}`);
        out += `{${name}, select, ${parts.join(" ")}}`;
        break;
      }
    }
  }
  flush();
  return out;
}

/**
 * Serialize `<T>` children into an ICU message with numbered tags.
 *
 * - Adjacent text nodes merge and are escaped with `escapeMessage`.
 * - Elements become `<N>…</N>` (`<N/>` when childless), numbered depth-first
 *   in document order from 0.
 * - Variables without a name get `v0`, `v1`, … from a single counter.
 * - Plural branches are emitted in the order zero (as `=0`), one, two, few,
 *   many, other; branch (select) keys in the order given, then `other`.
 * - All counters keep running through branch contents in emission order.
 */
export function serializeJsx(nodes: JsxNode[]): SerializedJsx {
  const state: State = { tags: 0, autoNames: 0, variables: [] };
  const message = serializeNodes(nodes, state, false);
  return { message, variables: state.variables, tagCount: state.tags };
}

/**
 * The standard JSX whitespace algorithm (what Babel applies to JSXText):
 * lines are trimmed, lines that are only whitespace vanish, and the remaining
 * lines are joined by single spaces. Whitespace on a single line is preserved.
 */
export function cleanJsxText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmptyLine = 0;
  for (let i = 0; i < lines.length; i++) {
    if (/[^ \t]/.test(lines[i]!)) lastNonEmptyLine = i;
  }
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    const isFirstLine = i === 0;
    const isLastLine = i === lines.length - 1;
    const isLastNonEmptyLine = i === lastNonEmptyLine;
    let line = lines[i]!.replace(/\t/g, " ");
    if (!isFirstLine) line = line.replace(/^ +/, "");
    if (!isLastLine) line = line.replace(/ +$/, "");
    if (line) {
      if (!isLastNonEmptyLine) line += " ";
      out += line;
    }
  }
  return out;
}
