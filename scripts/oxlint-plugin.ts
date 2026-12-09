/**
 * Oxlint plugin with the style rules that neither oxlint nor oxfmt provide.
 *
 * Imports use the `.ts` extension so that Node.js can load the plugin with its type stripping, as Bun does.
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
import { COMMENT_SUMMARY_MAX_LENGTH, REPO_ROOT, ROUTER_CLASS_NAME } from "./config.ts";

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

type Report = {
  readonly loc: SourceLocation;
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
};

type SourceCode = {
  getAllComments(): SourceComment[];
};

type RuleContext = {
  readonly sourceCode: SourceCode;
  report(report: Report): void;
};

type NewExpressionNode = Located & {
  readonly callee: { readonly type: string; readonly name?: string };
};

type Visitor = {
  Program?(): void;
  NewExpression?(node: NewExpressionNode): void;
};

type Rule = {
  readonly meta: {
    readonly type: "layout" | "suggestion";
    readonly docs: {
      readonly description: string;
    };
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

const noRawRouter: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Forbid building an OpenAPI router directly: createRouter answers validation errors with the error body.",
    },
    messages: {
      raw: "Create the router with `createRouter`, which answers validation errors with the shared error body.",
    },
  },
  create(context: RuleContext): Visitor {
    return {
      NewExpression(node: NewExpressionNode): void {
        if (node.callee.type === "Identifier" && node.callee.name === ROUTER_CLASS_NAME) {
          context.report({ loc: node.loc, messageId: "raw" });
        }
      },
    };
  },
};

const plugin: Plugin = {
  meta: {
    name: "spendid",
  },
  rules: { "comment-summary": commentSummary, "no-plan-reference": noPlanReference, "no-raw-router": noRawRouter },
};

export default plugin;
