/**
 * Oxlint plugin with the style rules that neither oxlint nor oxfmt provide.
 *
 * The fix of `multiline-objects` only inserts line breaks: oxfmt then indents, and keeps the object expanded
 * (`objectWrap: "preserve"`). Imports use the `.ts` extension so that Node.js can load the plugin with its type
 * stripping, as Bun does.
 *
 * @module
 */

import {
  blockCommentLines,
  describeCommentProblem,
  describePlanReference,
  findCommentProblem,
  findPlanReference,
  readPlanReferenceDefinition,
} from "./comments.ts";
import { COMMENT_SUMMARY_MAX_LENGTH, OBJECT_EXPANSION_MIN_PROPERTIES, REPO_ROOT } from "./config.ts";

/** Line (from 1) and column (from 0) of a position in the source. */
type Position = {
  readonly line: number;
  readonly column: number;
};

type SourceLocation = {
  readonly start: Position;
  readonly end: Position;
};

type Located = {
  readonly loc: SourceLocation;
  readonly range: readonly [number, number];
};

type SourceComment = Located & {
  readonly type: "Line" | "Block" | "Shebang";
  readonly value: string;
};

type ObjectExpression = Located & {
  readonly properties: readonly Located[];
};

type Fix = {
  readonly range: readonly [number, number];
  readonly text: string;
};

type RuleFixer = {
  insertTextBefore(target: Located, text: string): Fix;
};

type Report = {
  readonly loc: SourceLocation;
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
  readonly fix?: (fixer: RuleFixer) => Fix[];
};

type SourceCode = {
  getAllComments(): SourceComment[];
  getFirstToken(node: Located): Located | null;
  getLastToken(node: Located): Located | null;
};

type RuleContext = {
  readonly sourceCode: SourceCode;
  report(report: Report): void;
};

type Visitor = {
  Program?(): void;
  ObjectExpression?(node: ObjectExpression): void;
};

type Rule = {
  readonly meta: {
    readonly type: "layout" | "suggestion";
    readonly docs: {
      readonly description: string;
    };
    readonly fixable?: "whitespace";
    readonly messages: Readonly<Record<string, string>>;
  };
  create(context: RuleContext): Visitor;
};

type Plugin = {
  readonly meta: {
    readonly name: string;
  };
  readonly rules: Readonly<Record<string, Rule>>;
};

const DIRECTIVE_PREFIXES: readonly string[] = ["eslint", "oxlint", "#__", "istanbul", "webpack"];

function isCheckedComment(comment: SourceComment): boolean {
  if (comment.type !== "Block") {
    return false;
  }

  const text = comment.value.replace(/^\*/, "").trimStart();

  return !DIRECTIVE_PREFIXES.some((prefix) => text.startsWith(prefix));
}

const commentSummary: Rule = {
  meta: {
    type: "layout",
    docs: {
      description: "Require a one-sentence summary alone on the first line of JSDoc and block comments.",
    },
    messages: {
      problem: "{{message}}",
    },
  },
  create(context: RuleContext): Visitor {
    return {
      Program(): void {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isCheckedComment(comment)) {
            continue;
          }

          const problem = findCommentProblem(blockCommentLines(comment.value), COMMENT_SUMMARY_MAX_LENGTH);

          if (problem !== undefined) {
            context.report({
              loc: comment.loc,
              messageId: "problem",
              data: {
                message: describeCommentProblem(problem.reason, COMMENT_SUMMARY_MAX_LENGTH),
              },
            });
          }
        }
      },
    };
  },
};

const planReferences = readPlanReferenceDefinition(REPO_ROOT);

const noPlanReference: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Forbid comments that cite the design documents or a decision record.",
    },
    messages: {
      reference: "{{message}}",
    },
  },
  create(context: RuleContext): Visitor {
    return {
      Program(): void {
        for (const comment of context.sourceCode.getAllComments()) {
          const reference = comment.type === "Shebang" ? undefined : findPlanReference(comment.value, planReferences);

          if (reference !== undefined) {
            context.report({
              loc: comment.loc,
              messageId: "reference",
              data: {
                message: describePlanReference(reference),
              },
            });
          }
        }
      },
    };
  },
};

/**
 * Lists the properties and the closing brace of an object that start on the line where the previous one ends.
 */
function findMissingBreaks(open: Located, properties: readonly Located[], close: Located): Located[] {
  const missing: Located[] = [];
  let previousLine = open.loc.end.line;

  for (const element of [...properties, close]) {
    if (element.loc.start.line === previousLine) {
      missing.push(element);
    }

    previousLine = element.loc.end.line;
  }

  return missing;
}

const multilineObjects: Rule = {
  meta: {
    type: "layout",
    docs: {
      description: "Require one property per line in object literals with several properties.",
    },
    fixable: "whitespace",
    messages: {
      expand: "An object literal with {{count}} or more properties must have one property per line.",
    },
  },
  create(context: RuleContext): Visitor {
    return {
      ObjectExpression(node: ObjectExpression): void {
        if (node.properties.length < OBJECT_EXPANSION_MIN_PROPERTIES) {
          return;
        }

        const open = context.sourceCode.getFirstToken(node);
        const close = context.sourceCode.getLastToken(node);

        if (open === null || close === null) {
          return;
        }

        const missing = findMissingBreaks(open, node.properties, close);

        if (missing.length > 0) {
          context.report({
            loc: node.loc,
            messageId: "expand",
            data: {
              count: String(OBJECT_EXPANSION_MIN_PROPERTIES),
            },
            fix: (fixer: RuleFixer): Fix[] => missing.map((element) => fixer.insertTextBefore(element, "\n")),
          });
        }
      },
    };
  },
};

const plugin: Plugin = {
  meta: {
    name: "spendid",
  },
  rules: {
    "comment-summary": commentSummary,
    "multiline-objects": multilineObjects,
    "no-plan-reference": noPlanReference,
  },
};

export default plugin;
