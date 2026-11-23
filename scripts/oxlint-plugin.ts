/**
 * Oxlint plugin with the style rules that neither oxlint nor oxfmt provide.
 *
 * - `spendid/comment-summary`: a JSDoc or block comment starts with a one-sentence summary of at most
 *   {@link COMMENT_SUMMARY_MAX_LENGTH} characters, alone on its line.
 * - `spendid/no-plan-reference`: no comment cites the design documents or a decision record (paths, file names,
 *   numbers and phrases defined in `config.ts`); the tooling that reads them is exempted in `.oxlintrc.json`.
 * - `spendid/multiline-objects`: an object literal with at least {@link OBJECT_EXPANSION_MIN_PROPERTIES} properties
 *   has one property per line. The fix only inserts line breaks; oxfmt then indents, and keeps the object expanded
 *   (`objectWrap: "preserve"`).
 *
 * Loaded by oxlint through `jsPlugins` in `.oxlintrc.json`. Imports use the `.ts` extension so that Node.js can load
 * the plugin with its type stripping, as Bun does.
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

/** Start and end of a node, token or comment. */
type SourceLocation = {
  readonly start: Position;
  readonly end: Position;
};

/** What a rule reads of a node, a token or a comment. */
type Located = {
  readonly loc: SourceLocation;
  readonly range: readonly [number, number];
};

/** A comment of the source, as oxlint gives it. */
type SourceComment = Located & {
  readonly type: "Line" | "Block" | "Shebang";
  readonly value: string;
};

/** An object literal: `{ a: 1, ...b }`. */
type ObjectExpression = Located & {
  readonly properties: readonly Located[];
};

/** A change to the source proposed by a fix. */
type Fix = {
  readonly range: readonly [number, number];
  readonly text: string;
};

/** What a fix may use to build its changes. */
type RuleFixer = {
  insertTextBefore(target: Located, text: string): Fix;
};

/** A diagnostic reported by a rule. */
type Report = {
  readonly loc: SourceLocation;
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
  readonly fix?: (fixer: RuleFixer) => Fix[];
};

/** What a rule reads of the source. */
type SourceCode = {
  getAllComments(): SourceComment[];
  getFirstToken(node: Located): Located | null;
  getLastToken(node: Located): Located | null;
};

/** What oxlint gives to a rule. */
type RuleContext = {
  readonly sourceCode: SourceCode;
  report(report: Report): void;
};

/** The handlers of a rule, by node type. */
type Visitor = {
  Program?(): void;
  ObjectExpression?(node: ObjectExpression): void;
};

/** A lint rule, in the ESLint format that oxlint accepts. */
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

/** An oxlint plugin: a name and its rules. */
type Plugin = {
  readonly meta: {
    readonly name: string;
  };
  readonly rules: Readonly<Record<string, Rule>>;
};

/** Starts of the block comments that are tool directives rather than documentation. */
const DIRECTIVE_PREFIXES: readonly string[] = ["eslint", "oxlint", "#__", "istanbul", "webpack"];

/**
 * Tells whether a comment is checked by `comment-summary`: a block comment that is not a tool directive.
 *
 * @param comment - Comment of the source.
 * @returns `true` when the comment must follow the summary rule.
 */
function isCheckedComment(comment: SourceComment): boolean {
  if (comment.type !== "Block") {
    return false;
  }

  const text = comment.value.replace(/^\*/, "").trimStart();

  return !DIRECTIVE_PREFIXES.some((prefix) => text.startsWith(prefix));
}

/** Rule `comment-summary`: a one-sentence summary on the first line of every JSDoc and block comment. */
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

/** What counts as a reference to the design documents, read once when oxlint loads the plugin. */
const planReferences = readPlanReferenceDefinition(REPO_ROOT);

/** Rule `no-plan-reference`: no comment, line or block, cites the design documents or a decision record. */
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
 *
 * @param open - Opening brace of the object.
 * @param properties - Properties of the object, in source order.
 * @param close - Closing brace of the object.
 * @returns The elements before which a line break is missing.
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

/** Rule `multiline-objects`: an object literal with several properties has one property per line. */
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

/** The `spendid` plugin, referenced by `jsPlugins` in `.oxlintrc.json`. */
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
